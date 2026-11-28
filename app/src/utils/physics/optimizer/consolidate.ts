/**
 * Merit-aware layer removal / consolidation.
 *
 * Macleod, Thin-Film Optical Filters 5th ed., "Automatic Design": the needle
 * method "introduces … thin layers as a necessary part of the process, and they
 * may remain at termination … [and] must then be processed to remove them."
 *
 * Plain `cleanupLayers` only drops layers BELOW dMin. When a min-thickness merit
 * term (MNT) is active the refiner PARKS redundant layers at ≈dMin instead of
 * collapsing them to zero, so `cleanupLayers` never fires and needle/GE leave a
 * bloated stack (e.g. a 23-layer result for a true 3-layer optimum). This pass
 * removes those parked-but-redundant layers by trying each deletion and keeping
 * it only when a RE-REFINE of the remainder does not worsen the merit.
 *
 * The function is engine-agnostic: the caller injects `refineFn`, so it works
 * with any makeEngine refiner (DLS/CG/…) on the main thread or inside a worker
 * without this module importing the engine layer (keeps the physics DAG acyclic).
 */

import { cleanupLayers } from './layerOps.js';
import type { SavedDesign, SavedLayer } from '../../io/newDesign.js';
type SideKey = 'frontLayers' | 'backLayers';
type Refined = { mf: number; design: SavedDesign; omf?: number | null };
type Refine = (design: SavedDesign, maxIter: number) => Refined;
type Config = { key: SideKey; dMin: number; maxIter: number; refineFn: Refine; alive?: () => boolean };

const sideKey = (side: string): SideKey => (side === 'back' ? 'backLayers' : 'frontLayers');
const deep = <T>(x: T): T => JSON.parse(JSON.stringify(x));

// Indices of the non-locked (removable) layers.
function _removableIndices(layers: SavedLayer[]) {
    const idxs = [];
    for (let i = 0; i < layers.length; i++) if (!layers[i]!.locked) idxs.push(i);
    return idxs;
}

// Trial-delete each removable layer (merging same-material neighbours via
// cleanupLayers), RE-REFINE the remainder, and return the single deletion whose
// re-refined merit is lowest — { mf, design, omf, i }, or null. `cfg` bundles
// the per-round-invariant context { key, dMin, maxIter, refineFn, alive }.
function _bestTrialDeletion(design: SavedDesign, layers: SavedLayer[], idxs: number[], cfg: Config) {
    const { key, dMin, maxIter, refineFn, alive } = cfg;
    let best = null;
    for (const i of idxs) {
        if (alive && !alive()) break;
        const trimmed = layers.filter((_, j) => j !== i);
        const cleaned = cleanupLayers(trimmed as Parameters<typeof cleanupLayers>[0], dMin);
        const cand = { ...design, [key]: cleaned };
        const r = refineFn(cand, maxIter);
        if (!best || r.mf < best.mf) best = { mf: r.mf, design: r.design, omf: r.omf, i };
    }
    return best;
}

// The stack left after taking layer `i` out of `layers`: its material
// sequence, same-material neighbours merged. Two removals that leave the same
// sequence lead the refine to the same stack.
export function structureWithout(layers: SavedLayer[], i: number, dMin: number) {
    return cleanupLayers(layers.filter((_, j) => j !== i) as Parameters<typeof cleanupLayers>[0], dMin).map(l => l.material).join('|');
}

/**
 * Take out the one layer whose removal costs the merit least: trial-delete
 * each removable layer on `side` (merging same-material neighbours via
 * cleanupLayers), re-refine each remainder, and return the best as
 * { design, mf, omf, i, structure, baseMf }, `i` naming the layer taken out
 * and `structure` the material sequence left (structureWithout), or null when
 * no layer may be taken out. A removal that leaves a structure listed in
 * `skip` is not tried, and of several removals leaving the same structure only
 * the first is. The design is refined first, so `baseMf` is the merit the
 * removal is measured against. Gradual Evolution uses it to free a layer when
 * the stack is at its layer limit.
 */
export function removeWeakestLayer({ design, side = 'front', dMin = 1e-3, maxIter = 40, refineFn, skip = [], alive }: { design: SavedDesign; side?: string; dMin?: number; maxIter?: number; refineFn: Refine; skip?: string[]; alive?: () => boolean }) {
    if (typeof refineFn !== 'function') throw new Error('removeWeakestLayer: refineFn required');
    const key = sideKey(side);
    const cur = refineFn(deep(design), maxIter);
    const layers = cur.design[key] || [];
    if (layers.length <= 1) return null;
    const seen = new Set(skip);
    const idxs = _removableIndices(layers).filter(i => {
        const structure = structureWithout(layers, i, dMin);
        if (seen.has(structure)) return false;
        seen.add(structure);
        return true;
    });
    if (idxs.length === 0) return null;
    const best = _bestTrialDeletion(cur.design, layers, idxs, { key, dMin, maxIter, refineFn, alive });
    return best && { ...best, structure: structureWithout(layers, best.i, dMin), baseMf: cur.mf };
}

/**
 * Greedily remove redundant layers from one side of a design.
 *
 * Each round: trial-delete every non-locked layer on `side` (merging
 * same-material neighbours via cleanupLayers), RE-REFINE each remainder, and
 * keep the single deletion whose re-refined merit is lowest — accepting it only
 * if that merit does not exceed the running best by more than `tol` (relative).
 * The acceptance bar tracks the BEST merit seen (not the immediately-previous
 * one), so a chain of individually-neutral removals cannot drift the merit
 * upward without bound. Stops when no deletion is acceptable or `minLayers` is
 * reached.
 *
 * @param {Object}   opts
 * @param {Object}   opts.design     full design { frontLayers, backLayers, … }
 * @param {string}   [opts.side]     'front' | 'back'
 * @param {number}   [opts.dMin]     prune/merge floor passed to cleanupLayers
 * @param {number}   [opts.tol]      relative merit slack to still drop a layer
 *                                   (0 = strict non-worsening; 0.02 = allow +2%)
 * @param {number}   [opts.minLayers]stop once the side reaches this many layers
 * @param {number}   [opts.maxIter]  re-refine iteration cap per trial
 * @param {Function} opts.refineFn   (design, maxIter) → { mf, design, omf? };
 *                                   MUST return a design with thicknesses applied
 * @param {Function} [opts.onProgress] called with the current accepted state
 * @param {Function} [opts.alive]    () → bool; abort early when it returns false
 * @returns {{ design, mf, omf, removed, baseMf, baseLayers, trail }}
 */
export function removeRedundantLayers({
    design,
    side = 'front',
    dMin = 1e-3,
    tol = 0.02,
    minLayers = 1,
    maxIter = 40,
    refineFn,
    onProgress,
    alive,
}: { design: SavedDesign; side?: string; dMin?: number; tol?: number; minLayers?: number; maxIter?: number; refineFn: Refine; onProgress?: (state: Refined) => void; alive?: () => boolean }) {
    if (typeof refineFn !== 'function') throw new Error('removeRedundantLayers: refineFn required');
    const key = sideKey(side);

    // Refined baseline so trial comparisons are apples-to-apples (the incoming
    // design may already be refined, but one cheap pass guarantees it and gives
    // us omf consistently).
    let cur = refineFn(deep(design), maxIter);
    const baseMf = cur.mf;
    const baseLayers = (cur.design[key] || []).length;
    let baseline = cur.mf;                 // acceptance bar tracks the best MF seen
    let removed = 0;
    const trail: { layers: number; mf: number; removedIdx: number | null }[] = [{ layers: baseLayers, mf: cur.mf, removedIdx: null }];
    const trialCfg = { key, dMin, maxIter, refineFn, alive };

    while ((cur.design[key] || []).length > minLayers) {
        if (alive && !alive()) break;
        const layers = cur.design[key] || [];
        const idxs = _removableIndices(layers);
        if (idxs.length === 0) break;

        const best = _bestTrialDeletion(cur.design, layers, idxs, trialCfg);
        if (!best) break;

        const threshold = baseline * (1 + tol);
        if (best.mf > threshold) break;    // best possible removal still hurts → done

        cur = { mf: best.mf, design: best.design, omf: best.omf };
        baseline = Math.min(baseline, best.mf);
        removed++;
        trail.push({ layers: (cur.design[key] || []).length, mf: cur.mf, removedIdx: best.i });
        onProgress?.(cur);
    }

    return {
        design: cur.design,
        mf: cur.mf,
        omf: cur.omf,
        removed,
        baseMf,
        baseLayers,
        trail,
    };
}
