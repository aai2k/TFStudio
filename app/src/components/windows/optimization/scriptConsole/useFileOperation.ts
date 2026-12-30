import type { LibraryScript, ScriptFile } from '../../../../backend/scriptConsole.js';
import type en from '../../../../constants/locales/en.js';
import type { useActionStatus } from '../../dataExchange/chrome/actionStatus.js';
import { emptyDraft, type Draft, type ScriptSession } from './sessionState.js';
import { switchDraft } from './scriptDrafts.js';
import { fileDraft, libraryError, samePath, scriptPath, type ShowDialog } from './libraryFiles.js';
import { withExtension } from './scriptLanguage.js';
import { errorText, type ScriptApi } from './useScriptRun.js';

declare const React: typeof import('react');
const { useEffect, useReducer, useRef, useState } = React;
export type ScriptFileContext = {
    copyId: string;
    captureRef: React.MutableRefObject<(() => unknown) | null>;
    z: typeof en.scriptConsole; api?: ScriptApi; script: ScriptFile; session: ScriptSession;
    patch: (changes: Partial<ScriptSession>) => void;
    report: Pick<ReturnType<typeof useActionStatus>, 'flash' | 'clear'>;
    setInputDialog: ShowDialog; clearStatus: () => void;
};

// A file dialog or disk read may finish after the console has closed or moved.
export function useFileOperation({ api, z, report }: ScriptFileContext) {
    const [busy, setBusy] = useState(false);
    const [revision, refresh] = useReducer(value => value + 1, 0);
    const pending = useRef<{ mode: 'selection' | 'exclusive' } | null>(null);
    useEffect(() => () => { pending.current = null; }, []);

    // Keep the visible script usable while the next file loads. A later
    // selection, edit or command takes precedence over that read.
    function cancelSelection() {
        if (pending.current?.mode === 'selection') pending.current = null;
    }

    async function perform<T>(operation: (api: ScriptApi) => Promise<T>, done?: (result: T) => void,
        failed = (error: string) => libraryError(z.library, error), mode: 'selection' | 'exclusive' = 'exclusive') {
        cancelSelection();
        if (pending.current) return;
        report.clear();
        if (!api) return report.flash('error', z.desktopOnly);
        const id = { mode };
        pending.current = id;
        setBusy(mode === 'exclusive');
        try {
            const result = await operation(api);
            if (pending.current === id) done?.(result);
        } catch (error) {
            if (pending.current === id) report.flash('error', failed(errorText(error)));
        } finally {
            if (pending.current === id) {
                pending.current = null;
                setBusy(false);
            }
        }
    }
    const readSelection = (name: string, done: (file: LibraryScript) => void) =>
        perform(api => api.readScript(name), done, undefined, 'selection');
    return { busy, perform, readSelection, cancelSelection, revision, refresh };
}

function openDocument({ patch, report, clearStatus, session }: ScriptFileContext, draft: Partial<ScriptSession>) {
    report.clear();
    clearStatus();
    patch({ ...draft, documentRevision: session.documentRevision + 1, output: [], outputHidden: 0, errorLine: 0 });
}

export function replaceDraft(props: ScriptFileContext, draft: Draft & { libraryTab?: 'mine' }) {
    const next = switchDraft(props.session, draft, props.captureRef.current);
    if (next) openDocument(props, { ...next, libraryTab: draft.libraryTab ?? props.session.libraryTab });
    return next ?? props.session;
}

export function forgetFile(props: ScriptFileContext, removed: Draft) {
    const { session, patch } = props;
    if (removed !== session) {
        patch({ drafts: session.drafts.filter(draft => draft !== removed) });
        return;
    }
    const [next = emptyDraft, ...drafts] = session.drafts;
    openDocument(props, { ...next, drafts, editorSnapshot: next.editorSnapshot });
}

export type FileOperations = ReturnType<typeof useFileOperation>;

// Use the same identity as the library row even when Ctrl+O supplied a
// differently cased Windows path. Files outside the list stay independent.
async function pickedDraft(api: ScriptApi, filePath: string, text: string, language: ScriptFile['language']) {
    const listing = await api.listScripts().catch(() => null);
    const name = listing?.files.find(item => samePath(scriptPath(listing.folder, item), filePath));
    if (listing && name) {
        const file = { fileName: name, filePath: scriptPath(listing.folder, name), text };
        return { ...fileDraft(file, 'mine', language), libraryTab: 'mine' as const };
    }
    const fileName = filePath.split(/[\\/]/).pop() || withExtension('', language);
    return fileDraft({ fileName, filePath, text }, 'file', language);
}

type SaveResult = Awaited<ReturnType<ScriptApi['saveScriptFile']>> & { draft?: Partial<ScriptSession> };

function finishSave({ report, patch, script, z }: ScriptFileContext, result: SaveResult) {
    if (!result.success) {
        if (result.canceled) return;
        const conflict = result.error === 'changed' || result.error === 'missing';
        report.flash('error', conflict ? z.library.changed : z.errSave(result.error || ''));
        return;
    }
    const { filePath } = result;
    if (result.draft) patch(result.draft);
    else if (samePath(filePath, script.filePath)) patch({ fileText: script.text });
    report.flash('success', z.saved(filePath));
}

async function savePickedFile(api: ScriptApi, { script, copyId, session }: ScriptFileContext): Promise<SaveResult> {
    const { text, filePath, language } = script;
    if (filePath) {
        const result = await api.updateScriptFile(text, filePath, language, session.fileText, copyId);
        if (result.success || result.error !== 'unavailable') return result;
    }
    // A restored draft may have no picker permission in this app session.
    const result = await api.saveScriptFile(text, withExtension(filePath || script.fileName, language), language, copyId);
    if (!result.success) return result;
    return { ...result, draft: await pickedDraft(api, result.filePath, text, language) };
}

export function externalFiles(props: ScriptFileContext, { perform }: FileOperations) {
    const { z, script, report, copyId } = props;
    const open = () => perform(async api => {
        const result = await api.openScriptFile(copyId);
        if (!result.success) return result;
        const draft = await pickedDraft(api, result.filePath, result.text, script.language);
        return { success: true as const, draft };
    }, result => {
        if (!result.success) {
            if (!result.canceled) report.flash('error', z.errOpen(result.error || ''));
            return;
        }
        const active = replaceDraft(props, result.draft);
        if (active.fileText !== result.draft.fileText) report.flash('error', z.library.changed);
        else if (active.text === active.fileText) report.flash('success', z.opened(result.draft.fileName));
    }, z.errOpen);

    const saved = (result: SaveResult) => finishSave(props, result);
    return {
        open,
        save: () => perform(api => savePickedFile(api, props), saved, z.errSave),
    };
}
