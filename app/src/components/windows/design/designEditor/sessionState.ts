import { createWindowSession } from '../../windowSession.js';

// Switching tabs or designs restores the editing choices for each design.
export const designEditorSession = createWindowSession<{ activeSide: string; selectedLayerId: string | null; keepPhysical: boolean }>({
    activeSide: 'front',
    selectedLayerId: null,
    keepPhysical: false,
}, { scope: 'design' });
