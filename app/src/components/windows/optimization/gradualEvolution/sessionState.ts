import { createWindowSession } from '../../windowSession.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
export type Cycle = { mf: number | null; tMs?: number; dMF?: number | null; insertMat?: string | null; omf?: number | null; genNum: number; layerCount: number; runNum?: number | null; answer?: boolean; side?: string; type?: string; geStep?: number; layers?: SavedLayer[]; frontSnap?: SavedLayer[]; backSnap?: SavedLayer[] };
export type Baseline = { frontLayers: SavedLayer[]; backLayers: SavedLayer[] };
export type RunBlock = { runNum: number; baseline: Baseline; openedAt: number };
export type CachedRun = { cycles: Cycle[]; runs?: RunBlock[]; geSteps?: number; savedDesign: Baseline | null; baseDesign: SavedDesign | null; baseRev?: number };

// A Gradual-Evolution run and its best design, kept per design so the window and
// its run engines can restore them after a dock, a tab switch or a reopen. The
// slot is dropped when the design is closed.
const geSession = createWindowSession<{ run: CachedRun | null }>({ run: null }, { scope: 'design' });

export const getCached = (id?: string | null) => (id ? geSession.read({ id }).run : null);
export const setCached = (id: string | null | undefined, run: CachedRun) => { if (id) geSession.write({ id }, { run }); };
export const clearCached = (id?: string | null) => { if (id) geSession.reset({ id }); };
