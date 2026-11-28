// One Structural run: simulated annealing over the structure of a design. Each iteration
// proposes needle insertions and random mutations (add, remove, split, merge, perturb), refines
// each, and takes one into the chain by the Metropolis test while the best design so far is kept;
// Deep search reheats into another basin when the chain stalls. The Structural Optimizer window
// runs it through runStructural, and the run itself is the backend's (`start_structural`): it
// reports as it goes and Stop ends it between the iterations of a refinement.

import { onSynthesis, startStructural, stopSynthesis } from '../../backend/index.ts';
import { randomSeed } from '../physics/errorAnalysis/mcConfig.js';
import { isConstraint } from '../physics/optimizer.js';
import {
    activeSide, buildARSeedCandidates, synthesisRows,
} from '../../components/windows/optimization/synthesisShared/synthesisMath.js';
import { designWithPool } from '../synthesis/poolRequest.js';
import { thicknessLimits } from '../synthesis/thicknessLimits.js';
import { planRun } from './settings.js';
import type { SynthesisEvent, StructuralRunRequest } from '../../backend/index.js';
import type { SynthLayer } from '../../backend/types/SynthLayer.js';
import type { StructuralStepView } from '../../backend/types/StructuralStepView.js';
type Design = NonNullable<Parameters<typeof synthesisRows>[0]>;
type Operand = Parameters<typeof synthesisRows>[1][number];
type Plan = ReturnType<typeof planRun>;
type ResultEvent = Extract<SynthesisEvent, { kind: 'finished' | 'structuralFinished' }>;
type Shown = Extract<StructuralStepView, { kind: 'started' }>['shown'];
type Hooks = { signal?: AbortSignal; onStart?: () => void; onProgress?: (patch: ReturnType<typeof progressOf>) => void; onRow?: (row: Record<string, unknown>) => void };

// The result of a run that ends without an answer.
const ended = (stopReason: string, extra: Record<string, unknown> = {}) => ({
    completed: false, stopReason, mf: null, omf: null, frontLayers: null, backLayers: null, ...extra,
});

// A merit as the window shows it: a number, or null where there is none.
const merit = (value: number | null) => (Number.isFinite(value) ? value : null);

// A layer as the window keeps it.
const layerOf = (layer: SynthLayer) => ({
    id: layer.id, material: layer.material, thickness: layer.thicknessNm, locked: !!layer.locked,
});
const layersOf = (layers: SynthLayer[] | null) => (layers || []).map(layerOf);

// A layer as the backend takes it.
const layerForBackend = (layer: { id?: string | null; material?: string; thickness?: number; locked?: boolean }) => ({
    id: layer.id, material: layer.material, thickness: layer.thickness || 0, locked: !!layer.locked,
});

// The starting designs the smart seed step refines, as the layers of the coating the run works
// on: the design's own for the design itself, a front template as it is on the front, and on the
// back reversed (a back stack runs substrate to exit) unless the design is back only.
function seedsFor(design: Design, plan: Plan) {
    if (!plan.smartSeed || !plan.pool.length) return [];
    const key = activeSide(design) === 'back' ? 'backLayers' : 'frontLayers';
    return buildARSeedCandidates({ design, pool: plan.pool, maxLayers: plan.maxLayers }).map((seed) => {
        let layers;
        if (seed.name === 'current') layers = design[key];
        else if (key === 'frontLayers') layers = seed.frontLayers;
        else layers = design.surfaceMode === 'back_only' ? seed.backLayers : [...seed.frontLayers].reverse();
        return { name: seed.name, layers: (layers || []).map(layerForBackend) };
    });
}

// The backend's request for a plan.
function requestFor(design: Design, rows: Operand[], plan: Plan): StructuralRunRequest {
    const { dMin, dMax } = thicknessLimits(design, rows as unknown as Parameters<typeof thicknessLimits>[1], plan);
    return {
        design: designWithPool(design, plan.pool),
        operands: rows,
        pool: plan.pool.map(entry => entry.id),
        maxIterations: plan.maxIter,
        targetMerit: plan.targetMF,
        temperature: plan.T0,
        jitter: plan.jitterPct,
        refineIterations: plan.refineIter,
        minThicknessNm: dMin,
        maxThicknessNm: Number.isFinite(dMax) ? dMax : null,
        addMaxNm: plan.addMaxNm,
        maxLayers: plan.maxLayers,
        kinds: [...plan.kinds],
        deepSearch: plan.deepSearch,
        deepBudgetMs: plan.deepMaxMin > 0 ? plan.deepMaxMin * 60000 : null,
        seed: plan.seed ?? randomSeed(),
        innerMethod: plan.innerEngine,
        threads: plan.threads,
        seeds: seedsFor(design, plan),
        history: {
            generation: plan.history.genNum, hasRows: plan.history.hasRows,
            elapsedMs: plan.history.elapsedMs, trendIteration: plan.history.trendIter,
        },
    };
}

// What a design the run reports becomes in the window's progress patch.
function designPatch(shown: Shown) {
    return {
        design: { frontLayers: layersOf(shown.frontLayers), backLayers: layersOf(shown.backLayers) },
        mf: merit(shown.merit), omf: merit(shown.opticalMerit), layerCount: shown.layers,
    };
}

// What one step of the run is, as the keys the window reads.
function progressOf(step: StructuralStepView) {
    switch (step.kind) {
    case 'activity': return { activity: { id: step.id, count: step.count } };
    case 'seed': return { seed: step.seed };
    case 'iteration': return { iter: step.iteration };
    case 'temperature': return { temp: step.temperature };
    case 'acceptRate': return { accRate: step.rate };
    case 'reheats': return { reheats: step.count };
    case 'started': {
        const patch = designPatch(step.shown);
        return { ...patch, mfBest: patch.mf, omfBest: patch.omf };
    }
    case 'best': return designPatch(step.shown);
    case 'trend': return { trend: { iter: step.iteration, cur: merit(step.current), best: merit(step.best) }, redraw: step.redraw };
    default: return {};
    }
}

// What the end of the run says, as the window reads it.
function resultOf(event: ResultEvent) {
    if (event.kind === 'finished') {
        if (event.end === 'failed') return ended('workerError', { message: event.error });
        return ended(event.end);
    }
    if (event.end === 'refineFailed') return ended('refineFailed', { completed: true, message: event.error });
    return {
        completed: true, stopReason: event.end,
        mf: merit(event.merit), omf: merit(event.opticalMerit),
        frontLayers: layersOf(event.frontLayers), backLayers: layersOf(event.backLayers),
        iters: event.iterations, reheats: event.reheats, seed: event.seed,
        ...(event.end === 'target' ? { stopMF: merit(event.merit) } : {}),
        ...(event.end === 'patience' ? { patience: event.patience } : {}),
    };
}

/**
 * Searches the structure of `design` against `operands` (merit operand rows; disabled rows and
 * PPEF rows are left out, MNT and MXT rows set the thickness bounds and are scored).
 *
 * settings (settings.js): { pool, maxIter, targetMF, T0, jitterPct, refineIter, dMin,
 * addMaxNm, maxLayers, kinds, deepSearch, deepMaxMin, seed, innerEngine, smartSeed, threads,
 * history }
 *   pool        required: the candidate materials, [{ id, name, mat }]
 *   threads     how many proposals an iteration refines at once; the answer depends on it
 *   seed        the random stream's seed, or null for a fresh one; the same seed, design,
 *               settings and thread count repeat the run
 *   history     { genNum, hasRows, elapsedMs, trendIter } of the history this run continues,
 *               for a window that keeps one across runs
 * Every other setting defaults to STRUCTURAL_DEFAULTS and the run defaults in settings.js. An
 * unknown setting or a value the run cannot take rejects the returned promise.
 *
 * hooks:
 *   signal            AbortSignal that stops the run
 *   onStart()         the run has started
 *   onProgress(patch) what changed:
 *                     activity  what the run is doing: { id: 'baseline' }, { id: 'smartSeeding',
 *                               count }, { id: 'refining', count } or { id: 'reheat', count }
 *                     seed      the seed the run draws from
 *                     iter, temp, accRate, reheats
 *                               the iteration under way, its temperature, the share of
 *                               iterations whose move was taken, and the reheats so far
 *                     design    the best { frontLayers, backLayers }, with mf, omf, layerCount,
 *                               and mfBest and omfBest at the start
 *                     trend     a point { iter, cur, best } of the merit trend; redraw is true
 *                               on even iterations and on a new best
 *   onRow(row)        a history row: { id, genNum, seed, kind ('seed', 'baseline' or the
 *                     mutation kind), mf, omf, dMF, side, layerCount, tot, tMs, insertMat,
 *                     layers, frontSnap, backSnap }. The starting design's row comes first, on
 *                     every run: genNum 0, or the next generation when the run block it
 *                     continues has rows
 *
 * Resolves to { completed, stopReason, mf, omf, frontLayers, backLayers }. A completed run ends
 * on 'maxIter', 'iterationCap' (Deep search's iteration limit), 'target' (with stopMF),
 * 'patience' (with patience, the iterations without a new best it waited), 'budget', 'layerCap',
 * 'noMutation' or 'refineFailed' (the starting design could not be refined, with the error as
 * `message`: then the layers and merit are null), with iters, reheats and seed. Otherwise
 * stopReason is 'stopped', 'workerError' (with `message`), 'noOperands' or 'noMaterials', and
 * the layers are null. The in-flight merit of a refinement is not reported.
 */
export async function runStructural(design: Design, operands: Operand[], settings: Record<string, unknown>, hooks: Hooks = {}) {
    if (!design || !Array.isArray(operands)) throw new Error('runStructural: a design and a list of operands are required');
    const plan = planRun(settings);
    if (hooks.signal?.aborted) return ended('stopped');
    const enabled = synthesisRows(design, operands);
    if (!enabled.some(op => !isConstraint(op.type))) return ended('noOperands');

    const mine: { run: number | null; queued: SynthesisEvent[]; finish: (result: ReturnType<typeof resultOf>) => void; rows: number } = { run: null, queued: [], finish: () => {}, rows: 0 };
    const done = new Promise<ReturnType<typeof resultOf>>(resolve => { mine.finish = resolve; });

    const handle = (event: SynthesisEvent) => {
        if (event.kind === 'started') {
            hooks.onStart?.();
        } else if (event.kind === 'structuralStep') {
            hooks.onProgress?.(progressOf(event.step));
        } else if (event.kind === 'structuralRow') {
            const { row } = event;
            const front = layersOf(row.frontLayers);
            const back = layersOf(row.backLayers);
            hooks.onRow?.({
                id: `${mine.run}:${++mine.rows}`,
                genNum: row.generation, seed: row.seed, kind: row.kind,
                mf: merit(row.merit), omf: merit(row.opticalMerit), dMF: row.dMerit,
                side: row.side, layerCount: row.layerCount, insertMat: row.inserted ?? null,
                tot: row.totalNm, tMs: row.elapsedMs,
                layers: layersOf(row.layers), frontSnap: front, backSnap: back,
            });
        } else if (event.kind === 'structuralFinished' || event.kind === 'finished') {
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
            mine.run = await startStructural(requestFor(design, enabled, plan));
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
