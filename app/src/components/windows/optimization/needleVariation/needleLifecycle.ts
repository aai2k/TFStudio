import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Common, Block } from './needleActions.js';
type Ref<T> = { current: T };
type Ctx = Common & { lastDesignId: Ref<string | null>; baseRevRef: Ref<number>; runningRef: Ref<boolean>; activeRunRef: Ref<unknown>; abortRef: Ref<AbortController | null>; setPhase: (v: string) => void };
type Cached = NonNullable<ReturnType<typeof getCachedOptState>>;
/**
 * Needle Variation design-switch lifecycle: stop any running optimization for
 * the previous design, then restore or clear the per-session cache for the
 * newly active one.
 */

import { sideKeyFor, minOmfOf, computePareto } from '../synthesisShared/synthesisHelpers.js';
import { getCachedOptState } from './sessionState.js';
import { teardownRun } from '../synthesisShared/teardownRun.js';

// Stop a running optimization only on an actual design switch (prevId set and
// different from newId) — not on initial mount, where prevId is still null.
function stopIfDesignChanged(ctx: Ctx, prevId: string | null, newId: string | null) {
    if (!prevId || prevId === newId) return;
    teardownRun(ctx);
    ctx.setPhase('idle');
    ctx.setStatusMsg('');
}

// Restore generations/topDesigns/metrics from the per-session cache for the
// newly active design.
function applyCachedState(ctx: Ctx, cached: Cached) {
    const gens     = cached.generations;
    const lastGen  = gens[gens.length - 1];
    const bestMF   = gens.length ? Math.min(...gens.map(g => g.mf)) : null;
    const bestOMFv = minOmfOf(gens);
    ctx.gensRef.current        = gens;
    ctx.runsRef.current        = (cached.runs || []) as Block[];
    ctx.genCountRef.current    = lastGen?.genNum ?? 0;
    ctx.savedDesignRef.current = cached.savedDesign;
    ctx.baseDesignRef.current  = cached.baseDesign;
    // A remount is not a Stop: the run that filled this cache is over, so its
    // block is closed and the next Run press opens a new one.
    ctx.runOpenRef.current     = false;
    ctx.setGenerations(gens.slice());
    ctx.setTopDesigns(computePareto(gens));
    ctx.setMf(lastGen?.mf ?? null);
    ctx.setMfBest(bestMF);
    ctx.setOmf(lastGen?.omf ?? null);
    ctx.setOmfBest(bestOMFv);
    ctx.setGeneration(lastGen?.genNum ?? 0);
    ctx.setLayerCount(lastGen?.layerCount ?? 0);
    ctx.setCanReset(!!cached.savedDesign);
}

// Clear all optimization display/refs state for a design with no cached run.
function clearOptState(ctx: Ctx, design: SavedDesign | null) {
    ctx.gensRef.current        = [];
    ctx.runsRef.current        = [];
    ctx.runOpenRef.current     = false;
    ctx.genCountRef.current    = 0;
    ctx.savedDesignRef.current = null;
    ctx.baseDesignRef.current  = null;
    ctx.setGenerations([]);
    ctx.setTopDesigns([]);
    ctx.setMf(null);
    ctx.setMfBest(null);
    ctx.setOmf(null);
    ctx.setOmfBest(null);
    ctx.setGeneration(0);
    ctx.setLayerCount((design?.[sideKeyFor(design as Parameters<typeof sideKeyFor>[0])] || []).length);
    ctx.setCanReset(false);
}

// Restore/clear cached optimization state when the active design changes, and
// stop any running optimization from the previous design. Runs on every
// design?.id change (including initial mount, where the stop-block is a no-op).
export function syncOnDesignSwitch(ctx: Ctx, design: SavedDesign | null, getDesignRevision?: (id: string | null) => number) {
    const prevId = ctx.lastDesignId.current;
    const newId  = design?.id ?? null;
    ctx.lastDesignId.current = newId;

    stopIfDesignChanged(ctx, prevId, newId);

    const cached = getCachedOptState(newId);
    if (cached) applyCachedState(ctx, cached);
    else clearOptState(ctx, design);

    // The edit-revision baseline. A cached run brings back the revision its
    // base design belongs to, so an edit made while the window was closed reads
    // as an edit on the next Run; a design with no cached run takes its current
    // revision, so the switch itself is not one. A cache without a revision
    // matches nothing.
    ctx.baseRevRef.current = cached ? (cached.baseRev ?? -1) : (getDesignRevision?.(newId) ?? 0);
}
