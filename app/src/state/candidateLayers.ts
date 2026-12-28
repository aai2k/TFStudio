import type { SavedDesign, SavedLayer } from '../utils/io/newDesign.js';

// Each candidate owns a fresh array on at least one side. A rename replaces
// the design object but keeps those arrays, so the accepted stack still applies.
const candidates = new WeakMap<SavedLayer[], { preview: SavedDesign; accepted: SavedDesign }>();

export function sameStacks(a: SavedDesign, b: SavedDesign) {
    return a.id === b.id && a.frontLayers === b.frontLayers && a.backLayers === b.backLayers;
}

/** Undo and edits start from the last accepted layers, keeping any other changes. */
export function historySnapshot(current: SavedDesign): SavedDesign {
    for (const layers of [current.frontLayers, current.backLayers]) {
        const entry = candidates.get(layers);
        if (!entry || !sameStacks(entry.preview, current)) continue;
        const { preview, accepted } = entry;
        if (current === preview) return accepted;
        return { ...current, frontLayers: accepted.frontLayers, backLayers: accepted.backLayers };
    }
    return current;
}

export function trackCandidate(previous: SavedDesign, preview: SavedDesign) {
    if (sameStacks(previous, preview)) return;
    const key = preview.frontLayers !== previous.frontLayers ? preview.frontLayers : preview.backLayers;
    candidates.set(key, { preview, accepted: historySnapshot(previous) });
}
