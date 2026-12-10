import type { useCoatingSources } from './coatingSourcesHook.js';

export type ChooserCatalog = ReturnType<typeof useCoatingSources>;
export type SourceFilter = 'all' | 'builtin' | 'user' | 'project' | 'file';
export const pageSize = 32;
