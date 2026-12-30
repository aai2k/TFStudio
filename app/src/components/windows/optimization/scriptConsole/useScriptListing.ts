import type en from '../../../../constants/locales/en.js';
import { DATA_FOLDER_CHANGED } from '../../../../state/dataFolder.js';
import { useRefreshRevision } from '../../../../state/refreshAll.js';
import { useWindowVisible } from '../../windowVisibility.js';
import { libraryError } from './libraryFiles.js';
import type { ScriptFiles } from './useScriptFiles.js';
import type { ScriptApi } from './useScriptRun.js';

declare const React: typeof import('react');
const { useEffect, useState } = React;

function sameNames(previous: string[], next: string[]) {
    return previous.length === next.length && previous.every((name, i) => name === next[i]);
}

type Listing = Awaited<ReturnType<ScriptApi['listScripts']>>;

// Schedule the next request only once the previous one has finished.
function readDirectory(api: ScriptApi, watch: boolean, update: (listing: Listing) => void, failed: (reason: unknown) => void) {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
        try {
            const listing = await api.listScripts();
            if (current) update(listing);
        } catch (reason) {
            if (current) failed(reason);
        }
        if (watch && current) timer = setTimeout(check, 1000);
    };
    void check();
    return () => { current = false; clearTimeout(timer); };
}

// A hidden library only needs a path check on restore or after a data move.
export function useScriptListing(api: ScriptApi | undefined, words: typeof en.scriptConsole.library,
    { revision, refresh, syncFolder }: ScriptFiles, shown: boolean) {
    const [names, setNames] = useState<string[]>([]);
    const [error, setError] = useState('');
    const visible = useWindowVisible();
    const watch = visible && shown;
    const refreshAll = useRefreshRevision();

    useEffect(() => {
        window.addEventListener(DATA_FOLDER_CHANGED, refresh);
        return () => window.removeEventListener(DATA_FOLDER_CHANGED, refresh);
    }, [refresh]);

    useEffect(() => {
        if (!api?.listScripts || (!watch && !syncFolder)) return;
        return readDirectory(api, watch, ({ files, folder }) => {
            syncFolder?.(folder);
            setNames(previous => sameNames(previous, files) ? previous : files);
            setError('');
        }, reason => setError(libraryError(words, reason)));
    }, [api, words, revision, refreshAll, syncFolder, watch]);

    return { names, error };
}

export type ScriptListing = ReturnType<typeof useScriptListing>;
