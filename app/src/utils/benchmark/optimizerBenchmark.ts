/**
 * Optimizer benchmark: the cases, the job list and the run of one job.
 *
 * Imported by the OptimizerBenchmark dev/QA window. The refinement cells run
 * the Refinement window's own run (utils/refinement/runRefinement.js) with its
 * own bounds and budgets. The Needle and GE cells run the benchmark's own
 * needle and gradual-evolution loop, and the smart-seed cell ranks the
 * canonical QW/HW seeds; both are the backend's (`start_benchmark`). The
 * Structural cells run the Structural Optimizer window's own runner
 * (structuralRun.js). Every run is the backend's; this module builds each
 * job's start, operands and settings and reads its result.
 *
 * Metrics returned per run: final merit function (lower better), wall time
 * (ms), and layer count (fewer better for synthesis; fixed for refinement).
 */
import {
    DEFAULT_CONSTRAINT_LAST_LAYER, makeOperand, makeConstraintOperand,
} from '../physics/optimizer.js';
import { meritValues, onBenchmark, startBenchmark, stopBenchmark } from '../../backend/index.ts';
import { embedDesignMaterials } from '../materials/designMaterials.js';
import { runRefinement } from '../refinement/runRefinement.js';
import { MAXITER_FOR, defaultMaxIter } from '../refinement/methods.js';
import { MUTATION_KINDS } from '../synthesis/structuralOptimizer.js';
import { generateARSeeds } from '../synthesis/seedGenerator.js';
import { STRUCTURAL_DEFAULTS } from '../structural/settings.js';
import { runWindowStructural } from './structuralRun.js';
import type { BenchmarkEvent } from '../../backend/types/BenchmarkEvent.js';
import type { BenchmarkRequest } from '../../backend/types/BenchmarkRequest.js';
import type { SynthLayer } from '../../backend/types/SynthLayer.js';
import type { SavedLayer, SavedMeritOperand } from '../io/newDesign.js';
type Design = { id?: string; incidentMedium?: string; exitMedium?: string; substrate?: { material: string; thickness: number }; surfaceMode?: string; mfEvalMode?: string; frontLayers: SavedLayer[] | null; backLayers: SavedLayer[] | null; referenceWavelength?: number; [key: string]: unknown };
type Operand = SavedMeritOperand;
type Resolver = (id: string) => { getNK?: (lambda: number) => number[] } | null | undefined;
type Tick = { phase: string; mf: number | null; layers: number; steps: number; elapsed: number };
type CellRequest = Omit<BenchmarkRequest, 'design' | 'seeds'> & Partial<Pick<BenchmarkRequest, 'design' | 'seeds'>>;
type Config = { cases?: string[]; refineLocal?: boolean; refineConverge?: boolean; refineMaxIters?: number[]; refineGlobal?: boolean; dlsMulti?: boolean; needle?: boolean; ge?: boolean; structural?: boolean; seed?: boolean; consolidate?: boolean; dMins?: number[]; mnts?: (number | null)[]; synthEngines?: string[]; synthCfg?: SynthConfig };
type SynthConfig = { engine?: string; innerIter?: number; budgetMs?: number; maxLayers?: number; maxSteps?: number; consolidate?: boolean; consolidateTol?: number; poolIds?: string[]; structMaxIter?: number; structK?: number; targetMF?: number; T0?: number; addMaxNm?: number; deepMode?: boolean; seed?: number; smartSeed?: boolean };
type Job = { id: string; caseId: string; group: string; optimizer: string; setting: string; kind: string; method?: string; maxIter?: number; dMin?: number; mnt?: number | null; engine?: string; cfg?: SynthConfig };
type Case = typeof BENCH_CASES[number];
type State = ReturnType<typeof makeJobBuildState>;
type RunnerState = { job: Job; C: Case; baseOps: Operand[]; optOps: Operand[]; resolveMat: Resolver; onTick?: (tick: Tick) => void; signal?: AbortSignal };
type Result = { err?: string; mf?: number | null; layers?: number; ms?: number; it?: number; mf0?: number | null; design?: Design | null };

const now = () => performance.now();
const deep = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

// ── candidate pool + method lists ────────────────────────────────────────────────
// Synthesis material pool — a SINGLE high/low pair (the standard 2-material
// coating pool): TiO2 (high, n≈2.4) + SiO2 (low, n≈1.46), on a BK7 substrate in
// Air. The pool is CRUCIAL to every synthesis result, so describePool() surfaces
// it in the report/UI.
export const POOL_IDS = ['TiO2', 'SiO2'];
export const makePool = (resolveMat: Resolver) => POOL_IDS.map((id) => ({ id, name: id, mat: resolveMat(id) }));

/** One-line description of the synthesis pool with indices at λ=550 nm. */
export function describePool(resolveMat: Resolver, lamNm = 550) {
    const parts = POOL_IDS.map((id) => {
        let n = null;
        try { const m = resolveMat(id); const nk = m && m.getNK ? m.getNK(lamNm) : null; if (nk) n = nk[0]; } catch (_) {}
        return n != null ? `${id} (n≈${n.toFixed(2)})` : id;
    });
    return `${parts.join(' + ')}  on BK7, in Air`;
}

export const LOCAL_METHODS  = ['dls', 'cg', 'newton', 'newton-cg', 'sqp'];
export const GLOBAL_METHODS = ['de', 'sa'];
// Inner LOCAL refiners a synthesis tool (Needle/GE/Structural) can use to polish
// each candidate. These are the ones benchmarked here: SYNTHESIS_INNER_ENGINES
// also offers trust-region, the Needle default.
export const SYNTH_ENGINES  = ['dls', 'cg', 'newton', 'newton-cg', 'sqp'];
export const REFINE_MAXITERS = [60, 200, 500];
export const DMIN_SWEEP = [1, 40];
// Per-method iteration budgets: the Refinement window's own (MAXITER_FOR), so
// the benchmark runs each engine as the window does, to convergence or this cap.
export const REFINE_MAXITER = Object.fromEntries(LOCAL_METHODS.map(m => [m, MAXITER_FOR[m]]));
export const GLOBAL_MAXITER = { de: MAXITER_FOR.de, sa: MAXITER_FOR.sa, 'dls-multi': defaultMaxIter('dls-multi') };

// ── operands + seeds ──────────────────────────────────────────────────────────────
const tgt = (type: string, a: number, b: number, t: number, te?: number) =>
    makeOperand({ type, lambdaStart: a, lambdaEnd: b, aoi: 0, pol: 'avg', target: t, targetEnd: te ?? t, weight: 1 });

const baseDesign = (frontLayers: SavedLayer[]) => ({
    incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
    frontLayers, backLayers: [], surfaceMode: 'front_only', mfEvalMode: 'side',
});

/**
 * Deterministic alternating H/L QWOT@550 stack for the FIXED-N refinement runs,
 * lightly perturbed so every method starts from the same non-optimal point.
 */
export function refineStart(nLayers: number) {
    const H = 550 / (4 * 2.40), L = 550 / (4 * 1.46);  // ~57 nm / ~94 nm
    const layers = [];
    for (let i = 0; i < nLayers; i++) {
        const isH = i % 2 === 0;
        const jitter = 1 + 0.18 * Math.sin(i * 1.7 + 0.5);
        layers.push({ id: `R${i}`, material: isH ? 'TiO2' : 'SiO2', thickness: (isH ? H : L) * jitter, locked: false });
    }
    return baseDesign(layers);
}

/** The fixed benchmark suite. Seeds are factories (fresh layers per run). */
export const BENCH_CASES = [
    {
        id: 'bbar', name: 'BBAR  (T→1, 420–680 nm)', refineN: 8,
        ops: [tgt('TGT', 420, 680, 1)],
        thin: () => baseDesign([
            { id: 'S1', material: 'TiO2', thickness: 30, locked: false },
            { id: 'S2', material: 'SiO2', thickness: 50, locked: false },
        ]),
        thick: () => baseDesign([{ id: 'T1', material: 'SiO2', thickness: 6000, locked: false }]),
    },
    {
        // BBAR synthesised from a SINGLE low-index layer (the user's achromat-
        // style workflow): every family starts from 1 layer, so this isolates how
        // well the smart-seed + synthesis recover a compact AR from nothing. The
        // refinement family can only tune the lone layer (it cannot add layers).
        id: 'bbar1l', name: 'BBAR 1-layer start  (T→1, 420–680 nm)', refineN: 1,
        ops: [tgt('TGT', 420, 680, 1)],
        thin:  () => baseDesign([{ id: 'S1', material: 'SiO2', thickness: 94, locked: false }]),
        thick: () => baseDesign([{ id: 'T1', material: 'SiO2', thickness: 94, locked: false }]),
    },
    {
        id: 'bs', name: 'Beam splitter  (R=0.5, 480–620 nm)', refineN: 8,
        ops: [tgt('RGT', 480, 620, 0.5)],
        thin: () => baseDesign([
            { id: 'S1', material: 'TiO2', thickness: 40, locked: false },
            { id: 'S2', material: 'SiO2', thickness: 60, locked: false },
        ]),
        thick: () => baseDesign([{ id: 'T1', material: 'TiO2', thickness: 1500, locked: false }]),
    },
    {
        id: 'bandpass', name: '3-line bandpass  (445/535/635 pass)', refineN: 12,
        ops: [
            tgt('TGT', 440, 450, 1), tgt('TGT', 530, 540, 1), tgt('TGT', 630, 640, 1),
            tgt('TGT', 400, 435, 0), tgt('TGT', 455, 525, 0), tgt('TGT', 545, 625, 0), tgt('TGT', 645, 700, 0),
        ],
        thin: () => baseDesign([
            { id: 'S1', material: 'TiO2', thickness: 50, locked: false },
            { id: 'S2', material: 'SiO2', thickness: 80, locked: false },
        ]),
        thick: () => baseDesign([{ id: 'T1', material: 'SiO2', thickness: 7000, locked: false }]),
    },
    {
        id: 'shortpass', name: 'Shortpass edge  (T→1 <540, T→0 >600)', refineN: 10,
        ops: [tgt('TGT', 420, 540, 1), tgt('TGT', 600, 700, 0)],
        thin: () => baseDesign([
            { id: 'S1', material: 'TiO2', thickness: 50, locked: false },
            { id: 'S2', material: 'SiO2', thickness: 80, locked: false },
        ]),
        thick: () => baseDesign([{ id: 'T1', material: 'TiO2', thickness: 3000, locked: false }]),
    },
    {
        // The OTF-demo 4-line multipassband: a genuinely hard target and the
        // canonical needle stress-test — needle adds no bulk, so it MUST start
        // from a thick HIGH-index (TiO2) seed that already holds the total
        // optical thickness for it to CARVE.
        id: 'otf4', name: '4-line multipassband  (OTF demo, HIGH-index seed)', refineN: 16,
        ops: [
            tgt('TGT', 437, 467, 1), tgt('TGT', 512, 543, 1), tgt('TGT', 593, 648, 1), tgt('TGT', 700, 763, 1), // passbands
            tgt('TGT', 400, 430, 0), tgt('TGT', 473, 507, 0), tgt('TGT', 550, 587, 0),                          // stopbands
        ],
        thin: () => baseDesign([
            { id: 'S1', material: 'TiO2', thickness: 60, locked: false },
            { id: 'S2', material: 'SiO2', thickness: 100, locked: false },
        ]),
        // HIGH-index thick seed: 7000 nm TiO2 — the OTF showcase start.
        thick: () => baseDesign([{ id: 'T1', material: 'TiO2', thickness: 7000, locked: false }]),
    },
];
export const caseById = (id: string) => BENCH_CASES.find((c) => c.id === id);

/** Human-readable one-line description of a seed design's starting stack. */
export function describeSeed(design: { frontLayers?: SavedLayer[] }) {
    const fl = design.frontLayers || [];
    const tot = fl.reduce((s, l) => s + (l.thickness || 0), 0);
    if (!fl.length) return '(empty)';
    if (fl.length <= 3) return `${fl.map((l) => `${l.material} ${Math.round(l.thickness!)}nm`).join(' / ')}  (Σd=${Math.round(tot)}nm)`;
    return `${fl.length} layers, Σd=${Math.round(tot)}nm`;
}

/**
 * Starting points for a case, per synthesis seed. Refinement runs from a fixed
 * perturbed QWOT stack; Needle from the THICK seed (it carves, adds no bulk);
 * GE + Structural from the THIN seed (they grow/forced-TOT).
 */
export function caseSeeds(caseOrId: Case | string) {
    const C = typeof caseOrId === 'string' ? caseById(caseOrId) : caseOrId;
    if (!C) return null;
    return {
        refine: `${describeSeed(refineStart(C.refineN))}  — fixed ${C.refineN}-layer H/L QWOT@550 (refinement)`,
        thick:  `${describeSeed(C.thick())}  — Needle seed (carve)`,
        thin:   `${describeSeed(C.thin())}  — GE / Structural seed (grow)`,
    };
}

/** Default synthesis config (UI may override budgetMs / maxSteps / maxLayers). */
export const SYNTH_DEFAULTS = {
    budgetMs: 12000, maxLayers: 45, maxSteps: 220, innerIter: 40,
    structK: 4, structMaxIter: 70,
};

// ── shared helpers ────────────────────────────────────────────────────────────────
/** Optical-only merit function on `design` (skips constraint operands); resolves to it. */
export async function opticalMF(design: Design, ops: Operand[]) {
    const view = await meritValues({ design: embedDesignMaterials(design), operands: ops, fringes: false });
    return Number.isFinite(view.omf) ? view.omf : Infinity;
}
/** Min FRONT layer thickness (nm) — used to check MNT-constraint satisfaction. */
export const minFrontThk = (d: Design) => { const fl = d.frontLayers || []; return fl.length ? Math.min(...fl.map((l) => l.thickness || 0)) : 0; };
/** λ0 for seed generation = centre of a case's operand band(s). */
function bandCenter(ops: { lambdaStart?: number; lambdaEnd?: number | null }[]) {
    let lo = Infinity, hi = -Infinity;
    for (const o of ops || []) {
        if (Number.isFinite(o.lambdaStart)) lo = Math.min(lo, o.lambdaStart!);
        if (Number.isFinite(o.lambdaEnd))   hi = Math.max(hi, o.lambdaEnd!);
    }
    return (Number.isFinite(lo) && Number.isFinite(hi)) ? (lo + hi) / 2 : 550;
}
/** An MNT (minimum-thickness) constraint over every layer: one-sided penalty d ≥ nm. */
export const mntOperand = (nm: number) => makeConstraintOperand({
    type: 'MNT', lambdaStart: 1, lambdaEnd: DEFAULT_CONSTRAINT_LAST_LAYER, target: nm, weight: 1,
});

// ── refinement (fixed-N) ──────────────────────────────────────────────────────────
// The Refinement window's own run (utils/refinement/runRefinement.js), with a
// fixed seed so DE, SA and the multi-start replay.
const BENCH_SEED = 12345;

async function refineRun(design: Design, ops: Operand[], settings: { method: string; maxIter: number; nRestarts?: number; perturbPct?: number }, signal?: AbortSignal) {
    const t0 = now();
    const r = await runRefinement(design as Parameters<typeof runRefinement>[0], ops, { ...settings, seed: BENCH_SEED }, { signal });
    const ms = now() - t0;
    if (!r.completed) return { err: r.message ? `${r.stopReason}: ${r.message}` : r.stopReason };
    return {
        mf0: r.mfInitial, mf: r.mf, it: r.iter, ms,
        design: { ...design, frontLayers: r.frontLayers, backLayers: r.backLayers },
    };
}

/** One Refinement method on `design`, at most `maxIter` iterations. Resolves to { mf0, mf, it, ms, design } or { err }. */
export function runRefine(method: string, design: Design, ops: Operand[], maxIter: number, signal?: AbortSignal) {
    return refineRun(design, ops, { method, maxIter }, signal);
}

/** The Refinement window's DLS multi-start: `starts` restarts perturbed by up to ±15 %. */
export function runDlsMulti(design: Design, ops: Operand[], maxIter: number, starts = 6, signal?: AbortSignal) {
    return refineRun(design, ops, { method: 'dls-multi', maxIter, nRestarts: starts, perturbPct: 15 }, signal);
}

// ── synthesis cells: the backend's run ───────────────────────────────────────────
// The layers of a design from the layers a run reports.
const layersFrom = (layers: SynthLayer[] | null) => (layers || []).map((l, i) => ({
    id: l.id ?? `B${i}`, material: l.material, thickness: l.thicknessNm, locked: l.locked,
}));

// One synthesis cell on the backend: resolves to its finished message, calls
// `onBest` with each new best, and stops the run when `signal` aborts. Rejects
// with the reason when the run fails or is stopped.
async function runBenchmarkCell(request: CellRequest, onBest?: ((event: Extract<BenchmarkEvent, { kind: 'best' }>) => void) | null, signal?: AbortSignal) {
    if (signal?.aborted) throw new Error('stopped');
    const mine: { run: number | null; queued: BenchmarkEvent[]; finish: ((event: Extract<BenchmarkEvent, { kind: 'finished' }>) => void) | null } = { run: null, queued: [], finish: null };
    const done = new Promise<Extract<BenchmarkEvent, { kind: 'finished' }>>((resolve) => { mine.finish = resolve; });
    const handle = (event: BenchmarkEvent) => {
        if (event.kind === 'best') onBest?.(event);
        else if (event.kind === 'finished') mine.finish!(event);
    };
    // The run's number comes back after it has started, and its first messages
    // can come before that: they wait for it.
    const stopListening = await onBenchmark((event) => {
        if (mine.run === null) mine.queued.push(event);
        else if (event.run === mine.run) handle(event);
    });
    try {
        mine.run = await startBenchmark(request as BenchmarkRequest);
        const onAbort = () => { stopBenchmark(mine.run!); };
        signal?.addEventListener('abort', onAbort);
        if (signal?.aborted) onAbort();
        mine.queued.filter((event) => event.run === mine.run).forEach(handle);
        mine.queued = [];
        const finished = await done;
        signal?.removeEventListener('abort', onAbort);
        if (finished.end !== 'done') throw new Error(finished.error || finished.end);
        return finished;
    } finally {
        stopListening();
    }
}

// The request of a synthesis cell, with the benchmark's defaults for what `cfg`
// leaves out.
function cellRequest(kind: string, ops: Operand[], dMin: number, cfg: SynthConfig, extra: object) {
    return {
        kind, operands: ops, pool: POOL_IDS, minThicknessNm: dMin,
        engine: cfg.engine || 'dls',
        refineIterations: cfg.innerIter ?? SYNTH_DEFAULTS.innerIter,
        budgetMs: cfg.budgetMs ?? SYNTH_DEFAULTS.budgetMs,
        maxLayers: cfg.maxLayers ?? SYNTH_DEFAULTS.maxLayers,
        maxSteps: cfg.maxSteps ?? SYNTH_DEFAULTS.maxSteps,
        consolidate: !!cfg.consolidate,
        consolidateTolerance: cfg.consolidateTol ?? 0.05,
        ...extra,
    };
}

/**
 * Unified Needle / Gradual-Evolution driver.
 *   forced=false → standalone Needle (stop when no improving needle)
 *   forced=true  → Gradual Evolution (forced-TOT step on stall + needle inner loop)
 * `onTick({phase, mf, layers, steps, elapsed})` is called as best improves.
 * `ms` is the time from the refined start, as the run measures it.
 */
export async function runSynth(forced: boolean, start: Design, ops: Operand[], dMin: number, cfg: SynthConfig = {}, onTick?: (tick: Tick) => void, signal?: AbortSignal) {
    const phase = forced ? 'ge' : 'needle';
    const request = cellRequest(forced ? 'ge' : 'needle', ops, dMin, cfg, {
        design: embedDesignMaterials(deep(start)),
    });
    const onBest = (event: Extract<BenchmarkEvent, { kind: 'best' }>) => onTick?.({
        phase, mf: event.merit ?? Infinity, layers: event.layers, steps: event.steps, elapsed: event.elapsedMs,
    });
    const r = await runBenchmarkCell(request, onBest, signal);
    const frontLayers = layersFrom(r.frontLayers);
    return {
        mf: r.merit ?? Infinity,
        layers: frontLayers.length,
        ms: r.elapsedMs,
        steps: r.steps,
        design: { ...deep(start), frontLayers },
    };
}

/**
 * Smart-seed driver: build the canonical QW/HW AR templates from the pool,
 * refine each, return the best. Shows what "a very good starting design + a
 * minimum of refinement" (Macleod) achieves for the case — the lever that
 * reaches compact classics (e.g. the 3-layer QHQ) that needle/GE miss.
 */
export async function runSeed(C: Case, ops: Operand[], dMin: number, resolveMat: Resolver, cfg: SynthConfig = {}, signal?: AbortSignal) {
    const pool = makePool(resolveMat);
    const refIter = Math.max(200, cfg.innerIter ?? SYNTH_DEFAULTS.innerIter);
    const lambda0 = bandCenter(C.ops);
    const t0 = now();
    const media: ReturnType<typeof baseDesign> & { referenceWavelength?: number } = baseDesign([]); media.referenceWavelength = lambda0;
    const seeds = generateARSeeds({ pool, lambda0, baseDesign: media, maxLayers: cfg.maxLayers ?? 8 });
    if (!seeds.length) return { mf: Infinity, layers: 0, ms: now() - t0, design: media };
    const request = cellRequest('seed', ops, dMin, { ...cfg, innerIter: refIter }, {
        seeds: seeds.map((seed) => embedDesignMaterials(seed.design)),
    });
    const r = await runBenchmarkCell(request, null, signal);
    const frontLayers = layersFrom(r.frontLayers);
    return { mf: r.merit ?? Infinity, layers: frontLayers.length, ms: now() - t0, design: { ...media, frontLayers } };
}

/** Structural Optimizer driver: the window's own runner (structuralRun.js).
 *  T0, the jitter and Max added default to the window's (STRUCTURAL_DEFAULTS);
 *  iterations, proposals, Refine iter, Max layers and the budget to the
 *  benchmark's SYNTH_DEFAULTS. Materials resolve through the built-in catalog,
 *  as in the window. An MNT operand raises Min thickness to its value, as in the
 *  window. Resolves to the run's result, whose stopReason is 'maxIter',
 *  'patience', 'budget', 'noProposals' or 'target'; rejects if the run fails.
 *  cfg.budgetMs:      wall-clock limit, through the runner's own time check
 *  cfg.structMaxIter: Max iterations;  cfg.structK: proposals per iteration
 *                     (the window's thread count);  cfg.innerIter: Refine iter
 *  cfg.deepMode:      Deep search (reheat on stagnation) until the budget
 *  cfg.poolIds:       candidate pool, built-in ids (default POOL_IDS)
 *  cfg.engine, cfg.seed, cfg.maxLayers, cfg.T0, cfg.addMaxNm, cfg.smartSeed
 *  cfg.targetMF:      stop at this merit (default 0: run to the end). */
export function runStructural(start: Design, ops: Operand[], dMin: number, cfg: SynthConfig = {}, onTick?: (tick: Tick) => void, signal?: AbortSignal) {
    const D = STRUCTURAL_DEFAULTS;
    return runWindowStructural({
        start, ops, onTick, signal,
        poolIds: cfg.poolIds && cfg.poolIds.length ? cfg.poolIds : POOL_IDS,
        cfg: {
            maxIter: cfg.structMaxIter ?? SYNTH_DEFAULTS.structMaxIter,
            targetMF: cfg.targetMF ?? 0,
            T0: cfg.T0 ?? D.T0,
            jitterPct: D.jitterPct,
            refineIter: cfg.innerIter ?? SYNTH_DEFAULTS.innerIter,
            dMin,
            addMaxNm: cfg.addMaxNm ?? D.addMaxNm,
            maxLayers: cfg.maxLayers ?? SYNTH_DEFAULTS.maxLayers,
            kinds: new Set(MUTATION_KINDS),
            deepMode: !!cfg.deepMode,
            deepMaxMin: (cfg.budgetMs ?? SYNTH_DEFAULTS.budgetMs) / 60000,
            seed: cfg.seed ?? 777,
            engine: cfg.engine || 'dls',
            threads: cfg.structK ?? SYNTH_DEFAULTS.structK,
            smartSeed: !!cfg.smartSeed,
        },
    });
}

// ── job model: one (case × optimizer × setting) cell ──────────────────────────────
//
//   { id, caseId, group, optimizer, setting, kind, method?, maxIter?, dMin?, cfg? }
//   kind ∈ 'refine' | 'refine-global' | 'dls-multi' | 'needle' | 'ge' | 'structural'

const mntSuffix = (mnt: number | null) => (mnt ? ` ·MNT${mnt}` : '');

function appendJob(state: State, job: Omit<Job, 'id'>) {
    state.jobs.push({ id: `j${state.jobs.length}`, ...job });
}

function addLocalJobs(state: State, caseId: string, mnt: number | null) {
    if (state.config.refineLocal === false) return;
    if (state.converge) {
        for (const method of LOCAL_METHODS) appendJob(state, {
            caseId, group: 'Refinement (local)', optimizer: method,
            setting: `→conv${mntSuffix(mnt)}`, kind: 'refine', method,
            maxIter: REFINE_MAXITER[method], mnt,
        });
    } else {
        for (const method of LOCAL_METHODS) {
            for (const maxIter of state.maxIters) appendJob(state, {
                caseId, group: 'Refinement (local)', optimizer: method,
                setting: `maxIter=${maxIter}${mntSuffix(mnt)}`, kind: 'refine', method,
                maxIter, mnt,
            });
        }
    }
}

function addGlobalJobs(state: State, caseId: string, mnt: number | null) {
    if (!state.config.refineGlobal) return;
    for (const method of GLOBAL_METHODS) appendJob(state, {
        caseId, group: 'Refinement (global)', optimizer: method,
        setting: `→conv${mntSuffix(mnt)}`, kind: 'refine-global', method,
        maxIter: GLOBAL_MAXITER[method as keyof typeof GLOBAL_MAXITER], mnt,
    });
    if (state.config.dlsMulti !== false) appendJob(state, {
        caseId, group: 'Refinement (global)', optimizer: 'dls-multi',
        setting: `6 starts${mntSuffix(mnt)}`, kind: 'dls-multi',
        maxIter: GLOBAL_MAXITER['dls-multi'], mnt,
    });
}

function addSeedJob(state: State, caseId: string, mnt: number | null, engine: string, engineSuffix: string) {
    if (!state.config.seed) return;
    appendJob(state, {
        caseId, group: 'Synthesis', optimizer: 'seed', engine,
        setting: `seed${engineSuffix}${mntSuffix(mnt)}`, kind: 'seed',
        dMin: state.dMins[0] ?? 1, mnt, cfg: { ...state.synthCfg, engine },
    });
}

function addSynthesisToolJob(state: State, common: { caseId: string; group: string; engine: string; setting: string; dMin: number; mnt: number | null; cfg: SynthConfig }, optimizer: string, kind: string) {
    appendJob(state, {
        caseId: common.caseId,
        group: common.group,
        optimizer,
        engine: common.engine,
        setting: common.setting,
        kind,
        dMin: common.dMin,
        mnt: common.mnt,
        cfg: common.cfg,
    });
}

function addSynthesisVariant(state: State, variant: { caseId: string; mnt: number | null; engine: string; engineSuffix: string; dMin: number; consolidateLayers: boolean }) {
    const { caseId, mnt, engine, engineSuffix, dMin, consolidateLayers } = variant;
    const consolidationSuffix = consolidateLayers ? ' ·cons' : '';
    const setting = `dMin=${dMin}${engineSuffix}${consolidationSuffix}${mntSuffix(mnt)}`;
    const cfg = {
        ...state.synthCfg, engine, consolidate: consolidateLayers, consolidateTol: 0.05,
    };
    const common = { caseId, group: 'Synthesis', engine, setting, dMin, mnt, cfg };
    if (state.config.needle) addSynthesisToolJob(state, common, 'needle', 'needle');
    if (state.config.ge) addSynthesisToolJob(state, common, 'ge', 'ge');
    if (state.config.structural) addSynthesisToolJob(state, common, 'structural', 'structural');
}

function addSynthesisJobs(state: State, caseId: string, mnt: number | null) {
    const consolidationSweep = state.config.consolidate ? [false, true] : [false];
    for (const engine of state.synthEngines) {
        const engineSuffix = state.synthEngines.length > 1 ? ` ·${engine}` : '';
        addSeedJob(state, caseId, mnt, engine, engineSuffix);
        for (const dMin of state.dMins) {
            for (const consolidateLayers of consolidationSweep) {
                addSynthesisVariant(state, {
                    caseId, mnt, engine, engineSuffix, dMin, consolidateLayers,
                });
            }
        }
    }
}

function makeJobBuildState(config: Config) {
    return {
        config,
        caseIds: config.cases && config.cases.length
            ? config.cases
            : BENCH_CASES.map((benchCase) => benchCase.id),
        maxIters: config.refineMaxIters || REFINE_MAXITERS,
        dMins: config.dMins || DMIN_SWEEP,
        mnts: config.mnts && config.mnts.length ? config.mnts : [null],
        synthEngines: config.synthEngines && config.synthEngines.length
            ? config.synthEngines
            : ['dls'],
        synthCfg: config.synthCfg || {},
        converge: config.refineConverge != null
            ? config.refineConverge
            : !(config.refineMaxIters && config.refineMaxIters.length),
        jobs: [] as Job[],
    };
}

/**
 * Expand a UI config into the full job list.
 * config = {
 *   cases:      [caseId,…]                 (default: all)
 *   refineLocal: bool
 *   refineConverge: bool  — run each refiner to convergence at its window budget
 *                           (REFINE_MAXITER); DEFAULT true unless refineMaxIters set
 *   refineMaxIters:[…]    — explicit flat-cap sweep instead of convergence
 *   refineGlobal: bool, dlsMulti: bool
 *   needle: bool, ge: bool, structural: bool, dMins:[1,40]
 *   synthEngines: ['dls','cg','newton','newton-cg','sqp']   inner-refiner sweep
 *                                          for synthesis tools (default ['dls'])
 *   mnts: [null, 40]                       MNT minimum-thickness constraint sweep
 *                                          (null = unconstrained; default [null])
 *   synthCfg: { budgetMs, maxSteps, maxLayers, innerIter, structK, structMaxIter }
 * }
 */
export function buildJobs(config: Config = {}) {
    const state = makeJobBuildState(config);
    for (const caseId of state.caseIds) {
        if (!caseById(caseId)) continue;
        for (const mnt of state.mnts) {
            addLocalJobs(state, caseId, mnt);
            addGlobalJobs(state, caseId, mnt);
            addSynthesisJobs(state, caseId, mnt);
        }
    }
    return state.jobs;
}

/**
 * Pareto frontier over (mf, ms, layers) — all three MINIMIZED. Returns the
 * subset of `points` that is NOT dominated (no other point is ≤ in all three
 * and < in at least one). Each point needs numeric .mf, .ms, .layers.
 */
export function paretoFront<T extends { mf?: number | null; ms?: number | null; layers?: number | null }>(points: T[]) {
    const pts = points.filter((p) => p && Number.isFinite(p.mf) && Number.isFinite(p.ms) && Number.isFinite(p.layers));
    const dominates = (a: T, b: T) =>
        a.mf! <= b.mf! && a.ms! <= b.ms! && a.layers! <= b.layers! &&
        (a.mf! < b.mf! || a.ms! < b.ms! || a.layers! < b.layers!);
    return pts.filter((p) => !pts.some((q) => q !== p && dominates(q, p)));
}

/**
 * The STARTING-POINT design a job runs from (for the "open seed" button):
 * Needle → thick seed, GE/Structural → thin seed, refinement → the fixed
 * perturbed QWOT stack. Returns null for an unknown case.
 */
export function seedForJob(job: Job) {
    const C = caseById(job.caseId);
    if (!C) return null;
    switch (job.kind) {
        case 'needle':     return C.thick();
        case 'ge':
        case 'structural':
        case 'seed':       return C.thin();
        default:           return refineStart(C.refineN);
    }
}

/**
 * The merit operands for a job — to attach as a loaded design's meritOperands so
 * the inspected design shows the SAME merit function the cell ran against. For a
 * constrained cell (job.mnt set) this includes the MNT min-thickness operand, so
 * opening a constrained seed/result shows the constraint in its MF (and, for
 * Needle which ignores MNT by design, the resulting violation).
 */
export function operandsForJob(job: Job) {
    const C = caseById(job.caseId);
    if (!C) return [];
    return job && job.mnt ? [...C.ops, mntOperand(job.mnt)] : C.ops;
}

function runRefinementJob(state: RunnerState) {
    return runRefine(state.job.method!, refineStart(state.C.refineN), state.optOps, state.job.maxIter!, state.signal);
}

function runDlsMultiJob(state: RunnerState) {
    return runDlsMulti(refineStart(state.C.refineN), state.optOps, state.job.maxIter!, 6, state.signal);
}

function runNeedleJob(state: RunnerState) {
    return runSynth(
        false, state.C.thick(), state.baseOps, state.job.dMin!,
        state.job.cfg, state.onTick, state.signal,
    );
}

function runGeJob(state: RunnerState) {
    const dMin = state.job.mnt
        ? Math.max(state.job.dMin!, state.job.mnt)
        : state.job.dMin!;
    return runSynth(
        true, state.C.thin(), state.optOps, dMin,
        state.job.cfg, state.onTick, state.signal,
    );
}

function runStructuralJob(state: RunnerState) {
    return runStructural(
        state.C.thin(), state.optOps, state.job.dMin!,
        state.job.cfg, state.onTick, state.signal,
    );
}

function runSeedJob(state: RunnerState) {
    const dMin = state.job.mnt
        ? Math.max(state.job.dMin!, state.job.mnt)
        : state.job.dMin!;
    return runSeed(state.C, state.optOps, dMin, state.resolveMat, state.job.cfg, state.signal);
}

const JOB_RUNNERS = new Map<string, (state: RunnerState) => Promise<Result>>([
    ['refine', runRefinementJob],
    ['refine-global', runRefinementJob],
    ['dls-multi', runDlsMultiJob],
    ['needle', runNeedleJob],
    ['ge', runGeJob],
    ['structural', runStructuralJob],
    ['seed', runSeedJob],
]);

async function reportJobResult(result: Result, state: RunnerState) {
    if (result.err) return result;
    return {
        mf: result.design ? await opticalMF(result.design, state.baseOps) : result.mf,
        layers: result.layers != null ? result.layers : state.C.refineN,
        ms: result.ms,
        it: result.it,
        mf0: result.mf0,
        minThk: result.design ? minFrontThk(result.design) : null,
        mnt: state.job.mnt || null,
        design: result.design || null,
    };
}

/** Run ONE job; resolves to its result. `resolveMat` resolves material ids
 *  (the smart seed's pool); `onTick` streams synth progress; `signal` stops
 *  the job's run. */
export async function runJob(job: Job, resolveMat: Resolver, { onTick, signal }: { onTick?: (tick: Tick) => void; signal?: AbortSignal } = {}) {
    const C = caseById(job.caseId);
    // Optimize WITH the MNT constraint (penalty in the DLS residual / SQP box)
    // when job.mnt is set; ALWAYS report the OPTICAL-only MF on the base operands
    // (comparable across constrained / unconstrained) plus minThk so you can see
    // whether the d ≥ mnt constraint was actually honored.
    //
    // FIDELITY to the real tools: Needle STRIPS thickness constraints by design
    // (needle/setup.js: densifyForRun(enabled.filter(op => !isConstraint(...)))),
    // since an active MNT penalty wipes out every improving needle candidate, so
    // Needle always runs optical-only and IGNORES MNT. GE keeps the constraint
    // (gradualEvolution/setup.js does NOT filter constraints; its DLS refine applies the
    // penalty, even though the needle SCAN sub-step is optical) and so does
    // Refinement. Structural (the window's runner) raises its Min thickness to
    // the MNT value and refines without the constraint rows. Hence Needle shows
    // MNT violations; GE/Structural/Refinement honor it.
    let output;
    if (!C) {
        output = { err: `unknown case ${job.caseId}` };
    } else {
        const baseOps = C.ops;
        const state = {
            job, C, baseOps, resolveMat, onTick, signal,
            optOps: job.mnt ? [...baseOps, mntOperand(job.mnt)] : baseOps,
        };
        const runner = JOB_RUNNERS.get(job.kind);
        output = runner
            ? await reportJobResult(await runner(state), state)
            : { err: `unknown kind ${job.kind}` };
    }
    return output;
}
