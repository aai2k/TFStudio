/**
 * The Needle Manual's computation that stays in the window: the rows the profile scan scores on,
 * where a candidate sits in the stack, the insertion, and the range of thicknesses a picked needle
 * is offered. The profile scan and the starting thickness are the backend's (model.js).
 */

import { insertNeedle, insertNeedleIntra, resolveScanSide, isConstraint } from '../../../../utils/physics/optimizer.js';
import { synthesisRows } from '../synthesisShared/synthesisMath.js';
import { editorLayerNumber } from '../../../../utils/misc/layerNumbers.ts';
type Operand = Parameters<typeof synthesisRows>[1][number];
type Design = Omit<NonNullable<Parameters<typeof synthesisRows>[0]>, 'frontLayers' | 'backLayers' | 'surfaceMode'> & { surfaceMode?: Parameters<typeof resolveScanSide>[0]; meritOperands?: Operand[]; frontLayers?: { id?: string | null; material: string; thickness: number }[]; backLayers?: { id?: string | null; material: string; thickness: number }[] };
export type Candidate = { pos: number; materialId: string; grad: number | null; dMF?: number | null; side?: 'front' | 'back' } & ({ intra: true; layerK: number; frac: number } | { intra?: false; layerK?: undefined; frac?: undefined });
type Side = NonNullable<Parameters<typeof resolveScanSide>[1]>;
export type ProfileAnswer = { candidates: Candidate[]; [key: string]: unknown };

/** The thickest needle the window inserts at a gap, nm. */
export const NEEDLE_MAX_NM = 200;

// Which layer array a side maps to.
export const sideKey = (side: Side) => (side === 'back' ? 'backLayers' : 'frontLayers');

// The rows a synthesis run fits (synthesisMath.js synthesisRows), as the design holds them.
export function enabledRows(design: Design) {
    return synthesisRows(design, design?.meritOperands || []);
}

// The rows the predicted merit scores on, and the refine after an insertion starts from. The
// backend samples band rows for the design's fringes where it scores them.
export function runOperands(design: Design, _resolveMat?: unknown) {
    return enabledRows(design);
}

// The rows the profile scan and the starting thickness score on: `operands`
// less the MNT and MXT rows, since a needle starts below any thickness bound.
export const scanOperands = (operands: Operand[]) => operands.filter(op => !isConstraint(op.type));

// Cumulative depth boundaries for a layer array: returns z[0..N] with z[0]=0,
// z[k+1]=z[k]+d_k. z is the physical depth (nm) into the stack in storage order.
export function depthBoundaries(layers: { thickness?: number }[]) {
    const z = [0];
    for (const l of layers) z.push(z[z.length - 1]! + (l.thickness || 0));
    return z;
}

// Map a scan candidate to its physical depth z (nm) within the side stack.
export function candidateDepth(cand: Candidate, zb: number[]) {
    if (cand.intra) {
        const z0 = zb[cand.layerK] ?? 0;
        const z1 = zb[cand.layerK + 1] ?? z0;
        return z0 + cand.frac * (z1 - z0);
    }
    return zb[cand.pos] ?? 0;   // gap index → boundary depth
}

/**
 * The P-function profile the backend answered with, with the side the window's side setting
 * `side` resolves to, its layers and their depth boundaries; null when the scan found no
 * candidate, which the window reports as the design already optimal there.
 */
export function profileOf(answer: ProfileAnswer | null | undefined, design: Design, side: Side) {
    if (!answer?.candidates?.length) return null;
    const onSide = resolveScanSide(design?.surfaceMode || 'front_only', side);
    const layers = design[sideKey(onSide)] || [];
    return { ...answer, side: onSide, zb: depthBoundaries(layers), layers };
}

// Apply a selected candidate's insertion (gap or intra-layer) to a design.
// Shared by the live OMF preview and the Apply commit so both use identical
// geometry. `side` is the window's side setting, which the design's surface
// mode overrides as it does for the scan, so the needle goes on the side the
// candidate was found on.
export function insertForSelection(selected: Candidate, design: Design, dNew: number, side: Side) {
    const onSide = resolveScanSide(design?.surfaceMode || 'front_only', side);
    return selected.intra
        ? insertNeedleIntra(design as Parameters<typeof insertNeedleIntra>[0], selected, dNew, onSide)
        : insertNeedle(design as Parameters<typeof insertNeedle>[0], selected.pos, selected.materialId, dNew, onSide);
}

/**
 * The number the Design Editor gives scanned layer k: front layers are stored
 * air side first and back layers substrate first, and on both sides layer 1 is
 * the one on the substrate.
 */
export function scanLayerNumber(scan: { side: Side; layers: unknown[] }, k: number) {
    return editorLayerNumber(scan.side, scan.layers.length, k);
}

// The needle thicknesses the window offers for a selection, [lowest, highest]
// in nm: from dMin up to 200 nm at a gap, and inside a layer up to the host's
// thickness less dMin, at least 2·dMin and dMin + 1.
export function resolveDRange(selected: Candidate | null, hostInfo: { hostThickness: number } | null, dMin: number): [number, number] {
    if (!selected) return [dMin, NEEDLE_MAX_NM];
    if (selected.intra && hostInfo) {
        const hi = Math.max(dMin * 2, hostInfo.hostThickness - dMin);
        return [dMin, Math.max(hi, dMin + 1)];
    }
    return [dMin, NEEDLE_MAX_NM];
}

/**
 * The thickness, nm, a picked needle starts at: `found`, what the backend's search gives (the
 * thickness where the optical merit on the scan's rows is lowest, or `dMin` when none beats
 * it), kept inside the thicknesses resolveDRange offers.
 */
export function startingThickness({ found, design, candidate, dMin, side }: { found: number; design: Design; candidate: Candidate; dMin: number; side: Side }) {
    const d0 = found >= dMin ? found : dMin;
    const layers = design[sideKey(resolveScanSide(design.surfaceMode || 'front_only', side))] || [];
    const [lo, hi] = resolveDRange(candidate, { hostThickness: layers[candidate.layerK!]?.thickness || 0 }, dMin);
    return Math.min(Math.max(d0, lo), hi);
}
