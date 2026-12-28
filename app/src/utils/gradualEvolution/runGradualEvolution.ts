import type { GradualRunRequest } from '../../backend/types/GradualRunRequest.js';
import type { SynthesisEvent } from '../../backend/types/SynthesisEvent.js';
import type { ActivityView } from '../../backend/types/ActivityView.js';
import type { SynthLayer } from '../../backend/types/SynthLayer.js';
import type { SavedLayer } from '../io/newDesign.js';
type Design = NonNullable<Parameters<typeof synthesisRows>[0]> & NonNullable<Parameters<typeof designWithPool>[0]>;
type Operand = Parameters<typeof synthesisRows>[1][number];
type Plan = ReturnType<typeof planRun>;
type Pool = Parameters<typeof buildARSeedCandidates>[0]['pool'];
export type Result = { completed: boolean; stopReason: string; mf: number | null; frontLayers: SavedLayer[] | null; backLayers: SavedLayer[] | null; message?: string | null; geSteps?: number | null; stopMF?: number | null };
export type WindowLayer = { id: string | null; material: string; thickness: number; locked: boolean };
type Stack = { frontLayers: WindowLayer[]; backLayers: WindowLayer[] };
export type Progress = { phase?: string; activity?: ActivityView | null; design?: Stack; live?: Stack & { mf: number | null; omf: number | null }; mf?: number; omf?: number; mfBest?: number; omfBest?: number; layerCount?: number; geSteps?: number };
export type HistoryRow = { id: string; genNum: number; type: string; mf: number | null; omf: number | null; dMF: number | null; side: string; layerCount: number; insertMat: string | null; tot: number; tMs: number; layers: WindowLayer[]; frontSnap: WindowLayer[]; backSnap: WindowLayer[] };
export type RowInfo = { replacesLast: boolean; layerCount: number; mfBest: number | null; omf: number | null };
export type Hooks = { signal?: AbortSignal; onStart?: () => void; onProgress?: (patch: Progress) => void; onRow?: (row: HistoryRow, info: RowInfo) => void };
type Report = Extract<SynthesisEvent, { kind: 'reported' }>;
type Finished = Extract<SynthesisEvent, { kind: 'finished' }>;
// One Gradual Evolution run: a design grown by needle insertion with forced increases of total
// optical thickness between needle optimizations (Tikhonravov et al., Appl. Opt. 46, 704
// (2007)). Each cycle scans every scanned side for improving needles and refines the best of
// them; when none improves, a structural step (a forced thickness step, or a layer swap at the
// layer limit) moves the design on. The Gradual Evolution window runs it through
// runGradualEvolution, and the run itself is the backend's (`start_gradual`): it reports as it
// goes and Stop ends it between the iterations of a refinement.

import { onSynthesis, startGradual, stopSynthesis } from '../../backend/index.ts';
import {
    buildARSeedCandidates, optimizedLayerCount, synthesisRows,
} from '../../components/windows/optimization/synthesisShared/synthesisMath.js';
import { designWithPool } from '../synthesis/poolRequest.js';
import { GE_DEFAULTS, planRun } from './settings.js';

// The result of a run that ends without an answer.
const ended = (stopReason: string, extra: Partial<Result> = {}): Result => ({
    completed: false, stopReason, mf: null, frontLayers: null, backLayers: null, ...extra,
});

// A merit as the window shows it: a number, or null where there is none.
const merit = (value: number | null) => (Number.isFinite(value) ? value : null);

// A layer as the window keeps it.
const layerOf = (layer: SynthLayer) => ({
    id: layer.id, material: layer.material, thickness: layer.thicknessNm, locked: !!layer.locked,
});
const layersOf = (layers: SynthLayer[] | null) => (layers || []).map(layerOf);

// A layer as the backend takes it.
const layerForBackend = (layer: SavedLayer) => ({
    id: layer.id, material: layer.material, thickness: layer.thickness || 0, locked: !!layer.locked,
});

// The starting designs the smart seed step refines, or none where it is off or the bulk is kept.
function seedsFor(design: Design, plan: Plan) {
    if (!plan.smartSeed || plan.preserveBulk) return [];
    return buildARSeedCandidates({ design, pool: plan.pool as Pool, maxLayers: plan.maxLayers }).map(seed => ({
        name: seed.name,
        frontLayers: seed.frontLayers.map(layerForBackend),
        backLayers: seed.backLayers.map(layerForBackend),
    }));
}

// The backend's request for a plan.
function requestFor(design: Design, rows: Operand[], plan: Plan, settings: Record<string, unknown>): GradualRunRequest {
    const pick = (key: 'candidateSearch' | 'sensitivity') => (settings[key] ?? GE_DEFAULTS[key]) as string;
    return {
        design: designWithPool(design, plan.pool as { id: string }[]),
        operands: rows,
        pool: plan.pool.map(entry => entry.id as string),
        maxLayers: plan.maxLayers,
        maxSteps: plan.maxGeCycles,
        targetMerit: Number.isFinite(plan.targetMF) ? plan.targetMF : null,
        minThicknessNm: plan.dMin,
        refineIterations: plan.refineIter,
        innerMethod: plan.innerEngine,
        candidateSearch: pick('candidateSearch'),
        sensitivity: pick('sensitivity'),
        batchSize: plan.threads,
        preserveBulk: plan.preserveBulk,
        consolidate: plan.consolidate,
        consolidateTolerance: plan.consolidateTol,
        deepSearch: plan.deepSearch,
        stepsBefore: plan.history.geSteps,
        meritBefore: Number.isFinite(plan.history.bestMF) ? plan.history.bestMF : null,
        hasRows: plan.history.hasRows,
        seeds: seedsFor(design, plan),
    };
}

// The readout a report moves, as the keys the window reads.
function readoutOf(design: Design, event: Report) {
    const readout: Partial<Pick<Progress, "mf" | "omf" | "mfBest" | "omfBest" | "layerCount" | "geSteps">> = {};
    const put = (key: keyof typeof readout, value: number | null) => { if (value != null) readout[key] = value; };
    put('mf', merit(event.merit));
    put('omf', merit(event.opticalMerit));
    put('mfBest', merit(event.bestMerit));
    put('omfBest', merit(event.bestOpticalMerit));
    readout.layerCount = optimizedLayerCount(design, event);
    put('geSteps', event.steps);
    return readout;
}

// What the end of the run says, as the window reads it.
function resultOf(event: Finished) {
    if (event.end === 'stopped' || event.end === 'noOperands' || event.end === 'noMaterials') {
        return ended(event.end);
    }
    if (event.end === 'failed') return ended('workerError', { message: event.error });
    return {
        ...ended(event.end), completed: true,
        mf: merit(event.merit),
        frontLayers: layersOf(event.frontLayers), backLayers: layersOf(event.backLayers),
        geSteps: event.steps,
        ...(event.end === 'target' ? { stopMF: merit(event.merit) } : {}),
    };
}

/**
 * Grows `design` against `operands` (merit operand rows; disabled rows and PPEF rows are left
 * out, MNT and MXT rows kept).
 *
 * settings (settings.js): { pool, maxLayers, maxGeCycles, targetMF, refineIter, dMin,
 * deepSearch, innerEngine, candidateSearch, sensitivity, smartSeed, seedMode, consolidate,
 * consolidateTol, threads, history }
 *   pool        required: the candidate materials, [{ id, name, mat }]
 *   threads     how many candidates are refined as one batch; the answer depends on it
 *   history     { genNum, geSteps, bestMF, elapsedMs, hasRows } of the history this run
 *               continues, for a window that keeps one across runs
 * An unknown setting or a value the run cannot take rejects the returned promise.
 *
 * hooks:
 *   signal                AbortSignal that stops the run
 *   onStart()             the run has started
 *   onProgress(patch)     what changed:
 *                         phase     'scanning' | 'refining'
 *                         activity  what the run is doing, or null: { id: 'smartSeeding', count },
 *                                   { id: 'seedKeptBulk' }, { id: 'seedRefining' },
 *                                   { id: 'scanning', side }, { id: 'refiningCandidates', count,
 *                                   side }, { id: 'geScanning' }, { id: 'freeing' }, { id:
 *                                   'perturbing' } or { id: 'consolidating' }; side is 'front'
 *                                   or 'back' when both sides are scanned, else null
 *                         design    the { frontLayers, backLayers } the run goes on from, with
 *                                   mf and layerCount, and omf, mfBest, omfBest and geSteps when
 *                                   they change with it
 *   onRow(row, info)      a history row: { id, genNum, type ('seed', 'baseline', 'needle',
 *                         'refine', 'ge', 'clean' or 'perturb'), mf, omf, dMF, side,
 *                         layerCount, tot, tMs, insertMat, layers, frontSnap, backSnap }. With
 *                         info.replacesLast it is the run's last row again, refined further
 *                         (same id). info.layerCount, info.mfBest and info.omf are the readout
 *                         that goes with it
 *
 * Resolves to { completed, stopReason, mf, frontLayers, backLayers }. A completed run ends on
 * 'target' (with stopMF, the merit that reached it), 'maxGeCycles' or 'stuck' (no step left),
 * its best design consolidated, and its layers are its answer (also geSteps, the run's GE-step
 * count). Otherwise stopReason is 'stopped', 'workerError' (with `message`), 'noOperands' or
 * 'noMaterials', and the layers are null.
 */
export async function runGradualEvolution(design: Design, operands: Operand[], settings: Record<string, unknown>, hooks: Hooks = {}) {
    if (!design || !Array.isArray(operands)) throw new Error('runGradualEvolution: a design and a list of operands are required');
    const plan = planRun(settings);
    if (hooks.signal?.aborted) return ended('stopped');
    const rows = synthesisRows(design, operands);
    if (rows.length === 0) return ended('noOperands');
    if (plan.pool.length === 0) return ended('noMaterials');

    const { history } = plan;
    const t0 = performance.now() - history.elapsedMs;
    const mine: { run: number | null; queued: SynthesisEvent[]; finish: (result: Result) => void } = { run: null, queued: [], finish: () => {} };
    const done = new Promise<Result>(resolve => { mine.finish = resolve; });

    const handle = (event: SynthesisEvent) => {
        if (event.kind === 'started') {
            hooks.onStart?.();
            hooks.onProgress?.({ phase: 'refining', activity: null });
        } else if (event.kind === 'activity') {
            hooks.onProgress?.({ phase: event.phase, activity: event.activity });
        } else if (event.kind === 'candidatePreview') {
            hooks.onProgress?.({ live: {
                frontLayers: layersOf(event.frontLayers), backLayers: layersOf(event.backLayers),
                mf: merit(event.merit), omf: merit(event.opticalMerit),
            } });
        } else if (event.kind === 'reported') {
            hooks.onProgress?.({
                design: { frontLayers: layersOf(event.frontLayers), backLayers: layersOf(event.backLayers) },
                ...readoutOf(design, event),
            });
        } else if (event.kind === 'row') {
            const { row } = event;
            const front = layersOf(row.frontLayers);
            const back = layersOf(row.backLayers);
            const layerCount = optimizedLayerCount(design, row);
            hooks.onRow?.({
                id: `${mine.run}:${row.id}`,
                genNum: history.genNum + row.number, type: row.kind,
                mf: merit(row.merit), omf: merit(row.opticalMerit), dMF: row.dMerit,
                side: row.side, layerCount, insertMat: row.inserted ?? null,
                tot: row.totalNm, tMs: performance.now() - t0,
                layers: row.side === 'back' ? back : front, frontSnap: front, backSnap: back,
            }, {
                replacesLast: event.replacesLast, layerCount,
                mfBest: merit(event.bestMerit), omf: merit(event.opticalMerit),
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
            mine.run = await startGradual(requestFor(design, rows, plan, settings));
        } catch (error) {
            return ended('workerError', { message: String((error as { message?: unknown } | null | undefined)?.message ?? error) });
        }
        // A Stop answers at once: the run ends within an iteration, and what it still reports is
        // not shown.
        const onAbort = () => {
            stopSynthesis(mine.run!);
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
