import type { WriteOptions } from '../../../../state/DesignContext.js';
import { mirrorLayers } from '../../../../utils/physics/optimizer.js';
import { copyLayerWithFreshIds, newLayerId } from '../../../../utils/io/newDesign.js';
import { materialDefinitionsForPaste } from './layerClipboard.js';
import type { ClipboardLayer } from './layerClipboard.js';
import { followingLayer } from './followingLayer.js';
type Layer = { id: string; material: string; thickness: number; locked?: boolean; [key: string]: unknown };
type Design = { frontLayers?: Layer[]; backLayers?: Layer[]; surfaceMode?: string; referenceWavelength?: number; materials?: Parameters<typeof followingLayer>[2]['designMaterials'] };
type Update = (patch: Partial<Design>, options?: WriteOptions) => void;

const keyOf = (side: string) => side === 'back' ? 'backLayers' : 'frontLayers';

/**
 * Add one layer at table row `displayIndex`, made to carry on the stack from
 * the rows on the `follows` side (see followingLayer), in one design update.
 * Returns the new layer's id.
 */
export function addLayerAtDisplayIndex(design: Design, updateDesign: Update, side: string, displayIndex: number, { reversed, follows }: { reversed: boolean; follows: string }) {
    const current = design[keyOf(side)] || [];
    const display = reversed ? [...current].reverse() : current;
    const index = Math.max(0, Math.min(displayIndex, display.length));
    const layer = {
        ...followingLayer(display, index, {
            refLambda: design.referenceWavelength || 550, designMaterials: design.materials, follows,
        }),
        id: newLayerId(),
    };
    const splicePos = reversed ? current.length - index : index;
    applyLayers(design, updateDesign, side, [...current.slice(0, splicePos), layer, ...current.slice(splicePos)]);
    return layer.id;
}

// ── Index-based layer helpers (used by keyboard shortcuts) ─────
// These complement the id-based DesignContext API so that callers who
// already know the underlying-array splice position don't pay an
// id-lookup round-trip.

export function removeLayerAt(design: Design, updateDesign: Update, side: string, splicePos: number) {
    const key = keyOf(side);
    const cur = design[key] || [];
    if (splicePos < 0 || splicePos >= cur.length) return false;
    if (cur[splicePos]!.locked) return false;
    const next = [...cur.slice(0, splicePos), ...cur.slice(splicePos + 1)];
    applyLayers(design, updateDesign, side, next);
    return true;
}

export function duplicateLayerAt(design: Design, updateDesign: Update, side: string, splicePos: number) {
    const key = keyOf(side);
    const cur = design[key] || [];
    if (splicePos < 0 || splicePos >= cur.length) return null;
    const src = cur[splicePos]!;
    const copy = copyLayerWithFreshIds({ ...src, locked: false });
    const next = [...cur.slice(0, splicePos + 1), copy, ...cur.slice(splicePos + 1)];
    applyLayers(design, updateDesign, side, next);
    return copy.id;
}

/** Write one side's layers as a single design update; `opts` goes to updateDesign. */
export function applyLayers(design: Design, updateDesign: Update, side: string, next: Layer[], opts?: WriteOptions) {
    const key = keyOf(side);
    const patch: Partial<Design> = { [key]: next };
    if (design.surfaceMode === 'symmetric' && side === 'front') {
        patch.backLayers = mirrorLayers(next);
    }
    updateDesign(patch, opts);
}

/** Remove an explicit selection in one undoable design update. */
export function removeLayers(design: Design, updateDesign: Update, side: string, layerIds: string[]) {
    const key = keyOf(side);
    const ids = new Set(layerIds || []);
    if (!ids.size) return false;
    const current = design[key] || [];
    const next = current.filter(layer => !ids.has(layer.id));
    if (next.length === current.length) return false;
    applyLayers(design, updateDesign, side, next);
    return true;
}

/** Insert copied layers at a display-order boundary and assign fresh ids. */
export function pasteLayersAtDisplayIndex(design: Design, updateDesign: Update, side: string, displayIndex: number, sources: ClipboardLayer[], reversed: boolean) {
    const key = keyOf(side);
    const current = design[key] || [];
    if (!Array.isArray(sources) || !sources.length) return [];
    const display = reversed ? [...current].reverse() : [...current];
    const { materials, remapLayer } = materialDefinitionsForPaste(sources, design.materials);
    const inserted = sources.map(source => copyLayerWithFreshIds(remapLayer({
        material: source.material || 'SiO2',
        thickness: Number.isFinite(Number(source.thickness)) ? Number(source.thickness) : 100,
        locked: !!source.locked,
        ...(source.herpin ? { herpin: source.herpin } : {}),
    })));
    const index = Math.max(0, Math.min(Number(displayIndex) || 0, display.length));
    display.splice(index, 0, ...inserted);
    applyLayers(design, patch => updateDesign({ ...patch, ...materials }), side, reversed ? display.reverse() : display);
    return inserted.map(layer => layer.id);
}

/** Reorder one or more rows in display order, committing exactly one update. */
export function reorderLayers(design: Design, updateDesign: Update, side: string, movedIds: string[], targetId: string, position: string, reversed: boolean) {
    const key = keyOf(side);
    const current = design[key] || [];
    const display = reversed ? [...current].reverse() : [...current];
    const movedSet = new Set(movedIds || []);
    const moved = display.filter(layer => movedSet.has(layer.id));
    if (!moved.length || movedSet.has(targetId)) return false;

    const remaining = display.filter(layer => !movedSet.has(layer.id));
    const targetIndex = remaining.findIndex(layer => layer.id === targetId);
    if (targetIndex < 0) return false;
    const insertion = targetIndex + (position === 'after' ? 1 : 0);
    const nextDisplay = [
        ...remaining.slice(0, insertion),
        ...moved,
        ...remaining.slice(insertion),
    ];
    if (nextDisplay.every((layer, index) => layer.id === display[index]?.id)) return false;
    applyLayers(design, updateDesign, side, reversed ? nextDisplay.reverse() : nextDisplay);
    return true;
}

/**
 * The layers one click of a row's move arrows acts on, in display order: the
 * ones the previous click moved, if it was in the same slot and the selection
 * has not changed since; else the whole selection when the row is part of it,
 * as dragging a selected row does; else null, meaning the row alone.
 * `last` is `{ slot, ids }` from the previous click, or null.
 */
export function stepTargets(id: string, slot: number, last: { slot: number; ids: string[] } | null, selectedIds: Set<string>, displayedLayers: Array<{ id: string }>) {
    const unchanged = last && last.ids.length === selectedIds.size
        && last.ids.every(movedId => selectedIds.has(movedId));
    if (unchanged && last.slot === slot) return last.ids;
    if (!selectedIds.has(id)) return null;
    return displayedLayers.filter(layer => selectedIds.has(layer.id)).map(layer => layer.id);
}

/**
 * Move one or more rows one place up (delta -1) or down (delta +1) in display
 * order, committing exactly one update. Rows are visited from the edge they
 * move toward, so a run of moved rows travels as one block, and a run already
 * against that edge stays put instead of shuffling.
 */
export function moveLayersByStep(design: Design, updateDesign: Update, side: string, movedIds: string[], { delta, reversed }: { delta: number; reversed: boolean }) {
    const key = keyOf(side);
    const current = design[key] || [];
    const display = reversed ? [...current].reverse() : [...current];
    const movedSet = new Set(movedIds || []);
    const step = delta < 0 ? -1 : 1;
    let changed = false;
    for (let n = 0; n < display.length; n++) {
        const index = step < 0 ? n : display.length - 1 - n;
        const neighbour = index + step;
        if (neighbour < 0 || neighbour >= display.length) continue;
        if (!movedSet.has(display[index]!.id) || movedSet.has(display[neighbour]!.id)) continue;
        [display[index], display[neighbour]] = [display[neighbour]!, display[index]!];
        changed = true;
    }
    if (!changed) return false;
    applyLayers(design, updateDesign, side, reversed ? display.reverse() : display);
    return true;
}

// Lock / unlock every layer's thickness on a side in one shot. In symmetric
// mode the back stack is re-mirrored so the two sides stay identical.
export function setAllLocked(design: Design, updateDesign: Update, side: string, locked: boolean) {
    const key = keyOf(side);
    const cur = design[key] || [];
    if (cur.length === 0) return;
    const next = cur.map(l => ({ ...l, locked }));
    applyLayers(design, updateDesign, side, next);
}

// The sides of `next` whose layers differ from `design`'s, as one update.
const layerPatch = (design: Design, next: Design) => Object.fromEntries((['frontLayers', 'backLayers'] as const)
    .filter(key => next[key] !== design[key]).map(key => [key, next[key]]));

/**
 * `design` with the layers of `side` copied onto the other side, each with a
 * new id, as Copy to back and Copy to front copy them. The front stores its
 * layers from the outermost in and the back from the substrate out, so the
 * copy is stored in reverse order: the layer next to the substrate stays next
 * to the substrate. The design's surface mode is left as it is.
 */
export function copiedToOtherSide(design: Design, side: string) {
    const cloned = [...(design[keyOf(side)] || [])].reverse().map(copyLayerWithFreshIds);
    return { ...design, [side === 'front' ? 'backLayers' : 'frontLayers']: cloned };
}

/**
 * `design` with the layer order of `side` reversed on the substrate (first
 * and last change places), as Invert flips it. In symmetric mode the back is
 * mirrored again from the new front, so the two sides stay identical.
 */
export function flippedSide(design: Design, side: string) {
    const key = keyOf(side);
    const reversed = [...(design[key] || [])].reverse();
    if (design.surfaceMode === 'symmetric' && side === 'front') {
        return { ...design, frontLayers: reversed, backLayers: mirrorLayers(reversed) };
    }
    return { ...design, [key]: reversed };
}

export function copyToOther(design: Design, updateDesign: Update, activeSide: string) {
    updateDesign(layerPatch(design, copiedToOtherSide(design, activeSide)));
}

export function invertActiveSide(design: Design, updateDesign: Update, activeSide: string) {
    updateDesign(layerPatch(design, flippedSide(design, activeSide)));
}
