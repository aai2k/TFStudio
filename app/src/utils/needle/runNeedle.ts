// One Needle Automatic run: a design grown by needle insertion against its merit operands
// (Tikhonravov et al., Appl. Opt. 35, 5493 (1996); Sullivan and Dobrowolski, Appl. Opt. 35,
// 5484 (1996)). The Needle window runs it through runNeedle, and the run itself is the
// backend's (`start_needle`): it reports as it goes and Stop ends it between the iterations
// of a refinement.

import { onSynthesis, startNeedle, stopSynthesis } from '../../backend/index.ts';
import { isConstraint } from '../physics/optimizer.js';
import {
    buildARSeedCandidates, optimizedLayerCount, synthesisRows,
} from '../../components/windows/optimization/synthesisShared/synthesisMath.js';
import { designWithPool } from '../synthesis/poolRequest.js';
import { NEEDLE_DEFAULTS, planRun } from './settings.js';
import type { SynthesisEvent } from '../../backend/types/SynthesisEvent';
import type { NeedleRunRequest } from '../../backend/types/NeedleRunRequest';
import type { GenerationView } from '../../backend/types/GenerationView';
import type { SynthLayer } from '../../backend/types/SynthLayer';

type Design = NonNullable<Parameters<typeof synthesisRows>[0]>;
type Operand = Parameters<typeof synthesisRows>[1][number];
type Pool = NonNullable<Parameters<typeof buildARSeedCandidates>[0]['pool']>;
type Layer = { id?: unknown; material?: string; thickness?: number; locked?: unknown };
type Row = ReturnType<typeof rowOf>;
type History = { genNum: number; bestMF: number; elapsedMs: number; rows: Row[] };
type Plan = { pool: Pool; maxLayers: number; targetMF: number; deltaNm: number; dMin: number; refineIter: number; innerEngine: string; smartSeed: boolean; threads: number; history: History };
type Settings = { pool: Pool; candidateSearch?: string | null; sensitivity?: string | null; [key: string]: unknown };
type Hooks = { signal?: AbortSignal; onStart?: () => void; onProgress?: (patch: Progress) => void; onGeneration?: (row: Row) => void };
type Stack = { frontLayers: ReturnType<typeof layersOf>; backLayers: ReturnType<typeof layersOf> };
type Progress = { phase?: string; activity?: Extract<SynthesisEvent, { kind: 'activity' }>['activity'] | { id: string; factor: number; totalNm: number } | null; design?: Stack; live?: Stack & { mf: number | null; omf: number | null }; mf?: number | null; mfBest?: number | null; layerCount?: number };
type Result = { completed: boolean; stopReason: string; mf: number | null; omf: number | null; frontLayers: ReturnType<typeof layersOf> | null; backLayers: ReturnType<typeof layersOf> | null; message?: string | null; stopMF?: number | null };

// The result of a run that ends without an answer.
const ended = (stopReason: string, extra: Partial<Result> = {}): Result => ({
    completed: false, stopReason, mf: null, omf: null, frontLayers: null, backLayers: null, ...extra,
});

// A merit as the window shows it: a number, or null where there is none.
const merit = (value: number | null) => (Number.isFinite(value) ? value : null);

// A layer as the window keeps it.
const layerOf = (layer: SynthLayer) => ({
    id: layer.id, material: layer.material, thickness: layer.thicknessNm, locked: !!layer.locked,
});
const layersOf = (layers: SynthLayer[] | null | undefined) => (layers || []).map(layerOf);

const sameLayers = (a: unknown, b: unknown) => JSON.stringify(a || []) === JSON.stringify(b || []);

// A layer as the backend takes it.
const layerForBackend = (layer: Layer) => ({
    id: layer.id, material: layer.material, thickness: layer.thickness || 0, locked: !!layer.locked,
});

// The starting designs the smart seed step refines, or none where it is off.
function seedsFor(design: Design, plan: Plan) {
    if (!plan.smartSeed) return [];
    return buildARSeedCandidates({ design, pool: plan.pool, maxLayers: plan.maxLayers }).map(seed => ({
        name: seed.name,
        frontLayers: seed.frontLayers.map(layerForBackend),
        backLayers: seed.backLayers.map(layerForBackend),
    }));
}

// The backend's request for a plan.
function requestFor(design: Design, rows: Operand[], plan: Plan, settings: Settings): NeedleRunRequest {
    const pick = (key: 'candidateSearch' | 'sensitivity') => settings[key] ?? NEEDLE_DEFAULTS[key];
    return {
        design: designWithPool(design, plan.pool),
        operands: rows,
        pool: plan.pool.map(entry => entry.id),
        maxLayers: plan.maxLayers,
        targetMerit: Number.isFinite(plan.targetMF) ? plan.targetMF : null,
        deltaNm: plan.deltaNm,
        minThicknessNm: plan.dMin,
        refineIterations: plan.refineIter,
        innerMethod: plan.innerEngine,
        candidateSearch: pick('candidateSearch'),
        sensitivity: pick('sensitivity'),
        batchSize: plan.threads,
        meritBefore: Number.isFinite(plan.history.bestMF) ? plan.history.bestMF : null,
        seeds: seedsFor(design, plan),
    };
}

// The row a generation of the run adds to the history.
function rowOf(design: Design, generation: GenerationView, history: History, t0: number) {
    const front = layersOf(generation.frontLayers);
    const back = layersOf(generation.backLayers);
    return {
        genNum: history.genNum + generation.number,
        mf: merit(generation.merit), omf: merit(generation.opticalMerit), dMF: generation.dMerit,
        rescued: generation.rescued || undefined,
        final: generation.closing || undefined,
        side: generation.side,
        layerCount: optimizedLayerCount(design, generation),
        tot: generation.totalNm,
        tMs: performance.now() - t0,
        insertMat: generation.inserted ?? null,
        layers: generation.side === 'back' ? back : front,
        frontSnap: front,
        backSnap: back,
    };
}

// What the end of the run says, as the window reads it.
function resultOf(event: Extract<SynthesisEvent, { kind: 'finished' }>): Result {
    if (event.end === 'stopped' || event.end === 'noOperands' || event.end === 'noMaterials') {
        return ended(event.end);
    }
    if (event.end === 'failed') return ended('workerError', { message: event.error });
    const answer = event.frontLayers || event.backLayers
        ? {
            mf: merit(event.merit), omf: merit(event.opticalMerit),
            frontLayers: layersOf(event.frontLayers), backLayers: layersOf(event.backLayers),
        }
        : {};
    return {
        ...ended(event.end), completed: true, ...answer,
        ...(event.end === 'target' ? { stopMF: merit(event.merit) } : {}),
    };
}

/**
 * Grows `design` by needle insertion against `operands` (merit operand rows; disabled rows,
 * MNT and MXT rows and PPEF rows are left out).
 *
 * settings (settings.js): { pool, maxLayers, targetMF, deltaNm, dMin, refineIter,
 * innerEngine, candidateSearch, sensitivity, threads, history }
 *   pool        required: the candidate materials, [{ id, name, mat }]
 *   smartSeed   start from the best of the design and the quarter- and half-wave
 *               antireflection designs built from the pool, each refined first
 *   threads     how many candidates are refined as one batch; the answer depends on it
 *   history     { genNum, bestMF, elapsedMs, rows } of the generations this run continues,
 *               for a window that keeps them across runs
 * An unknown setting or a value the run cannot take rejects the returned promise.
 *
 * hooks:
 *   signal                AbortSignal that stops the run
 *   onStart()             the run has started
 *   onProgress(patch)     what changed:
 *                         phase     'scanning' | 'refining'
 *                         activity  what the run is doing, or null: { id: 'scanning' },
 *                                   { id: 'refiningCandidates', count }, { id: 'rescueTrying',
 *                                   count }, { id: 'smartSeeding', count }, or
 *                                   { id: 'rescueApplied', factor, totalNm }
 *                         design, mf, layerCount
 *                         live      current candidate layers, MF and optical MF
 *                                   the start the run goes on from, after a smart seed (which
 *                                   also sends mfBest) or a thin-start rescue
 *   onGeneration(row)     an accepted generation: { genNum, mf, omf, dMF, side, layerCount,
 *                         tot, tMs, insertMat, layers, frontSnap, backSnap, rescued? }, or the
 *                         closing row of a final winner no accepted generation shows
 *                         (final: true)
 *
 * Resolves to { completed, stopReason, mf, omf, frontLayers, backLayers }. A completed run ends
 * on 'maxLayers', 'needleOptimal' or 'target' (with stopMF, the merit that reached it), and its
 * layers are its answer; a design that already holds maxLayers layers on every side it scans
 * ends 'maxLayers' at once, with null layers and merit, as it was. Otherwise stopReason is
 * 'stopped', 'workerError' (with `message`), 'noOperands' or 'noMaterials', and the layers are
 * null.
 */
export async function runNeedle(design: Design, operands: Operand[], settings: Settings, hooks: Hooks = {}) {
    if (!design || !Array.isArray(operands)) throw new Error('runNeedle: a design and a list of operands are required');
    const plan = planRun(settings) as Plan;
    if (hooks.signal?.aborted) return ended('stopped');
    const rows = synthesisRows(design, operands).filter(op => !isConstraint(op.type));
    if (rows.length === 0) return ended('noOperands');
    if (plan.pool.length === 0) return ended('noMaterials');

    const { history } = plan;
    const t0 = performance.now() - history.elapsedMs;
    const shown = [...history.rows];
    const mine: { run: number | null; queued: SynthesisEvent[]; finish: (result: Result) => void } = { run: null, queued: [], finish: () => {} };
    const done = new Promise<Result>(resolve => { mine.finish = resolve; });

    const handle = (event: SynthesisEvent) => {
        if (event.kind === 'started') {
            hooks.onStart?.();
            hooks.onProgress?.({ phase: 'scanning', activity: null });
        } else if (event.kind === 'activity') {
            hooks.onProgress?.({ phase: event.phase, activity: event.activity });
        } else if (event.kind === 'candidatePreview') {
            hooks.onProgress?.({ live: {
                frontLayers: layersOf(event.frontLayers), backLayers: layersOf(event.backLayers),
                mf: merit(event.merit), omf: merit(event.opticalMerit),
            } });
        } else if (event.kind === 'generation') {
            const row = rowOf(design, event.generation, history, t0);
            // A closing row repeats nothing a row of this run or of the history already shows.
            if (row.final && shown.some(g => Math.abs((g.mf as number) - (row.mf as number)) < 1e-12
                && sameLayers(g.frontSnap, row.frontSnap) && sameLayers(g.backSnap, row.backSnap))) return;
            shown.push(row);
            hooks.onGeneration?.(row);
        } else if (event.kind === 'seeded') {
            const front = layersOf(event.frontLayers);
            const back = layersOf(event.backLayers);
            hooks.onProgress?.({
                design: { frontLayers: front, backLayers: back },
                mf: merit(event.merit), mfBest: merit(event.merit),
                layerCount: optimizedLayerCount(design, event),
            });
        } else if (event.kind === 'restarted') {
            const front = layersOf(event.frontLayers);
            const back = layersOf(event.backLayers);
            hooks.onProgress?.({
                design: { frontLayers: front, backLayers: back },
                mf: merit(event.merit),
                layerCount: optimizedLayerCount(design, event),
                activity: { id: 'rescueApplied', factor: event.factor, totalNm: event.totalNm },
            });
        } else if (event.kind === 'finished') {
            mine.finish(resultOf(event));
        }
    };
    // The run's number comes back after it has started, and its first messages can come before
    // that: they wait for it.
    const stopListening = await onSynthesis((event) => {
        if (mine.run === null) mine.queued.push(event);
        else if (event.run === mine.run) handle(event);
    });
    try {
        try {
            mine.run = await startNeedle(requestFor(design, rows, plan, settings));
        } catch (error) {
            return ended('workerError', { message: String((error as { message?: unknown } | null)?.message ?? error) });
        }
        // A Stop answers at once: the run ends within an iteration, and what it still reports is
        // not shown.
        const onAbort = () => {
            stopSynthesis(mine.run as number);
            mine.finish(ended('stopped'));
        };
        hooks.signal?.addEventListener('abort', onAbort);
        if (hooks.signal?.aborted) onAbort();
        else {
            mine.queued.filter(event => event.run === mine.run).forEach(handle);
            mine.queued = [];
        }
        const result = await done;
        hooks.signal?.removeEventListener('abort', onAbort);
        return result;
    } finally {
        stopListening();
    }
}
