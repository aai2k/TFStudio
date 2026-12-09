import type { SavedDesign } from '../../utils/io/newDesign.js';
import { uniqueDesignName } from '../../utils/io/designNaming.js';
import { BUILTIN_COATINGS } from '../../utils/coatingLibrary/builtin/index.js';
import type { CoatingEntry } from '../../utils/coatingLibrary/types.js';
import { listUserCoatings, USER_COATINGS_CHANGED } from '../../utils/coatingLibrary/userCoatings.js';
import { useCatalogRevision } from '../../utils/materials/useCatalogRevision.js';
import { createWindowSession, useWindowSession } from '../../components/windows/windowSession.js';
import { coatingSources, importedCoatingSources, type ImportedCoatingFile } from './coatingSources.js';
import { projectCoatingBrowser, projectCoatingLookup, type CoatingProjects } from './projectCoatingBrowser.js';

declare const React: typeof import('react');
type FileResult = { success: boolean; canceled?: boolean; error?: string; fileName?: string; design?: SavedDesign };
type Host = Window & { electronAPI?: { importTfs?: () => Promise<FileResult> } };
const importedSession = createWindowSession({ files: [] as ImportedCoatingFile[] }, { scope: 'design' });

async function readUserCoatings(fallbackError: string) {
    try {
        return { entries: await listUserCoatings() };
    } catch (reason) {
        return { error: reason instanceof Error ? reason.message : fallbackError };
    }
}

function useUserCoatings(fallbackError: string) {
    const [entries, setEntries] = React.useState<CoatingEntry[]>([]);
    const [libraryLoading, setLoading] = React.useState(false);
    const [libraryError, setLibraryError] = React.useState<string | null>(null);
    const [attempt, requestLoad] = React.useState(0);
    const status = React.useRef<'idle' | 'pending' | 'ready' | 'error'>('idle');
    const loadLibrary = React.useCallback(() => {
        if (status.current === 'pending' || status.current === 'ready') return;
        status.current = 'pending';
        setLoading(true);
        requestLoad(value => value + 1);
    }, []);

    React.useEffect(() => {
        if (!attempt) return;
        let version = 0;
        const refresh = async () => {
            const request = ++version;
            status.current = 'pending';
            setLoading(true);
            setLibraryError(null);
            const result = await readUserCoatings(fallbackError);
            if (request !== version) return;
            status.current = result.entries ? 'ready' : 'error';
            setLibraryError(result.error ?? null);
            if (result.entries) setEntries(result.entries);
            setLoading(false);
        };
        void refresh();
        window.addEventListener(USER_COATINGS_CHANGED, refresh);
        return () => { version++; window.removeEventListener(USER_COATINGS_CHANGED, refresh); };
    }, [attempt, fallbackError]);
    return { entries, loadLibrary, libraryLoading, libraryError };
}

async function pickCoatingFile(fallbackError: string): Promise<ImportedCoatingFile | null> {
    const result = await (window as Host).electronAPI?.importTfs?.();
    if (result?.canceled) return null;
    if (!result?.success || !result.design) throw new Error(result?.error || fallbackError);
    const name = result.fileName || result.design.name || result.design.id;
    return { id: crypto.randomUUID(), name, design: result.design };
}

export function useCoatingSources(sample: SavedDesign, fallbackError: string, projects?: CoatingProjects) {
    const [imports, setImportField] = useWindowSession(importedSession, sample);
    const [error, setError] = React.useState<string | null>(null);
    const { entries, libraryLoading, libraryError, loadLibrary } = useUserCoatings(fallbackError);
    const revision = useCatalogRevision();
    const pending = React.useRef(0);

    React.useEffect(() => {
        setError(null);
        return () => { pending.current++; };
    }, [sample.id]);
    const sources = React.useMemo(() => coatingSources(sample, BUILTIN_COATINGS, entries, imports.files),
        [sample, entries, imports.files, revision]);
    const sourcesById = React.useMemo(() => new Map(sources.map(source => [source.id, source])), [sources]);
    const folders = projects?.folders ?? null;
    const designs = projects?.designs;
    const browser = React.useMemo(() => projectCoatingBrowser(folders), [folders]);
    const findProjectCoating = React.useMemo(() => projectCoatingLookup(sample, designs, browser),
        [sample, designs, browser, revision]);
    const getSource = React.useCallback((id: string) => sourcesById.get(id) ?? findProjectCoating(id),
        [sourcesById, findProjectCoating]);
    async function importTfs() {
        const request = ++pending.current;
        setError(null);
        try {
            const file = await pickCoatingFile(fallbackError);
            if (request !== pending.current || !file) return [];
            file.name = uniqueDesignName(file.name, imports.files.map(item => item.name), (name, n) => `${name} (${n})`);
            setImportField('files', previous => [...previous, file]);
            return importedCoatingSources(sample, file);
        } catch (reason) {
            if (request === pending.current) setError(reason instanceof Error ? reason.message : fallbackError);
            return [];
        }
    }
    return { sources, getSource, projectDesigns: browser.projectDesigns, importTfs, loadLibrary, libraryLoading, error: error ?? libraryError };
}
