import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';
import { exampleDraft, type Draft } from './sessionState.js';
import { fileDraft, renamedFile, scriptPath } from './libraryFiles.js';
import { externalFiles, forgetFile, replaceDraft, useFileOperation, type FileOperations, type ScriptFileContext } from './useFileOperation.js';
import { libraryDraft } from './scriptDrafts.js';
import type { BuiltinScript } from './builtins.js';

declare const React: typeof import('react');
type NameAction = 'new' | 'saveAs';

// A restored tab or a data-folder move can change the working directory even
// while the list is hidden. Rebind the path without reading or replacing code.
function useLibraryFolder({ session, patch }: ScriptFileContext) {
    const { fileName, filePath, origin } = session;
    const syncFolder = React.useCallback((folder: string) => {
        const path = scriptPath(folder, fileName);
        if (path !== filePath) patch({ filePath: path });
    }, [fileName, filePath, patch]);
    return origin === 'mine' ? syncFolder : null;
}

function removeScript(props: ScriptFileContext, { perform, refresh }: FileOperations, name: string) {
    const { session, z, setInputDialog: show } = props;
    const words = z.library;
    const draft = libraryDraft(session, name);
    const confirm = (expected: string) => show({
        confirm: true, danger: true, title: words.deleteTitle, message: words.deleteConfirm(name),
        confirmLabel: words.remove, onCancel: () => show(null),
        onConfirm: () => {
            show(null);
            void perform(api => api.deleteScript(name, expected), () => {
                if (draft) forgetFile(props, draft);
                refresh();
            });
        },
    });
    if (draft) confirm(draft.fileText);
    else void perform(api => api.readScript(name), file => confirm(file.text));
}

function renameScript(props: ScriptFileContext, { perform, refresh }: FileOperations, name: string, value: string) {
    const { session, patch, report, z } = props;
    const words = z.library;
    const next = renamedFile(name, value);
    if (!next) return report.flash('error', words.invalidName);
    if (name === next) return;
    if (libraryDraft(session, next)) return report.flash('error', words.exists);
    const draft = libraryDraft(session, name);
    void perform(async api => {
        const expected = draft?.fileText ?? (await api.readScript(name)).text;
        return api.renameScript(name, next, expected);
    }, file => {
        const renamed = { fileName: file.fileName, filePath: file.filePath };
        if (draft === session) patch(renamed);
        else if (draft) patch({ drafts: session.drafts.map(item => item === draft ? { ...item, ...renamed } : item) });
        refresh();
    });
}

// Actions on another row leave the current script and output alone.
function libraryEdits(props: ScriptFileContext, { perform, refresh }: FileOperations) {
    const { session, z, report, patch } = props;
    const { fileName, fileText, text, language } = session;

    const save = () => perform(api => api.writeScript(fileName, text, fileText), file => {
        patch(fileDraft(file, 'mine', language));
        report.flash('success', z.saved(file.filePath));
    });

    const duplicate = (name: string, copyName: string) => perform(async api => {
        const source = libraryDraft(session, name)?.text ?? (await api.readScript(name)).text;
        return api.writeScript(copyName, source);
    }, file => {
        refresh();
        report.flash('success', z.saved(file.filePath));
    });

    return { save, duplicate, revealFile: (name: string) => perform(api => api.revealScript(name)) };
}

function useScriptNaming(props: ScriptFileContext, { perform, refresh }: FileOperations) {
    const [naming, setNaming] = React.useState<NameAction | null>(null);
    const [editorFocus, focusEditor] = React.useReducer(count => count + 1, 0);
    const { session, patch, report } = props;
    const begin = (action: NameAction) => {
        report.clear();
        patch({ libraryTab: 'mine', libraryOpen: true });
        setNaming(action);
    };
    const cancelName = () => setNaming(null);
    const submitName = (name: string, onSaved: () => void) => {
        const fresh = naming === 'new';
        void perform(api => api.writeScript(name, fresh ? '' : session.text), file => {
            onSaved();
            cancelName();
            refresh();
            const draft = fileDraft(file, 'mine', session.language);
            if (fresh) replaceDraft(props, draft);
            else patch(draft);
        });
    };
    return { naming, cancelName, submitName, focusEditor, editorFocus, newScript: () => begin('new'), saveAs: () => begin('saveAs') };
}

export function useScriptFiles(props: ScriptFileContext) {
    const { session, captureRef } = props;
    const { fileText, text, language } = session;
    const operations = useFileOperation(props);
    const syncFolder = useLibraryFolder(props);
    const { busy, perform, revision, refresh } = operations;
    const external = externalFiles(props, operations);
    const library = libraryEdits(props, operations);
    const naming = useScriptNaming(props, operations);
    const selectDraft = (draft: Draft) => replaceDraft(props, draft);
    const selectExample = (example: BuiltinScript, lang: ScriptLanguage) => {
        if (example.id !== session.origin || lang !== language) selectDraft(exampleDraft(example, lang));
    };
    const selectFile = (name: string) => {
        const draft = libraryDraft(session, name);
        if (draft && draft.text !== draft.fileText) return selectDraft(draft);
        void perform(api => api.readScript(name), file => selectDraft(fileDraft(file, 'mine', language)));
    };

    const save = () => {
        if (!session.filePath) return naming.saveAs();
        if (text === fileText) return;
        return session.origin === 'mine' ? library.save() : external.save();
    };

    return {
        busy, revision, refresh, syncFolder, selectExample, selectFile, selectDraft, ...library, ...naming, save,
        captureRef, documentRevision: session.documentRevision,
        rename: (name: string, value: string) => renameScript(props, operations, name, value),
        remove: (name: string) => removeScript(props, operations, name),
        open: external.open,
        reveal: () => perform(api => api.revealScriptsFolder()),
    };
}

export type ScriptFiles = ReturnType<typeof useScriptFiles>;
