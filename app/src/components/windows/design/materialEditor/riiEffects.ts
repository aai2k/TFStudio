/**
 * RIIBrowser — effect bodies for catalog loading, offline-mirror status, and
 * material fetching.
 *
 * Each function is called directly as a useEffect callback (`useEffect(() =>
 * fn(...), deps)`) and returns the effect's cleanup function, keeping the
 * hook itself free of inline effect logic.
 */

import { loadCatalog, getDatabaseStatus, fetchMaterial } from '../../../../utils/materials/riiDatabase.js';
import type en from '../../../../constants/locales/en.js';

type Tree = Awaited<ReturnType<typeof loadCatalog>>;
type Status = Awaited<ReturnType<typeof getDatabaseStatus>>;
type Material = Awaited<ReturnType<typeof fetchMaterial>>;
type RiiWindow = Window & { electronAPI?: { onRiiUpdateProgress?: (callback: (info: { phase: string }) => void) => (() => void) | void } };

// Load the shelf/book/page catalog once on mount.
export function loadRiiCatalogTree({ setCatalogTree, setLoadErr, setCatalogLoading }: { setCatalogTree: (tree: Tree) => void; setLoadErr: (error: string | null) => void; setCatalogLoading: (loading: boolean) => void }) {
    let alive = true;
    setCatalogLoading(true);
    setLoadErr(null);
    loadCatalog()
        .then(tree => { if (alive) { setCatalogTree(tree); setCatalogLoading(false); } })
        .catch(err  => { if (alive) { setLoadErr(err.message); setCatalogLoading(false); } });
    return () => { alive = false; };
}

// Offline-mirror status + live update progress (main-process download/extract events).
export function trackRiiDbStatus({ rii, setDbStatus, setUpdateMsg }: { rii: typeof en.riiDatabase; setDbStatus: (status: Status) => void; setUpdateMsg: (message: string) => void }) {
    let alive = true;
    getDatabaseStatus().then(s => { if (alive) setDbStatus(s); });
    const off = (window as RiiWindow).electronAPI?.onRiiUpdateProgress?.((info) => {
        if (!alive) return;
        if (info.phase === 'downloading') setUpdateMsg(rii.updateDownloading);
        else if (info.phase === 'extracting') setUpdateMsg(rii.updateExtracting);
    });
    return () => { alive = false; if (typeof off === 'function') off(); };
}

// Fetch the material data for the current selection.
export function fetchSelectedMaterial(selected: { dataPath: string } | null, { setMat, setMatLoading, setMatErr, setPhase }: { setMat: (material: Material | null) => void; setMatLoading: (loading: boolean) => void; setMatErr: (error: string | null) => void; setPhase: (phase: string) => void }) {
    if (!selected) { setMat(null); return () => {}; }
    let alive = true;
    setMatLoading(true);
    setMatErr(null);
    setMat(null);
    setPhase('idle');
    fetchMaterial(selected.dataPath)
        .then(m => { if (alive) { setMat(m); setMatLoading(false); } })
        .catch(err => { if (alive) { setMatErr(err.message); setMatLoading(false); } });
    return () => { alive = false; };
}

// Toggle membership of `key` in a Set, returning a new Set (immutable update
// for useState setters).
export function toggleInSet<T>(set: ReadonlySet<T>, key: T) {
    const next = new Set(set);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
}
