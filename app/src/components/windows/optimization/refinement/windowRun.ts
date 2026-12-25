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
import type { SavedDesign, SavedLayer, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
import type { Best, HistoryEntry, Stacks } from './sessionState.js';
type Hooks = NonNullable<Parameters<typeof runRefinement>[3]>;
type Progress = Parameters<NonNullable<Hooks['onProgress']>>[0];
type RecordRow = Parameters<NonNullable<Hooks['onRecord']>>[0];
type Result = Awaited<ReturnType<typeof runRefinement>>;
type Side = 'frontLayers' | 'backLayers';
type Ref<T> = RefObject<T>;
type Context = { methodRef: Ref<string | string[]>; cyclesRef: Ref<CycleChoice>; nRestartsRef: Ref<number>; perturbPctRef: Ref<number>; seedRef: Ref<number | null>; designRef: Ref<SavedDesign>; operandsRef: Ref<SavedMeritOperand[]>; checkpointRef: Ref<(() => void) | null>; updateDesignRef: Ref<(patch: Partial<SavedDesign>, options?: { transient?: boolean }) => void>; baselineRef: Ref<boolean>; runningRef: Ref<boolean>; lastBestRef: Ref<Best | null>; activeRunRef: Ref<object | null>; abortRef: Ref<AbortController | null>; commitBaseline: (stacks: Stacks) => void; bumpRunCount: () => number; addHistEntry: (entry: HistoryEntry) => void; setSeed: (value: number | null) => void; setRunning: (value: boolean) => void; setCanReset: (value: boolean) => void; setStopReason: (value: string | null) => void; setMfInitial: (value: number | null) => void; setOmfInitial: (value: number | null) => void; setMf: (value: number | null) => void; setMfBest: (value: number | null) => void; setOmf: (value: number | null) => void; setOmfBest: (value: number | null) => void; setIter: (value: number) => void; setMfHistory: (value: { iter: number; mf: number }[]) => void; setPosition: (value: RunPosition | null) => void; t: typeof en };
type Run = { sides: Side[]; method: string | string[]; num: number | null; fullTrend: HistoryEntry['mfHistory'] | null; isCurrent: () => boolean; onDesign: () => boolean };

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
    ctx.runningRef.current = true;
    ctx.setRunning(true);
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
    if (patch.design) {
        ctx.updateDesignRef.current(
            { frontLayers: patch.design.frontLayers, backLayers: patch.design.backLayers }, { transient: true });
    }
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
    ctx.runningRef.current = false;
    ctx.setRunning(false);
    ctx.setPosition(null);
    if (!run.onDesign()) return;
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
        ctx.updateDesignRef.current({ frontLayers: result.frontLayers, backLayers: result.backLayers as SavedLayer[] }, { transient: true });
        ctx.lastBestRef.current = bestRecord(result, run.sides);
    }
    ctx.setStopReason(badgeOf(result));
}

/**
 * Starts a run of the window's method on the design and operands on screen.
 * Returns a promise that settles once the run's end is shown. What a run
 * stopped by Stop or Best still reports while it unwinds is shown, so a method
 * cut short still offers its best to Best. A run the window has let go of
 * (ctx.activeRunRef no longer holds it, after Reset, Restore, an operand edit,
 * a design switch or closing the window) shows nothing more, and neither does
 * one whose design is no longer on screen.
 */
export function startWindowRun(ctx: Context) {
    if (ctx.runningRef.current) return Promise.resolve();
    const design = ctx.designRef.current;
    const settings = settingsOf(ctx);
    const controller = new AbortController();
    const writer = claimRefinementWriter(design.id, controller);
    if (!writer) return Promise.resolve();
    ctx.activeRunRef.current = controller;
    ctx.abortRef.current = controller;
    const run: Run = {
        sides: optimizedSides(design.surfaceMode),
        method: settings.method,
        num: null,
        fullTrend: null,
        isCurrent: () => ctx.activeRunRef.current === controller && writer.current(),
        onDesign: () => run.isCurrent() && ctx.designRef.current?.id === design.id,
    };
    // One number per Run press, however many methods it runs.
    const onStart = ({ seed }: { seed: number | null }) => {
        if (!run.onDesign()) return;
        beginRun(ctx, design, seed);
        run.num = ctx.bumpRunCount();
    };
    const hooks = {
        signal: controller.signal,
        onStart,
        onProgress: (patch: Progress) => { if (run.onDesign()) showProgress(ctx, patch, run); },
        onRecord: (row: RecordRow) => { if (run.onDesign()) recordRow(ctx, row, run); },
    };
    return runRefinement(design, ctx.operandsRef.current || [], settings, hooks)
        .then(result => { if (run.isCurrent()) endWindowRun(ctx, result, run); })
        .catch(err => {
            console.error('[Refine] the run failed:', err);
            if (run.isCurrent()) endWindowRun(ctx, { completed: false, stopReason: 'stopped' }, run);
        }).finally(writer.release);
}
