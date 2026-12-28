// After Stop, the design a synthesis window shows, and the readouts beside it,
// are the last the run accepted, the ones the next Run press goes on from
// (baseDesignRef). A worker's in-flight candidate is only ever a transient
// preview and is not kept.

import { optimizedLayerCount, type sideKeyFor } from './synthesisMath.js';
import { historySnapshot } from '../../../../state/candidateLayers.js';
import type { useDesign } from '../../../../state/DesignContext.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
type Layer = { material?: string; thickness?: number };
type Design = { surfaceMode?: NonNullable<Parameters<typeof sideKeyFor>[0]>['surfaceMode']; frontLayers?: Layer[]; backLayers?: Layer[]; [key: string]: unknown };
type Row = { frontSnap?: Layer[]; backSnap?: Layer[]; mf?: number | null; omf?: number | null; layerCount?: number | null };

export type PreviewContext = {
    designRef: { current: SavedDesign };
    baseDesignRef: { current: SavedDesign | null };
    updateDesignRef: { current: ReturnType<typeof useDesign>['updateDesign'] };
    abortRef: { current: AbortController | null };
};

type LiveContext = PreviewContext & {
    setMf: (value: number) => void;
    setOmf: (value: number) => void;
    setLayerCount: (value: number) => void;
};
type Stacks = { frontLayers?: SavedLayer[] | null; backLayers?: SavedLayer[] | null };

type Live = Stacks & { layers?: SavedLayer[]; mf?: number | null; omf?: number | null };
const LIVE_EVERY_MS = 90;

export function showLive(ctx: LiveContext, live: Live, clock: { last: number }) {
    const now = Date.now();
    if (now - clock.last < LIVE_EVERY_MS) return;
    clock.last = now;
    if (live.mf != null) ctx.setMf(live.mf);
    if (live.omf != null) ctx.setOmf(live.omf);
    if (!live.frontLayers && !live.backLayers) return;
    showCandidate(ctx, live);
    if (live.layers) ctx.setLayerCount(live.layers.length);
}

function layerPatch({ frontLayers, backLayers }: Stacks) {
    const patch: Partial<SavedDesign> = {};
    if (frontLayers) patch.frontLayers = JSON.parse(JSON.stringify(frontLayers));
    if (backLayers) patch.backLayers = JSON.parse(JSON.stringify(backLayers));
    return patch;
}

// An accepted stack becomes the starting point for the next Run.
export function acceptDesign(ctx: PreviewContext, layers: Stacks) {
    const patch = layerPatch(layers);
    ctx.updateDesignRef.current(patch, { transient: true });
    ctx.baseDesignRef.current = { ...(ctx.baseDesignRef.current || ctx.designRef.current), ...patch };
}

// Keep the updater bound to the preview's design. Each new candidate replaces
// the previous rollback, and a later accepted stack or edit supersedes it.
export function showCandidate(ctx: PreviewContext, layers: Stacks) {
    const signal = ctx.abortRef.current?.signal;
    if (!ctx.baseDesignRef.current || !signal || signal.aborted) return;
    const update = ctx.updateDesignRef.current;
    const preview = update(layerPatch(layers), { transient: true, candidate: true });
    if (!preview) return;
    // Another window may have accepted layers since this run started.
    const { frontLayers, backLayers } = historySnapshot(preview);
    signal.onabort = () => update({ frontLayers, backLayers },
        { transient: true, compareDirty: true, ifCurrentLayers: preview });
}

const sameLayers = (a: Layer[] = [], b: Layer[] = []) =>
    a.length === b.length && a.every((layer, i) => layer.material === b[i]!.material && layer.thickness === b[i]!.thickness);

// The last history row whose design is `frontLayers` with `backLayers`, or null.
export function lastRowOf(rows: Row[], frontLayers: Layer[] | undefined, backLayers: Layer[] | undefined) {
    return [...rows].reverse()
        .find(row => sameLayers(row.frontSnap, frontLayers) && sameLayers(row.backSnap, backLayers)) || null;
}

/**
 * `rowsRef` holds the window's history rows, which outlive a run: Restore, or
 * an edit, can leave the run starting from a design none of them describes.
 * The readout is that of the last row whose design is the one shown (its MF,
 * OMF and layer count); with none, MF and OMF are empty and the layer count is
 * that of the design.
 */
export function showAcceptedDesign({ baseDesignRef, rowsRef, setMf, setOmf, setLayerCount }: {
    baseDesignRef: { current: Design | null };
    rowsRef: { current: Row[] }; setMf: (value: number | null) => void; setOmf: (value: number | null) => void; setLayerCount: (value: number) => void;
}, countLayers: (design: Design) => number = optimizedLayerCount) {
    const base = baseDesignRef.current;
    if (!base) return;
    const last = lastRowOf(rowsRef.current, base.frontLayers, base.backLayers);
    setMf(last?.mf ?? null);
    setOmf(last?.omf ?? null);
    setLayerCount(last?.layerCount ?? countLayers(base));
}
