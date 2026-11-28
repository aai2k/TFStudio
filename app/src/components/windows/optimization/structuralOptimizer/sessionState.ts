import { createWindowSession } from '../../windowSession.js';

// A structural-search run and its Pareto set, kept per design so the history
// survives a dock, a tab switch or a reopen. The slot is dropped when the design
// is closed.
const structuralSession = createWindowSession<{ run: unknown }>({ run: null }, { scope: 'design' });

export const getCached = (id: string | null | undefined) => (id ? structuralSession.read({ id }).run : null);
export const setCached = (id: string | null | undefined, run: unknown) => { if (id) structuralSession.write({ id }, { run }); };
export const clearCached = (id: string | null | undefined) => { if (id) structuralSession.reset({ id }); };
