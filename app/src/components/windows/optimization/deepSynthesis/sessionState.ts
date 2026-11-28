import { createWindowSession } from '../../windowSession.js';

// A Deep Synthesis history (rows, run blocks, trend and the parts the last run
// used), kept per design so it survives a dock, a tab switch or a reopen. The
// slot is dropped when the design is closed.
const deepSynthesisSession = createWindowSession({ run: null as Record<string, unknown> | null }, { scope: 'design' });

export const getCached = (id: string | number | null | undefined) => (id ? deepSynthesisSession.read({ id }).run : null);
export const setCached = (id: string | number | null | undefined, run: Record<string, unknown>) => { if (id) deepSynthesisSession.write({ id }, { run }); };
export const clearCached = (id: string | number | null | undefined) => { if (id) deepSynthesisSession.reset({ id }); };
