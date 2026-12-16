import { createWindowSession } from '../../windowSession.js';
import type { emptyDraft, materialToDraft } from './materialDraft.js';

// The editor and RII browser compare at the same wavelength. Typing here
// should only redraw the probes, even when a large catalog is open.
export const probeSession = createWindowSession<{ text: string | null }>({ text: null });

type Draft = ReturnType<typeof emptyDraft> | ReturnType<typeof materialToDraft>;
type Session = { catFilter: string; query: string; selectedId: string | null; editDraft: Draft | null; pristineDraft: Draft | null; detailTab: string; tableHeight: number | null };

// Materials are global rather than part of a design, so one slot serves every
// design. The in-progress edit is kept alongside the browsing state: an unsaved
// material is user work, and docking the window must not discard it.
export const materialEditorSession = createWindowSession<Session>({
    catFilter: 'all',
    query: '',
    selectedId: null,
    editDraft: null,
    pristineDraft: null,
    // Which page of the detail pane is open. How the window is arranged rather
    // than what it holds, so selecting another material leaves it where it is.
    detailTab: 'nk',
    // How tall the n,k table may grow before it scrolls, in px, null until its
    // resize bar has been dragged. Arrangement too, kept across materials.
    tableHeight: null,
});
