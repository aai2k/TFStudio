import { createWindowSession } from '../../windowSession.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
export type Generation = { mf: number; omf?: number | null; genNum: number; layerCount: number; side?: string;
    layers?: SavedLayer[]; frontSnap?: SavedLayer[]; backSnap?: SavedLayer[] };
type Baseline = { frontLayers: SavedLayer[]; backLayers: SavedLayer[] };
type Block = { runNum: number; baseline: Baseline; openedAt: number };
type Run = { generations: Generation[]; runs?: Block[]; savedDesign: Baseline | null; baseDesign: SavedDesign | null; baseRev?: number };

// A Needle Variation run and its best design, kept per design so generations
// survive a dock, a tab switch or a reopen. The slot is dropped when the design
// is closed. The cached run carries its run blocks (synthesisShared/runBlocks.js)
// alongside the generations, so Reset still knows what each Run press started
// from after the window is closed and reopened.
const needleSession = createWindowSession<{ run: Run | null }>({ run: null }, { scope: 'design' });

export const getCachedOptState = (id?: string | null) => (id ? needleSession.read({ id }).run : null);
export const setCachedOptState = (id: string | null | undefined, run: Run) => { if (id) needleSession.write({ id }, { run }); };
export const clearCachedOptState = (id?: string | null) => { if (id) needleSession.reset({ id }); };
