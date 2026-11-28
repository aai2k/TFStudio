import { createWindowSession } from '../../windowSession.js';

// The selected qualifier row belongs to one design's specification.
export const specificationSession = createWindowSession<{ selectedId: string | null }>({
    selectedId: null,
}, { scope: 'design' });
