import type { SavedDesign } from '../../utils/io/newDesign.js';
import { uniqueDesignName } from '../../utils/io/designNaming.js';
import { BUILTIN_COATINGS } from '../../utils/coatingLibrary/builtin/index.js';
import type { CoatingEntry } from '../../utils/coatingLibrary/types.js';
import { listUserCoatings, USER_COATINGS_CHANGED } from '../../utils/coatingLibrary/userCoatings.js';
import { useCatalogRevision } from '../../utils/materials/useCatalogRevision.js';
import { createWindowSession, useWindowSession } from '../../components/windows/windowSession.js';
import { coatingSources, importedCoatingSources, type ImportedCoatingFile } from './coatingSources.js';

declare const React: typeof import('react');
type FileResult = { success: boolean; canceled?: boolean; error?: string; fileName?: string; design?: SavedDesign };
type Host = Window & { electronAPI?: { importTfs?: () => Promise<FileResult> } };
const importedSession = createWindowSession({ files: [] as ImportedCoatingFile[] }, { scope: 'design' });

function useUserCoatings(reportError: (message: string) => void, fallbackError: string) {
    const [entries, setEntries] = React.useState<CoatingEntry[]>([]);
    React.useEffect(() => {
        let version = 0;
        const refresh = async () => {
            const request = ++version;
            try {
                const loaded = await listUserCoatings();
                if (request === version) setEntries(loaded);
            } catch (reason) {
                if (request === version) reportError(reason instanceof Error ? reason.message : fallbackError);
            }
        };
        void refresh();
        window.addEventListener(USER_COATINGS_CHANGED, refresh);
        return () => { version++; window.removeEventListener(USER_COATINGS_CHANGED, refresh); };
    }, [reportError, fallbackError]);
    return entries;
}

async function pickCoatingFile(fallbackError: string): Promise<ImportedCoatingFile | null> {
    const result = await (window as Host).electronAPI?.importTfs?.();
    if (result?.canceled) return null;
    if (!result?.success || !result.design) throw new Error(result?.error || fallbackError);
    const name = result.fileName || result.design.name || result.design.id;
    return { id: crypto.randomUUID(), name, design: result.design };
}

export function useCoatingSources(sample: SavedDesign, fallbackError: string) {
    const [imports, setImportField] = useWindowSession(importedSession, sample);
    const [error, setError] = React.useState<string | null>(null);
    const userEntries = useUserCoatings(setError, fallbackError);
    const revision = useCatalogRevision();
    const pending = React.useRef(0);

    React.useEffect(() => {
        setError(null);
        return () => { pending.current++; };
    }, [sample.id]);
    const sources = React.useMemo(() => coatingSources(sample, BUILTIN_COATINGS, userEntries, imports.files),
        [sample, userEntries, imports.files, revision]);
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
    return { sources, importTfs, error };
}
