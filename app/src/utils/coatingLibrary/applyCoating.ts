import type { SavedDesign, SavedMaterial } from '../io/newDesign.js';
import type { CoatingEntry } from './types.js';

/**
 * Putting a library coating onto one side of a design.
 *
 * The result is a patch for `updateDesign`, so the caller decides whether it
 * is an undoable edit (call `checkpoint` first) and the design context keeps
 * its own invariants (layer ids, the mirrored back stack in symmetric mode).
 */
import { mirrorLayers } from '../physics/optimizer.js';
import { designMaterialIds, resolveDesignMaterial, savedMaterialRecord } from '../materials/designMaterials.js';
import { catalogServes, dispersionFingerprint } from '../materials/catalogStamps.js';

function freshLayers(entry: CoatingEntry) {
    const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    return entry.layers.map((layer, i) => ({
        id: `lib-${stamp}-${i}`, material: layer.material, thickness: layer.thickness, locked: false,
    }));
}

// A side that gains layers becomes visible and optimizable. A deliberate
// both_independent or symmetric choice is never demoted.
function promoteSurfaceMode(patch: Partial<SavedDesign>, design: SavedDesign) {
    const current = design.surfaceMode || 'front_only';
    const hasFront = (patch.frontLayers ?? design.frontLayers ?? []).length > 0;
    const hasBack = (patch.backLayers ?? design.backLayers ?? []).length > 0;
    if (current === 'front_only' && hasBack) patch.surfaceMode = hasFront ? 'both_independent' : 'back_only';
    else if (current === 'back_only' && hasFront) patch.surfaceMode = hasBack ? 'both_independent' : 'front_only';
}

/**
 * Definitions the entry brings along, merged with what the design already has.
 *
 * An id a catalog here serves for the entry's definition and for the design
 * (see catalogServes) computes with that catalog, in the library and in the
 * design alike, so it is not merged and never clashes. For any other id the material the design
 * already computes with wins, its own copy or the catalog's, and the entry's
 * definition is reported as a clash when its dispersion differs. An id the
 * design does not use yet takes the entry's definition, so the coating
 * computes as it was saved.
 *
 * @returns {{ materials: object|null, clashes: string[] }}
 */
export function mergeEntryMaterials(design: SavedDesign, entry: CoatingEntry) {
    const incoming = entry.materials || {};
    const ids = Object.keys(incoming);
    if (ids.length === 0) return { materials: null, clashes: [] };

    const merged = { ...(design.materials || {}) };
    const used = new Set(designMaterialIds(design));
    const clashes = [];
    for (const id of ids) {
        const record = incoming[id] as SavedMaterial;
        if (catalogServes(record, id) && !resolveDesignMaterial(design, id).conflict) continue;
        const own = merged[id] || used.has(id) ? savedMaterialRecord(design, id) : null;
        if (!own) merged[id] = record;
        else if (dispersionFingerprint(own) !== dispersionFingerprint(record)) clashes.push(id);
    }
    return { materials: merged, clashes };
}

/**
 * Design patch that puts `entry` on `side`.
 *
 * `replace` swaps the side's stack for the coating; `append` deposits the
 * coating on top of what is there, so the new layers are the outermost ones.
 * In symmetric mode both sides are one coating, so the back is the mirror of
 * the new front whichever side was asked for.
 *
 * @param {object} design
 * @param {object} entry
 * @param {{ side?: 'front'|'back', mode?: 'replace'|'append' }} options
 * @returns {{ patch: object, clashes: string[] }}
 */
export function applyCoatingPatch(design: SavedDesign, entry: CoatingEntry, { side = 'front', mode = 'replace' }: { side?: 'front' | 'back'; mode?: 'replace' | 'append' } = {}) {
    const fresh = freshLayers(entry);
    const symmetric = design.surfaceMode === 'symmetric';
    const patch: Partial<SavedDesign> = {};
    if (side === 'back' && !symmetric) {
        const existing = design.backLayers || [];
        patch.backLayers = mode === 'append' ? [...existing, ...fresh] : fresh;
    } else {
        const front = [...fresh].reverse();
        const existing = design.frontLayers || [];
        patch.frontLayers = mode === 'append' ? [...front, ...existing] : front;
        if (symmetric) patch.backLayers = mirrorLayers(patch.frontLayers);
    }
    const { materials, clashes } = mergeEntryMaterials(design, entry);
    if (materials) patch.materials = materials;
    promoteSurfaceMode(patch, design);
    return { patch, clashes };
}
