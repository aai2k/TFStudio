import { createWindowSession } from '../../windowSession.js';

type State = { source: 'builtin' | 'user'; query: string; type: string; tags: string[]; tagsOpen: boolean; openTypes: string[]; substrate: string; lambda: string; maxLayers: string; selectedId: string | null; applySide: 'front' | 'back'; applyMode: 'replace' | 'append' };

// Which shelf is open, how the list is narrowed, and what is selected: one
// slot for every design, since the library is not part of any design.
export const coatingLibrarySession = createWindowSession<State>({
    source: 'builtin',      // 'builtin' | 'user'
    query: '',
    type: '',               // one of COATING_TYPES, '' for all
    tags: [],               // selected tag keys; an entry must carry all of them
    tagsOpen: false,        // whether the full tag panel is unfolded
    openTypes: [],          // family folders unfolded in the list; every folder starts folded
    substrate: '',          // material id, '' for any
    lambda: '',             // nm as typed, '' for no wavelength filter
    maxLayers: '',          // as typed, '' for no limit
    selectedId: null,
    applySide: 'front',     // 'front' | 'back'
    applyMode: 'replace',   // 'replace' | 'append'
});
