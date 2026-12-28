// One refinement run: the layer thicknesses of a design optimized against its
// merit operands by a Refinement method. The Refinement window runs it through
// runRefinement, and the run itself is the backend's (`start_refinement`): it
// reports as the run goes and Stop ends it.

import { onRefinement, startRefinement, stopRefinement } from '../../backend/index.ts';
import { embedDesignMaterials } from '../materials/designMaterials.js';
import { appendMfSample } from './meritTrend.js';

import type { RefinementEvent } from '../../backend/types/RefinementEvent.js';
import type { RefinementLayers } from '../../backend/types/RefinementLayers.js';
import type { RefinementRequest } from '../../backend/types/RefinementRequest.js';
import type { SavedDesign, SavedLayer, SavedMeritOperand } from '../io/newDesign.js';

type Design<L extends SavedLayer> = Omit<SavedDesign, 'frontLayers' | 'backLayers'> & {
    frontLayers?: L[] | null;
    backLayers?: L[] | null;
};
type Settings = {
    method: string | string[];
    maxIter?: number | null;
    automaticLimits?: boolean;
    threads?: number | null;
    nRestarts?: number | null;
    perturbPct?: number | null;
    seed?: number | null;
    minThickness?: number | null;
};
type History = { iter: number; mf: number }[];
type LayerLists<L extends SavedLayer> = { frontLayers: L[]; backLayers: L[] };
type Merit = { mf: number | null; omf: number | null };
type Result<L extends SavedLayer> = Merit & {
    completed: boolean; stopReason: string; message?: string;
    mfInitial: number | null; omfInitial: number | null; iter: number; seed: number | null;
    frontLayers: L[] | null; backLayers: L[] | null;
};
export type RunPosition = { methodIndex: number; restartsDone: number };
type Progress<L extends SavedLayer> = Partial<Merit> & {
    iter?: number; mfBest?: number | null; omfBest?: number | null;
    mfInitial?: number | null; omfInitial?: number | null; mfHistory?: History; position?: RunPosition;
    design?: LayerLists<L>; best?: Merit & LayerLists<L>;
};
type RecordRow<L extends SavedLayer> = Merit & LayerLists<L> & {
    method: string; restarts?: number; iter: number; layerSide: 'frontLayers' | 'backLayers';
    mfHistory: History; seed?: number;
};
type Hooks<L extends SavedLayer> = {
    signal?: AbortSignal;
    onStart?: (value: { seed: number | null }) => void;
    onProgress?: (patch: Progress<L>) => void;
    onRecord?: (row: RecordRow<L>) => void;
};

// The result of a run that ends before it starts.
const ended = (stopReason: string, extra: { message?: string } = {}): Result<never> => ({
    completed: false, stopReason,
    mf: null, omf: null, mfInitial: null, omfInitial: null, iter: 0,
    frontLayers: null, backLayers: null, seed: null,
    ...extra,
});

// The design's layer lists with the thicknesses a run reports for each side, in the
// order of the design's layers.
function withThicknesses<L extends SavedLayer>(design: Design<L>, layers: RefinementLayers): LayerLists<L> {
    const apply = (list: L[] | null | undefined, thicknesses: number[] | undefined) => (list || []).map((layer, i) => (
        thicknesses?.[i] === undefined ? layer : { ...layer, thickness: thicknesses[i] }));
    return {
        frontLayers: apply(design.frontLayers, layers?.front),
        backLayers: apply(design.backLayers, layers?.back),
    };
}

// The merit as the window shows it: a number, or null where there is none.
const merit = (value: number | null) => (Number.isFinite(value) ? value : null);

function progressOf<L extends SavedLayer>(design: Design<L>, event: Extract<RefinementEvent, { kind: 'progress' }>, history: History): Progress<L> {
    const shown = withThicknesses(design, event.layers);
    const scores = { mf: merit(event.merit), omf: merit(event.opticalMerit) };
    const best = event.bestMerit != null && event.merit != null && event.merit <= event.bestMerit;
    return {
        ...scores, iter: event.iteration, mfBest: merit(event.bestMerit), mfHistory: history,
        position: { methodIndex: event.methodIndex, restartsDone: event.restartsDone },
        design: shown, ...(best ? { best: { ...scores, ...shown } } : {}),
    };
}

// The methods a `method` setting names: an id, a list of ids, or 'all'.
const methodsOf = (method: Settings["method"]) => (Array.isArray(method) ? method : [method]);

// The backend's request for these settings.
function requestFor(design: Design<SavedLayer>, operands: SavedMeritOperand[], settings: Settings): RefinementRequest {
    return {
        design: embedDesignMaterials(design),
        operands,
        methods: methodsOf(settings.method),
        maxIterations: settings.maxIter ?? null,
        automaticLimits: settings.automaticLimits,
        threads: settings.threads ?? null,
        restarts: settings.nRestarts ?? null,
        perturbPercent: settings.perturbPct ?? null,
        seed: settings.seed ?? null,
        minThicknessNm: settings.minThickness ?? null,
    };
}

/**
 * Refines `design` against `operands` (merit operand rows; disabled rows are
 * left out, and a row that cannot be evaluated refuses the run).
 *
 * settings: { method, maxIter, automaticLimits, nRestarts, perturbPct, seed }
 *   method      a method id, or a list of ids tried one by one from the same
 *               start, keeping the best; 'all' is every method
 *   maxIter     iteration limit per method and per restart; omit for automatic convergence
 *               for one method or the comparison budgets for a list
 *   automaticLimits  use automatic ceilings for a list too if maxIter is omitted
 *   nRestarts, perturbPct   multi-start restarts and their ± thickness percent
 *   seed        seed of the stochastic methods; empty draws one (result.seed)
 *   minThickness  the thinnest any layer may get, nm; default the engine's floor
 *
 * hooks:
 *   signal             AbortSignal that stops the run
 *   onStart({ seed })  the run has started; seed is null for a run that draws none
 *   onProgress(patch)  readout values that changed: iter, mf, mfBest, omf, omfBest,
 *                      mfInitial, omfInitial, mfHistory, position; `design`, the
 *                      layers to show live; `best`, the best design so far
 *   onRecord(row)      a method that ran to its own end: { method, restarts?, iter,
 *                      mf, omf, frontLayers, backLayers, layerSide, mfHistory, seed? }
 *
 * Resolves to { completed, stopReason, mf, omf, mfInitial, omfInitial, iter,
 * frontLayers, backLayers, seed }; a run that ends before it starts has nulls
 * there. stopReason: 'target', 'maxiter', 'stalled', 'best:<method>' (a list),
 * 'restartsDone' (multi-start), 'stopped', 'noOperands', or 'invalidOperand'
 * with `message`. Only a completed run's layers are its answer.
 */
export async function runRefinement<L extends SavedLayer>(design: Design<L>, operands: SavedMeritOperand[], settings: Settings, hooks: Hooks<L> = {}): Promise<Result<L>> {
    if (!design || !Array.isArray(operands)) throw new Error('runRefinement: a design and a list of operands are required');
    if (hooks.signal?.aborted) return ended('stopped');
    if (!operands.some(op => op.enabled)) return ended('noOperands');
    const layerSide = design.surfaceMode === 'back_only' ? 'backLayers' : 'frontLayers';
    const mine: { run: number | null; queued: RefinementEvent[]; history: History; finish: ((result: Result<L>) => void) | null } = { run: null, queued: [], history: [], finish: null };
    const done = new Promise<Result<L>>(resolve => { mine.finish = resolve; });

    const handle = (event: RefinementEvent) => {
        if (event.kind === 'started') hooks.onStart?.({ seed: event.seed });
        else if (event.kind === 'start') {
            hooks.onProgress?.({
                mfInitial: merit(event.merit), omfInitial: merit(event.opticalMerit),
                mf: merit(event.merit), omf: merit(event.opticalMerit),
                mfBest: merit(event.merit), omfBest: merit(event.opticalMerit),
            });
        } else if (event.kind === 'progress') {
            mine.history = appendMfSample(mine.history, event.iteration, event.merit);
            hooks.onProgress?.(progressOf(design, event, mine.history));
        } else if (event.kind === 'record') {
            mine.history = [];
            hooks.onRecord?.({
                method: event.method, ...(event.restarts != null ? { restarts: event.restarts } : {}),
                iter: event.iterations, mf: merit(event.merit), omf: merit(event.opticalMerit),
                ...withThicknesses(design, event.layers), layerSide,
                mfHistory: event.history.map(([iter, mf]) => ({ iter, mf })),
                ...(event.seed != null ? { seed: event.seed } : {}),
            });
        } else if (event.kind === 'finished') {
            const layers = event.layers ? withThicknesses(design, event.layers) : { frontLayers: null, backLayers: null };
            mine.finish!(event.error
                ? ended('invalidOperand', { message: event.error })
                : {
                    completed: event.completed, stopReason: event.end, message: event.message ?? undefined,
                    mf: merit(event.merit), omf: merit(event.opticalMerit),
                    mfInitial: merit(event.initialMerit), omfInitial: merit(event.initialOpticalMerit),
                    iter: event.iterations, seed: event.seed, ...layers,
                });
        }
    };
    // The run's number comes back after it has started, and its first messages can come
    // before that: they wait for it.
    const stopListening = await onRefinement((event) => {
        if (mine.run === null) mine.queued.push(event);
        else if (event.run === mine.run) handle(event);
    });
    try {
        if (hooks.signal?.aborted) return ended('stopped');
        try {
            mine.run = await startRefinement(requestFor(design, operands, settings));
        } catch (error) {
            return ended('invalidOperand', { message: String((error as Error | null)?.message ?? error) });
        }
        const onAbort = () => { stopRefinement(mine.run!); };
        hooks.signal?.addEventListener('abort', onAbort);
        if (hooks.signal?.aborted) onAbort();
        mine.queued.filter(event => event.run === mine.run).forEach(handle);
        mine.queued = [];
        const result = await done;
        hooks.signal?.removeEventListener('abort', onAbort);
        return result;
    } finally {
        stopListening();
    }
}
