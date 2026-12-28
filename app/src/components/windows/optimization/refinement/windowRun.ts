import { claimRefinementWriter } from './designWriter.js';
import { cycleLimit, type CycleChoice } from '../../../../utils/refinement/methods.js';
import { getThreadCount } from '../../../../utils/synthesis/synthesisConfig/threads.js';
// Starts a refinement run for the Refinement window and shows it. The window's
// fields become the run's settings; what the run reports lands on the readout,
// the live design, Best, the Design History and the end-of-run badge.
//
// A plain function of the `ctx` bag useRefinement.js builds (buildRunCtx): its
// refs, state setters, cache helpers and the locale table `t`.

import { runRefinement, type RunPosition } from '../../../../utils/refinement/runRefinement.js';
import type { RefObject } from 'react';
import type { DesignState } from '../../../../state/runDesignApply.js';
import type { SavedDesign, SavedLayer, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
import type { Best, HistoryEntry, Stacks } from './sessionState.js';
type Hooks = NonNullable<Parameters<typeof runRefinement>[3]>;
type Progress = Parameters<NonNullable<Hooks['onProgress']>>[0];
type RecordRow = Parameters<NonNullable<Hooks['onRecord']>>[0];
type Result = Awaited<ReturnType<typeof runRefinement>>;
type Side = 'frontLayers' | 'backLayers';
type Ref<T> = RefObject<T>;
export type ActiveRun = { controller: AbortController; revision: number | undefined };
type Context = { getDesignState: () => DesignState; getDesignRevision: () => number; methodRef: Ref<string | string[]>; cyclesRef: Ref<CycleChoice>; nRestartsRef: Ref<number>; perturbPctRef: Ref<number>; seedRef: Ref<number | null>; designRef: Ref<SavedDesign>; operandsRef: Ref<SavedMeritOperand[]>; checkpointRef: Ref<(() => void) | null>; updateDesignRef: Ref<(patch: Partial<SavedDesign>, options?: { transient?: boolean }) => void>; baselineRef: Ref<boolean>; runningRef: Ref<boolean>; lastBestRef: Ref<Best | null>; activeRunRef: Ref<ActiveRun | null>; abortRef: Ref<AbortController | null>; commitBaseline: (stacks: Stacks) => void; bumpRunCount: () => number; addHistEntry: (entry: HistoryEntry) => void; setSeed: (value: number | null) => void; setRunning: (value: boolean) => void; setCanReset: (value: boolean) => void; setStopReason: (value: string | null) => void; setMfInitial: (value: number | null) => void; setOmfInitial: (value: number | null) => void; setMf: (value: number | null) => void; setMfBest: (value: number | null) => void; setOmf: (value: number | null) => void; setOmfBest: (value: number | null) => void; setIter: (value: number) => void; setMfHistory: (value: { iter: number; mf: number }[]) => void; setPosition: (value: RunPosition | null) => void; t: typeof en };
type Run = {
    sides: Side[]; method: string | string[]; num: number | null; fullTrend: HistoryEntry['mfHistory'] | null;
    status: () => 'active' | 'stopped' | 'discarded'; publish: (layers: Stacks) => void;
};

// Compare with the stored layers. React may still be rendering the previous
// frame and another optimizer can publish between two identical reports.
function publishChanges(ctx: Context, id: string) {
    const same = (a: SavedLayer[], b: SavedLayer[]) =>
        a.length === b.length && a.every((layer, i) => layer.id === b[i]!.id
            && layer.material === b[i]!.material && layer.thickness === b[i]!.thickness);
    return ({ frontLayers, backLayers }: Stacks) => {
        const current = ctx.getDesignState().designs[id];
        if (!current || (same(current.frontLayers, frontLayers) && same(current.backLayers, backLayers))) return;
        ctx.updateDesignRef.current({ frontLayers, backLayers }, { transient: true });
    };
}

// Readout values a run reports, and the setter that shows each.
const PATCH_SETTERS = [
    ['mfInitial', 'setMfInitial'], ['omfInitial', 'setOmfInitial'],
    ['mf', 'setMf'], ['mfBest', 'setMfBest'], ['omf', 'setOmf'], ['omfBest', 'setOmfBest'],
    ['iter', 'setIter'], ['mfHistory', 'setMfHistory'], ['position', 'setPosition'],
] as const;

// Ends that leave no badge: a stop by the user, a worker failing part-way
// (the run keeps what it had shown), and a multi-start, whose last restart
// says nothing about the others.
const NO_BADGE = new Set(['stopped', 'workerError', 'restartsDone']);

function settingsOf(ctx: Context) {
    const method = ctx.methodRef.current;
    const cycles = ctx.cyclesRef.current;
    return {
        method,
        threads: getThreadCount(),
        maxIter: cycleLimit(cycles),
        automaticLimits: method === 'all' && cycles.mode === 'automatic',
        nRestarts: ctx.nRestartsRef.current,
        perturbPct: ctx.perturbPctRef.current,
        seed: ctx.seedRef.current,
    };
}

// The layer stacks a surface mode optimizes. A symmetric coating's back follows
// its front.
const OPTIMIZED_SIDES: Record<string, Side[]> = { back_only: ['backLayers'], both_independent: ['frontLayers', 'backLayers'] };
const optimizedSides = (surfaceMode?: string): Side[] => OPTIMIZED_SIDES[surfaceMode!] || ['frontLayers'];

// What Best applies (useRefinement.js applyBest): the run's best, on the sides
// the run optimized, whatever the surface mode is when Best is pressed.
const bestRecord = (best: { mf: number | null; omf: number | null; frontLayers: SavedLayer[] | null; backLayers: SavedLayer[] | null }, sides: Side[]): Best => ({
    mfBest: best.mf, omf: best.omf, frontLayers: best.frontLayers, backLayers: best.backLayers, sides,
});

// The run has started: one undo checkpoint and Reset baseline per session, the
// seed it drew shown in the seed field, and the previous run's result cleared.
// The readout starts empty: the run's start values come from its workers a
// little later (utils/refinement), and until then the last run's would read as
// this one's.
function beginRun(ctx: Context, design: SavedDesign, seed: number | null) {
    if (!ctx.baselineRef.current) {
        ctx.checkpointRef.current && ctx.checkpointRef.current();
        ctx.commitBaseline({ frontLayers: design.frontLayers, backLayers: design.backLayers });
        ctx.baselineRef.current = true;
    }
    if (seed != null) ctx.setSeed(seed);
    ctx.setCanReset(true);
    ctx.setStopReason(null);
    ctx.lastBestRef.current = null;
    for (const setter of ['setMfInitial', 'setOmfInitial', 'setMf', 'setMfBest', 'setOmf', 'setOmfBest'] as const) ctx[setter](null);
    ctx.setMfHistory([]);
    ctx.setIter(0);
}

// Best works from the run's best as soon as there is one.
function showProgress(ctx: Context, patch: Progress, run: Run) {
    for (const [key, setter] of PATCH_SETTERS) if (key in patch) (ctx as unknown as Record<string, (value: unknown) => void>)[setter]!(patch[key as keyof Progress]);
    if (patch.design) run.publish(patch.design);
    if (patch.best) ctx.lastBestRef.current = bestRecord(patch.best, run.sides);
}

// A history row for a method the run finished, stamped with the run it belongs
// to (HistoryPanel.js groups the rows by it): the run's number and the method
// setting it ran with.
function recordRow(ctx: Context, row: RecordRow, run: Run) {
    // The full method history fills gaps between throttled progress samples.
    // For multiple methods or restarts, the live plot tracks the wider run.
    if (typeof run.method === 'string' && run.method !== 'all' && row.restarts == null) {
        run.fullTrend = row.mfHistory;
    }
    const tr = ctx.t.refinement;
    const stacks = Object.fromEntries(run.sides.map(side => [side, row[side] || []]));
    const name = (tr.methods as Record<string, string>)[row.method] || row.method;
    ctx.addHistEntry({
        id: Math.random().toString(36).slice(2),
        label: row.restarts ? `${name} (×${row.restarts})` : name,
        method: row.method, runNum: run.num, runMethod: run.method,
        iter: row.iter, mf: row.mf, omf: row.omf, stacks,
        layerCount: Object.values(stacks).reduce((total, layers) => total + layers.length, 0),
        layerSide: row.layerSide,
        mfHistory: row.mfHistory,
        ...(row.seed != null ? { seed: row.seed } : {}),
    });
}

function badgeOf(result: Result | { completed: false; stopReason: string; message?: string }) {
    if (NO_BADGE.has(result.stopReason)) return null;
    if (result.stopReason === 'invalidOperand') return `invalidOperand:${result.message}`;
    return result.stopReason;
}

// The run is over. A completed run puts its best design on screen and arms Best
// with it; any run ends with its badge, unless the window has moved on to
// another design.
function endWindowRun(ctx: Context, result: Result | { completed: false; stopReason: string; message?: string }, run: Run) {
    const status = run.status();
    if (status === 'discarded') return;
    // Stop freezes the displayed stack. The solver can still return a better
    // candidate for an explicit Best press, including after the last preview.
    if (status === 'stopped') {
        if (run.num != null && 'frontLayers' in result && result.frontLayers && result.mf != null) {
            ctx.lastBestRef.current = bestRecord(result, run.sides);
            ctx.setMfBest(result.mf);
            ctx.setOmfBest(result.omf);
        }
        return;
    }
    ctx.runningRef.current = false;
    ctx.setRunning(false);
    ctx.setPosition(null);
    if (result.completed && run.fullTrend?.length) ctx.setMfHistory(run.fullTrend);
    if (result.completed && 'frontLayers' in result && result.frontLayers) {
        // Progress is sampled. The last sample can differ from the layers
        // returned by the solver, so publish their scores in the same update.
        ctx.setMf(result.mf);
        ctx.setOmf(result.omf);
        ctx.setMfBest(result.mf);
        ctx.setOmfBest(result.omf);
        ctx.setMfInitial(result.mfInitial);
        ctx.setOmfInitial(result.omfInitial);
        ctx.setIter(result.iter);
        run.publish({ frontLayers: result.frontLayers, backLayers: result.backLayers as SavedLayer[] });
        ctx.lastBestRef.current = bestRecord(result, run.sides);
    }
    ctx.setStopReason(badgeOf(result));
}

// Only an explicit Stop or Best leaves this run eligible to report its best
// candidate. Reset, a new writer, a different design or an edit discard it.
function runStatus(ctx: Context, id: string, controller: AbortController, ownsDesign: () => boolean) {
    const active = ctx.activeRunRef.current;
    if (active?.controller !== controller || !ownsDesign() || ctx.designRef.current?.id !== id) return 'discarded';
    // A solver report can arrive before an editor write has rendered.
    if (active.revision !== ctx.getDesignRevision?.()) return 'discarded';
    return controller.signal.aborted ? 'stopped' : 'active';
}

/**
 * Starts a run of the window's method on the design and operands on screen.
 * The window owns the run as soon as it requests it. Only a validated start
 * takes an undo checkpoint. A replaced run cannot update the new owner's view.
 */
export function startWindowRun(ctx: Context) {
    if (ctx.runningRef.current) return Promise.resolve();
    const design = ctx.designRef.current;
    const settings = settingsOf(ctx);
    const controller = new AbortController();
    const writer = claimRefinementWriter(design.id, controller);
    if (!writer) return Promise.resolve();
    ctx.activeRunRef.current = { controller, revision: ctx.getDesignRevision?.() };
    ctx.abortRef.current = controller;
    ctx.runningRef.current = true;
    ctx.setRunning(true);
    const run: Run = {
        sides: optimizedSides(design.surfaceMode),
        method: settings.method,
        num: null,
        fullTrend: null,
        status: () => runStatus(ctx, design.id, controller, writer.current),
        publish: publishChanges(ctx, design.id),
    };
    // One number per Run press, however many methods it runs.
    const onStart = ({ seed }: { seed: number | null }) => {
        if (run.status() !== 'active') return;
        beginRun(ctx, design, seed);
        run.num = ctx.bumpRunCount();
    };
    const hooks = {
        signal: controller.signal,
        onStart,
        onProgress: (patch: Progress) => { if (run.status() === 'active') showProgress(ctx, patch, run); },
        onRecord: (row: RecordRow) => { if (run.status() === 'active') recordRow(ctx, row, run); },
    };
    return runRefinement(design, ctx.operandsRef.current || [], settings, hooks)
        .then(result => endWindowRun(ctx, result, run))
        .catch(err => {
            console.error('[Refine] the run failed:', err);
            endWindowRun(ctx, { completed: false, stopReason: 'stopped' }, run);
        }).finally(writer.release);
}
