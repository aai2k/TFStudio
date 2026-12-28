// After Stop, the design a synthesis window shows, and the readouts beside it,
// are the last the run accepted, the ones the next Run press goes on from
// (baseDesignRef). A worker's in-flight candidate is only ever a transient
// preview and is not kept.

import { optimizedLayerCount, type sideKeyFor } from './synthesisMath.js';
type Layer = { material?: string; thickness?: number };
type Design = { surfaceMode?: NonNullable<Parameters<typeof sideKeyFor>[0]>['surfaceMode']; frontLayers?: Layer[]; backLayers?: Layer[]; [key: string]: unknown };
type Row = { frontSnap?: Layer[]; backSnap?: Layer[]; mf?: number | null; omf?: number | null; layerCount?: number | null };

const deep = <T>(x: T): T => JSON.parse(JSON.stringify(x));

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
export function showAcceptedDesign({ baseDesignRef, updateDesignRef, rowsRef, setMf, setOmf, setLayerCount }: {
    baseDesignRef: { current: Design | null }; updateDesignRef: { current: (patch: Partial<Design>, options: { transient: boolean }) => void };
    rowsRef: { current: Row[] }; setMf: (value: number | null) => void; setOmf: (value: number | null) => void; setLayerCount: (value: number) => void;
}, countLayers: (design: Design) => number = optimizedLayerCount) {
    const base = baseDesignRef.current;
    if (!base) return;
    const patch: Partial<Design> = {};
    if (base.frontLayers) patch.frontLayers = deep(base.frontLayers);
    if (base.backLayers) patch.backLayers = deep(base.backLayers);
    updateDesignRef.current(patch, { transient: true });

    const last = lastRowOf(rowsRef.current, base.frontLayers, base.backLayers);
    setMf(last?.mf ?? null);
    setOmf(last?.omf ?? null);
    setLayerCount(last?.layerCount ?? countLayers(base));
}
