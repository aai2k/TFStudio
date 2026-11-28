import { unresolvedMaterials } from './designMaterials.js';
import { useCatalogRevision } from './useCatalogRevision.js';
declare const React: typeof import('react');

const { useMemo } = React;

/**
 * Material ids that the design cannot resolve, refreshed when the catalogs
 * change: the asynchronous startup scan completing, or a material being saved
 * or deleted.
 */
export function useUnresolvedMaterials(design: object | null | undefined) {
    const catalogRevision = useCatalogRevision();
    return useMemo(() => unresolvedMaterials(design as Parameters<typeof unresolvedMaterials>[0]), [design, catalogRevision]);
}
