import type { Catalog, Registry } from './state.js';

const key = 'tf_catalogs';
type CreateCatalog = (catalog: Catalog) => Promise<{ success?: boolean }>;

function localRecords(): Registry | null {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Registry : null;
}

function matchesStored(disk: Catalog, stored: Catalog) {
    if (!stored.uid && disk.uid?.startsWith('file-')) {
        const { uid: _stamp, ...original } = disk;
        return JSON.stringify(original) === JSON.stringify(stored);
    }
    return JSON.stringify(disk) === JSON.stringify(stored);
}

async function saved(disk: Registry, cat: Catalog, create: CreateCatalog) {
    if (!cat?.id) return false;
    if (cat.id === 'builtin') return true;
    if (Object.hasOwn(disk, cat.id)) return matchesStored(disk[cat.id]!, cat);
    if (!(await create(cat).catch(() => null))?.success) return false;
    disk[cat.id] = cat;
    return true;
}

function retire(confirmed: Map<string, string>) {
    if (!confirmed.size) return;
    // Another window can edit localStorage while a disk write is pending.
    const latest = localRecords();
    if (!latest) return;
    const finished = [...confirmed].filter(([name, value]) => JSON.stringify(latest[name]) === value);
    if (!finished.length) return;
    for (const [name] of finished) delete latest[name];
    if (Object.keys(latest).length) localStorage.setItem(key, JSON.stringify(latest));
    else localStorage.removeItem(key);
}

/** Migrate catalogs from installations that kept them in localStorage. Each successful
 * disk write can be retired independently. A conflict or a failed save retains the old copy. */
export async function migrateStoredCatalogs(disk: Registry, create: CreateCatalog) {
    try {
        const stored = localRecords();
        if (!stored) return;
        const confirmed = new Map<string, string>();
        for (const [name, cat] of Object.entries(stored)) {
            if (await saved(disk, cat, create)) confirmed.set(name, JSON.stringify(cat));
        }
        retire(confirmed);
    } catch { /* An unreadable or unavailable storage entry remains recoverable. */ }
}
