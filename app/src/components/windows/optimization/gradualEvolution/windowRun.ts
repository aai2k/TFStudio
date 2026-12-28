import type { Progress, HistoryRow, RowInfo, Result } from '../../../../utils/gradualEvolution/runGradualEvolution.js';
import type { Cycle } from './sessionState.js';
import type en from '../../../../constants/locales/en.js';
type Ref<T> = { current: T };
type Ctx = RunContext & PreviewContext & Parameters<typeof cacheRun>[0] & { selectedCatsRef: Ref<Set<string>>; excludedMatsRef: Ref<Set<string>>; maxLayersRef: Ref<number>; maxGeCyclesRef: Ref<number>; targetMFRef: Ref<number>; dlsIterRef: Ref<number>; dMinRef: Ref<number>; deepSearchRef: Ref<boolean>; setPhase: (phase: string) => void; getPoolMaterials: (cats: Set<string>, excluded: Set<string>) => { id: string }[] };
type Locale = typeof en['gradualEvolution'];
type Activity = NonNullable<Progress['activity']>;
type Settings = ReturnType<typeof settingsOf>;
// Starts a Gradual Evolution run for the Gradual Evolution window and shows
// it. The window's fields become the run's settings; what the run reports
// lands on the readout, the live design, the history and the status line. Run
// blocks (synthesisShared/runBlocks.js) are the window's: a Run press opens one
// unless a Stop left one open, and Reset undoes one.
//
// A plain function of the `ctx` bag useGradualEvolution.js builds: its refs,
// state setters and the locale table `t`.

import { runGradualEvolution } from '../../../../utils/gradualEvolution/runGradualEvolution.js';
import {
    getSynthesisInnerEngine, getSynthesisCandMode, getNeedleSensMode, getSynthesisSmartSeed,
    getSynthesisSeedMode, getSynthesisConsolidate, getSynthesisConsolidateTol, getThreadCount,
} from '../../../../utils/synthesis/synthesisConfig.js';
import { minOmfOf, optimizedLayerCount } from '../synthesisShared/synthesisMath.js';
import { acceptDesign, scoredRow, lastRowOf, showLive, type PreviewContext } from '../synthesisShared/showAcceptedDesign.js';
import { activeRunNum } from '../synthesisShared/runBlocks.js';
import { startRun, type RunContext, type WindowRun } from '../synthesisShared/startRun.js';
import { bestRowOf, cacheRun } from './geStateHelpers.js';

const ACTIVITY_TEXT: Record<string, (tg: Locale, a: Activity) => string> = {
    smartSeeding:       (tg, a) => tg.smartSeeding(a.count!),
    seedKeptBulk:       (tg) => tg.status.seedKeptBulk,
    seedRefining:       (tg) => tg.status.seedRefining,
    scanning:           (tg, a) => (a.side ? tg.status.scanningSide(a.side) : tg.status.scanning),
    refiningCandidates: (tg, a) => tg.status.refiningCandidates(a.count!, a.side!),
    geScanning:         (tg) => tg.status.geScanning,
    freeing:            (tg) => tg.status.freeing,
    perturbing:         (tg) => tg.status.perturbing,
    consolidating:      (tg) => tg.status.consolidating,
};

// The status line a run that ended without an answer leaves.
const FAILURE_TEXT: Record<string, (tg: Locale, result: Result) => string | null | undefined> = {
    noOperands:      (tg) => tg.noOperands,
    noMaterials:     (tg) => tg.noMaterials,
    presampleFailed: (tg) => tg.status.presampleFailed,
    workerFailed:    (tg) => tg.status.workerFailed,
    workerError:     (_tg, result) => result.message,
};

// The status line a run that ended on its own leaves.
const END_TEXT: Record<string, (tg: Locale, result: Result, settings: Settings) => string> = {
    target:      (tg, result) => tg.status.targetMet(result.stopMF!),
    maxGeCycles: (tg, _result, settings) => tg.status.maxGeCycles(settings.maxGeCycles),
    stuck:       (tg) => tg.status.stuck,
};

// The history a press carries on: the run block a Stop left open, numbered on
// from it, with its GE-step count. A press that opens a new block starts at
// generation 1 with a budget of its own. ΔMF is measured from the best of
// every run, and time runs on from the last.
function historyOf(ctx: Ctx) {
    const cycles = ctx.cyclesRef.current;
    const newBlock = !ctx.runOpenRef.current;
    return {
        genNum: newBlock ? 0 : ctx.genCountRef.current,
        geSteps: newBlock ? 0 : ctx.geStepsRef.current,
        bestMF: bestRowOf(cycles)?.mf ?? Infinity,
        elapsedMs: cycles.length ? (cycles[cycles.length - 1]!.tMs || 0) : 0,
        hasRows: cycles.length > 0,
    };
}

function settingsOf(ctx: Ctx) {
    return {
        pool: ctx.getPoolMaterials(ctx.selectedCatsRef.current, ctx.excludedMatsRef.current),
        maxLayers: ctx.maxLayersRef.current,
        maxGeCycles: ctx.maxGeCyclesRef.current,
        targetMF: ctx.targetMFRef.current,
        refineIter: ctx.dlsIterRef.current,
        dMin: ctx.dMinRef.current,
        deepSearch: ctx.deepSearchRef.current,
        innerEngine: getSynthesisInnerEngine('ge'),
        candidateSearch: getSynthesisCandMode(),
        sensitivity: getNeedleSensMode(),
        smartSeed: getSynthesisSmartSeed('ge'),
        seedMode: getSynthesisSeedMode(),
        consolidate: getSynthesisConsolidate(),
        consolidateTol: getSynthesisConsolidateTol(),
        threads: getThreadCount(),
        history: historyOf(ctx),
    };
}

// The readout values a report may carry, and the setter that shows each.
const READOUT = [
    ['mf', 'setMf'], ['mfBest', 'setMfBest'], ['omf', 'setOmf'], ['omfBest', 'setOmfBest'], ['layerCount', 'setLayerCount'],
] as const;

function showProgress(ctx: Ctx, patch: Progress, clock: { last: number }) {
    const tg = ctx.t.gradualEvolution;
    if ('phase' in patch) ctx.setPhase(patch.phase!);
    if ('activity' in patch) ctx.setStatusMsg(patch.activity ? ACTIVITY_TEXT[patch.activity.id]!(tg, patch.activity) : '');
    if (patch.design) acceptDesign(ctx, patch.design);
    for (const [key, setter] of READOUT) if (key in patch) ctx[setter](patch[key]!);
    if ('geSteps' in patch) { ctx.geStepsRef.current = patch.geSteps!; ctx.setGeSteps(patch.geSteps!); }
    if (patch.live) showLive(ctx, patch.live, clock);
}

// A history row the run reports, new or its last one refined further, with the
// readout that goes with it.
function recordRow(ctx: Ctx, row: HistoryRow, info: RowInfo) {
    const gen = scoredRow(ctx, row);
    const cycles = ctx.cyclesRef.current;
    if (info.replacesLast) {
        ctx.cyclesRef.current = [...cycles.slice(0, -1), gen];
    } else {
        ctx.cyclesRef.current = [...cycles, gen];
        ctx.genCountRef.current = row.genNum;
        ctx.setGeneration(row.genNum);
    }
    ctx.setCycles(ctx.cyclesRef.current.slice());
    ctx.setLayerCount(info.layerCount);
    ctx.setMfBest(info.mfBest);
    if (info.omf != null) ctx.setOmf(info.omf);
    ctx.setOmfBest(minOmfOf(ctx.cyclesRef.current));
    cacheRun(ctx);
}

// Mark the row of the design a run that ended on its own answers with, among
// that run's rows, so bestRowOf counts it in place of the run's other rows.
function markAnswer(ctx: Ctx, result: Result) {
    const runNum = activeRunNum(ctx.runsRef.current);
    const rows = ctx.cyclesRef.current;
    const row = lastRowOf(rows.filter(r => r.runNum === runNum), result.frontLayers!, result.backLayers!);
    if (!row) return;
    ctx.cyclesRef.current = rows.map(r => (r === row ? { ...(row as Cycle), answer: true } : r));
    ctx.setCycles(ctx.cyclesRef.current.slice());
}

// The run is over. One that ended on its own shows its best design and closes
// its run block, so the next Run press opens a new one; a Stop leaves the block
// open (stopOpt). A run that failed after it started stops the window with the
// reason.
function endRun(ctx: Ctx, result: Result, run: WindowRun, settings: Settings) {
    if (result.stopReason === 'stopped') return;
    const tg = ctx.t.gradualEvolution;
    if (!result.completed) {
        const text = FAILURE_TEXT[result.stopReason]!(tg, result);
        return run.fail(text!);
    }
    acceptDesign(ctx, result);
    markAnswer(ctx, result);
    ctx.setMf(result.mf);
    ctx.setOmf(lastRowOf(ctx.cyclesRef.current, result.frontLayers!, result.backLayers!)?.omf ?? null);
    ctx.setMfBest(bestRowOf(ctx.cyclesRef.current)?.mf ?? result.mf);
    ctx.setLayerCount(optimizedLayerCount(ctx.designRef.current, result));
    cacheRun(ctx);
    ctx.runOpenRef.current = false;
    ctx.setStatusMsg(END_TEXT[result.stopReason]!(tg, result, settings));
    ctx.setCanReset(true);
}

export function startWindowRun(ctx: Ctx) {
    return startRun(ctx, {
        name: 'GE',
        setBusy: busy => ctx.setPhase(busy ? 'starting' : 'idle'),
        onNewBlock: () => { ctx.geStepsRef.current = 0; ctx.setGeSteps(0); },
    }, run => {
        const settings = settingsOf(ctx);
        run.captureMaterials(settings.pool);
        return runGradualEvolution(run.design, run.operands, settings, {
            signal: run.signal,
            onStart: run.onStart,
            onProgress: run.whenCurrent(patch => showProgress(ctx, patch, run.clock)),
            onRow: run.whenCurrent((row, info) => recordRow(ctx, row, info)),
        }).then(run.whenCurrent(result => endRun(ctx, result, run, settings)));
    });
}
