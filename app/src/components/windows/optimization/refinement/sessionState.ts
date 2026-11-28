import { createWindowSession } from '../../windowSession.js';
import type { SavedLayer } from '../../../../utils/io/newDesign.js';
export type Stacks = { frontLayers: SavedLayer[]; backLayers: SavedLayer[] };
export type HistoryEntry = { id: string; label: string; method: string; runNum: number | null; runMethod: string | string[]; iter: number; mf: number | null; omf: number | null; stacks: Partial<Stacks>; layerCount: number; layerSide: 'frontLayers' | 'backLayers'; mfHistory: { iter: number; mf: number }[]; seed?: number };
export type Best = { mfBest: number | null; omf: number | null; frontLayers: SavedLayer[] | null; backLayers: SavedLayer[] | null; sides: ('frontLayers' | 'backLayers')[] };
export type LastRun = { iter: number; stopReason: string | null; mfHistory: { iter: number; mf: number }[]; mfBest: number | null; mfInitial: number | null; omfBest: number | null; omfInitial: number | null; lastBest: Best | null };
type State = { savedDesign: Stacks | null; histEntries: HistoryEntry[]; histRunCount: number; lastRun: LastRun | null };

// Reset/Best baseline, the run history and the last run's readout for one
// design. The live optimizer is not kept: it cannot be serialised, so Reset
// restores the saved baseline and undo returns to the checkpoint pushed when the
// run started.
export const refinementSession = createWindowSession<State>({
    savedDesign: null,
    histEntries: [],
    histRunCount: 0,
    // Iterations, end reason, merit trend, best and initial merit, and the
    // layers Best applies; null before the design's first run.
    lastRun: null,
}, { scope: 'design' });

/** Values held for `designId`, or the defaults when there is no design. */
export function readRefinement(designId: string | number | null | undefined) {
    return designId ? refinementSession.read({ id: designId }) : null;
}

export function writeRefinement(designId: string | number | null | undefined, patch: Partial<State>) {
    if (designId) refinementSession.write({ id: designId }, patch);
}

export function clearRefinement(designId: string | number | null | undefined) {
    if (designId) refinementSession.reset({ id: designId });
}
