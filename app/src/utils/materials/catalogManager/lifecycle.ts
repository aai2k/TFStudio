import { buildBuiltinCatalog } from './builtinCatalog.js';
import { getRegistry, replaceRegistry } from './state.js';
import {
    normalizeCatalogMaterials, persistCatalog, deleteCatalogFile, newCatalogUid, notifyCatalogsChanged, removedRecord,
    setCatalogFileTimes,
} from './persistence.js';
import { freeCatalogName } from './userCatalogs.js';
import type { CatalogSaveMode } from './persistence.js';
import type { Catalog, CatalogMaterial, Registry } from './state.js';
type CatalogInput = { id: string; name: string; source?: string; materials: Record<string, CatalogMaterial>; uid?: string; retiredIds?: string[]; [key: string]: unknown };

/**
 * Initialize the registry with catalogs already loaded from disk.
 * Must be called once at app start, after window.electronAPI.loadCatalogs() resolves.
 *
 * @param {Object} persistedCatalogs  id → raw catalog object from disk (may be empty)
 * @param {Object} fileTimes  id → modification time of its file when loaded (see persistCatalog)
 */
export function initCatalogs(persistedCatalogs: Registry = {}, fileTimes: Record<string, number> = {}) {
    const catalogs: Registry = { builtin: buildBuiltinCatalog() };
    for (const cat of Object.values(persistedCatalogs)) {
        if (cat.id && cat.id !== 'builtin') {
            // The registry is keyed by id only (materials are referenced as
            // `<catalogId>:<matId>`), so two catalogs that share an id across
            // sources collide — last-loaded silently wins. Warn rather than
            // hiding it; ids are expected to be unique across sources.
            const prev = catalogs[cat.id];
            if (prev && prev.source !== cat.source) {
                console.warn(`Catalog id "${cat.id}" collides across sources on load (${prev.source} vs ${cat.source}) — last wins.`);
            }
            catalogs[cat.id] = normalizeCatalogMaterials(cat);
        }
    }
    replaceRegistry(catalogs);
    setCatalogFileTimes(fileTimes);
}

/** All catalogs as an ordered array (builtin first, then alphabetically).
 * @returns {import('./state.js').Catalog[]}
 */
export function getCatalogs() {
    const catalogs = getRegistry();
    return [
        catalogs['builtin'],
        ...Object.values(catalogs)
            .filter(c => c.id !== 'builtin')
            .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id))
    ].filter((cat): cat is Catalog => Boolean(cat));
}

/** Get a catalog by id. */
export function getCatalog(id: string) {
    const catalogs = getRegistry();
    return catalogs[id] ?? null;
}

// Catalogs whose contents can differ between two computers that give them the
// same id: the user's own, and those made from files the user put in. The
// bundled library catalogs are the same everywhere and read-only, so they need
// no stamp (see newCatalogUid).
const STAMPED_SOURCES = new Set(['user', 'refractiveindex', 'agf']);

// Each material of `cat` that is not the record `existing` holds under its id,
// mapped to the record `existing` holds there: the edit a refresh of `existing`
// carries (see persistCatalog).
function refreshedMaterials(existing: Catalog, cat: Catalog) {
    const changed: Record<string, CatalogMaterial | undefined> = {};
    for (const [id, material] of Object.entries(cat.materials)) {
        if (material !== existing.materials[id]) changed[id] = existing.materials[id];
    }
    return changed;
}

/**
 * Register an imported catalog (AGF, Zemax COATING.DAT, a tutorial's).
 * Overwrites any existing catalog with the same id, keeping its stamp: it is
 * the same catalog, refreshed. A new catalog whose name another catalog has
 * gets a number, as a new user catalog does: the selector lists catalogs by
 * name, and two that read the same cannot be told apart there. A refresh is
 * saved as the edit of the materials it adds or replaces, so one made over a
 * file another copy of TFStudio wrote since keeps that copy's materials.
 */
export function addCatalog(catalogData: CatalogInput, mode?: CatalogSaveMode, onSave?: (write: ReturnType<typeof persistCatalog>) => void) {
    const catalogs = getRegistry();
    if (catalogData.id === 'builtin') throw new Error('Cannot override builtin catalog');
    const cat = normalizeCatalogMaterials({ ...catalogData, source: catalogData.source || 'agf' });
    const existing = catalogs[cat.id];
    if (!existing) cat.name = freeCatalogName(cat.name);
    if (existing && existing.source && existing.source !== cat.source) {
        console.warn(`Catalog id "${cat.id}" collides across sources (existing ${existing.source} → new ${cat.source}); replacing. Ids should be unique across sources.`);
    }
    const uid = cat.uid || existing?.uid || (STAMPED_SOURCES.has(cat.source) ? newCatalogUid() : null);
    if (uid) cat.uid = uid;
    catalogs[cat.id] = cat;
    const write = persistCatalog(cat, null, existing ? { materials: refreshedMaterials(existing, cat) } : null, mode);
    onSave?.(write);
    return cat;
}

/**
 * Remove a catalog. Builtin cannot be removed. The change notice carries every
 * material it held, so an open design using one keeps it as its own copy.
 *
 * The file is deleted first, and the promise resolves to the main process's
 * answer. A file the Recycle Bin refused ('no-bin') stays, and so does the
 * catalog, for the caller to ask about; `options.permanent` deletes the file
 * for good. The notice is built from the catalog the registry holds once the
 * file is gone: a save merged with another copy's file meanwhile replaces it.
 */
export async function removeCatalog(catalogId: string, options?: { permanent?: boolean }) {
    if (catalogId === 'builtin') return null;
    const before = getRegistry()[catalogId];
    const answer = await deleteCatalogFile(catalogId, before?.source, before?.name, options);
    if (answer?.error === 'no-bin') return answer;
    const registry = getRegistry();
    const cat = registry[catalogId] || before;
    delete registry[catalogId];
    const removed: Record<string, CatalogMaterial> = {};
    for (const [key, material] of Object.entries(cat?.materials || {})) {
        if (material) removed[`${catalogId}:${key}`] = removedRecord(cat, material);
    }
    notifyCatalogsChanged(removed);
    return answer;
}
