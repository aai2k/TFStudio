import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import type { Cycle, Baseline, RunBlock } from './sessionState.js';
import type en from '../../../../constants/locales/en.js';
type Ref<T> = { current: T };
type SnapshotCtx = { updateDesign: (patch: Partial<SavedDesign>) => void; designRef: Ref<SavedDesign>; baseDesignRef: Ref<SavedDesign | null> };
type Common = { cyclesRef: Ref<Cycle[]>; genCountRef: Ref<number>; geStepsRef: Ref<number>; savedDesignRef: Ref<Baseline | null>; baseDesignRef: Ref<SavedDesign | null>; baseRevRef: Ref<number>; runsRef: Ref<RunBlock[]>; runOpenRef: Ref<boolean>; setCycles: (v: Cycle[]) => void; setMf: (v: number | null) => void; setMfBest: (v: number | null) => void; setOmf: (v: number | null) => void; setOmfBest: (v: number | null) => void; setGeneration: (v: number) => void; setGeSteps: (v: number) => void; setLayerCount: (v: number) => void; setCanReset: (v: boolean) => void; setStatusMsg: (v: string) => void };
type ActionCtx = Common & SnapshotCtx & { t: typeof en };
type RestoreCtx = Common & { lastDesignId: Ref<string | null>; runningRef: Ref<boolean>; activeRunRef: Ref<unknown>; abortRef: Ref<AbortController | null>; getDesignRevision?: (id: string | null) => number; setPhase: (v: string) => void };
type Undone = { runs: RunBlock[]; gens: Cycle[]; baseline: Baseline; runNum: number };
/**
 * Branching logic for the Gradual Evolution window's React state, factored out
 * of useGradualEvolution.js so each concern reads as a standalone function. Each
 * helper takes a ctx bag of refs/setters rather than closing over component
 * state directly.
 */

import { sideKeyFor, minOmfOf } from '../synthesisShared/synthesisHelpers.js';
import { activeBaseline, undoRunBlock } from '../synthesisShared/runBlocks.js';
import { teardownRun } from '../synthesisShared/teardownRun.js';
import { getCached, setCached, clearCached } from './sessionState.js';

const designSideKey = sideKeyFor as (design: SavedDesign | null | undefined) => 'frontLayers' | 'backLayers';

// The history row the window calls its best, or null when no row can be
// applied. A run that ended on its own answers with the design it ended on,
// which its consolidation can leave above the lowest merit the run passed
// through, so that run counts only its answer row; a run that was stopped
// counts every row. Among the rows that count, the lowest merit wins, the
// earliest on a tie.
export function bestRowOf(cycles: Cycle[]) {
    const answered = new Set(cycles.filter(cy => cy.answer).map(cy => cy.runNum));
    let best = null;
    for (const cy of cycles) {
        if (!cy.layers || (answered.has(cy.runNum) && !cy.answer)) continue;
        if (!best || cy.mf! < best.mf!) best = cy;
    }
    return best;
}

// Restore a switched-to design's cached run (cycles/best) or clear the
// timeline for a design with none. Also tears down any in-flight run for the
// design being switched away from.
export function restoreOrClearForDesign(design: SavedDesign, ctx: RestoreCtx) {
    const {
        lastDesignId,
        cyclesRef, genCountRef, geStepsRef, savedDesignRef, baseDesignRef, baseRevRef,
        runsRef, runOpenRef, getDesignRevision,
        setPhase, setStatusMsg, setCycles, setMf, setMfBest, setOmf, setOmfBest,
        setGeneration, setGeSteps, setLayerCount, setCanReset,
    } = ctx;
    const prevId = lastDesignId.current;
    const newId  = design?.id ?? null;
    lastDesignId.current = newId;

    if (prevId && prevId !== newId) {
        teardownRun(ctx);
        setPhase('idle');
        setStatusMsg('');
    }

    const cached = getCached(newId);
    if (cached) {
        const cy      = cached.cycles;
        const bestMF  = bestRowOf(cy)?.mf ?? null;
        const lastCy  = cy[cy.length - 1];
        cyclesRef.current     = cy;
        runsRef.current       = cached.runs || [];
        // A remount is not a Stop: the run that filled this cache is over, so
        // its block is closed and the next Run press opens a new one.
        runOpenRef.current    = false;
        genCountRef.current   = lastCy?.genNum ?? 0;
        geStepsRef.current    = cached.geSteps ?? 0;
        savedDesignRef.current = cached.savedDesign;
        baseDesignRef.current  = cached.baseDesign;
        setCycles(cy.slice());
        setMf(lastCy?.mf ?? null);
        setMfBest(bestMF);
        setOmf(lastCy?.omf ?? null);
        setOmfBest(minOmfOf(cy));
        setGeneration(lastCy?.genNum ?? 0);
        setGeSteps(cached.geSteps ?? 0);
        setLayerCount(lastCy?.layerCount ?? 0);
        setCanReset(!!cached.savedDesign);
    } else {
        cyclesRef.current     = [];
        runsRef.current       = [];
        runOpenRef.current    = false;
        genCountRef.current   = 0;
        geStepsRef.current    = 0;
        savedDesignRef.current = null;
        baseDesignRef.current  = null;
        setCycles([]);
        setMf(null);
        setMfBest(null);
        setOmf(null);
        setOmfBest(null);
        setGeneration(0);
        setGeSteps(0);
        setLayerCount((design?.[designSideKey(design)] || []).length);
        setCanReset(false);
    }
    // The edit-revision baseline. A cached run brings back the revision its
    // base design belongs to, so an edit made while the window was closed reads
    // as an edit on the next Run; a design with no cached run takes its current
    // revision, so the switch itself is not one. A cache without a revision
    // matches nothing.
    baseRevRef.current = cached ? (cached.baseRev ?? -1) : (getDesignRevision?.(newId) ?? 0);
}

// Push the current cycles + run blocks into the per-design cache, with the
// edit revision the cached base design belongs to.
export function cacheRun(ctx: ActionCtx) {
    setCached(ctx.designRef.current?.id, {
        cycles: ctx.cyclesRef.current, geSteps: ctx.geStepsRef.current,
        runs: ctx.runsRef.current,
        savedDesign: ctx.savedDesignRef.current, baseDesign: ctx.baseDesignRef.current,
        baseRev: ctx.baseRevRef?.current,
    });
}

// Push the display state that follows from the current cycle list.
function syncFromCycles(ctx: Common) {
    const survivors = ctx.cyclesRef.current;
    ctx.setCycles(survivors.slice());
    ctx.setMfBest(bestRowOf(survivors)?.mf ?? null);
    ctx.setOmfBest(minOmfOf(survivors));
}

// Undo the newest Run press: restore the design it started from and drop its
// cycles, leaving earlier runs and their rows alone.
function undoCurrentRun(ctx: ActionCtx, undone: Undone) {
    const {
        savedDesignRef, baseDesignRef, updateDesign, designRef,
        cyclesRef, genCountRef, geStepsRef, runsRef, runOpenRef,
        setMf, setOmf, setGeneration, setGeSteps, setLayerCount, setCanReset, setStatusMsg,
    } = ctx;
    runsRef.current   = undone.runs;
    cyclesRef.current = undone.gens;
    updateDesign({
        frontLayers: undone.baseline.frontLayers,
        backLayers:  undone.baseline.backLayers,
    });
    const prev = activeBaseline(runsRef.current);
    savedDesignRef.current = prev;
    baseDesignRef.current  = null;
    runOpenRef.current     = false;
    const last = cyclesRef.current[cyclesRef.current.length - 1] || null;
    genCountRef.current = last?.genNum ?? 0;
    // The next Run opens a new block with its own GE-step budget.
    geStepsRef.current = 0;
    syncFromCycles(ctx);
    setMf(last?.mf ?? null);
    setOmf(last?.omf ?? null);
    setGeneration(last?.genNum ?? 0);
    setGeSteps(0);
    setLayerCount(last?.layerCount
        ?? (undone.baseline.frontLayers.length + undone.baseline.backLayers.length));
    setCanReset(!!prev);
    setStatusMsg(ctx.t.gradualEvolution.runSeparator(undone.runNum) + ' ✕');
    if (runsRef.current.length) cacheRun(ctx); else clearCached(designRef.current?.id);
}

// Clear history: forget every run block and every row, and leave the design
// exactly where it is.
export function clearRunHistory(ctx: ActionCtx) {
    const {
        savedDesignRef, baseDesignRef, designRef,
        cyclesRef, genCountRef, geStepsRef, runsRef, runOpenRef,
        setMf, setOmf, setGeneration, setGeSteps, setLayerCount, setCanReset, setStatusMsg,
    } = ctx;
    clearCached(designRef.current?.id);
    cyclesRef.current      = [];
    runsRef.current        = [];
    runOpenRef.current     = false;
    savedDesignRef.current = null;
    baseDesignRef.current  = null;
    genCountRef.current    = 0;
    geStepsRef.current     = 0;
    syncFromCycles(ctx);
    setMf(null);
    setOmf(null);
    setGeneration(0);
    setGeSteps(0);
    setLayerCount((designRef.current?.[designSideKey(designRef.current)] || []).length);
    setCanReset(false);
    setStatusMsg('');
}

// Reset undoes ONE Run press: it restores the design that press started from and
// drops its cycles, leaving every earlier run intact, so pressing it again steps
// back another run. A `side` restores only that side of the current run's
// baseline and drops that side's cycles (both_independent).
export function performReset(side: string | undefined, ctx: ActionCtx) {
    const { updateDesign, cyclesRef, runsRef, setStatusMsg } = ctx;
    if (side) {
        const baseline = activeBaseline(runsRef.current);
        if (baseline) {
            updateDesign(side === 'front'
                ? { frontLayers: baseline.frontLayers }
                : { backLayers:  baseline.backLayers });
        }
        cyclesRef.current = cyclesRef.current.filter(cy => cy.side !== side);
        syncFromCycles(ctx);
        setStatusMsg(ctx.t.gradualEvolution.status.sideReset(side));
        cacheRun(ctx);
        return;
    }
    const undone = undoRunBlock(runsRef.current, cyclesRef.current);
    if (undone) undoCurrentRun(ctx, undone);
}

// Apply a cycle's snapshot. New cycles carry the full both-side snapshot
// (frontSnap + backSnap); legacy cycles only had the active-side `layers`
// — for those we write to the mode-active side and leave the other alone.
export function applyCycleSnapshot(cy: Cycle, ctx: SnapshotCtx) {
    const { updateDesign, designRef, baseDesignRef } = ctx;
    const patch: { frontLayers?: SavedLayer[]; backLayers?: SavedLayer[] } = {};
    if (cy.frontSnap || cy.backSnap) {
        if (cy.frontSnap) patch.frontLayers = JSON.parse(JSON.stringify(cy.frontSnap));
        if (cy.backSnap)  patch.backLayers  = JSON.parse(JSON.stringify(cy.backSnap));
    } else {
        const LK = cy.side === 'back' ? 'backLayers' : designSideKey(designRef.current);
        patch[LK] = JSON.parse(JSON.stringify(cy.layers || []));
    }
    updateDesign(patch);
    baseDesignRef.current = { ...(baseDesignRef.current || designRef.current), ...patch };
}
