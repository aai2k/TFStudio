import type { ScriptFile } from '../../../../backend/scriptConsole.js';
import type en from '../../../../constants/locales/en.js';
import type { useActionStatus } from '../../dataExchange/chrome/actionStatus.js';
import type { ScriptSession } from './sessionState.js';
import { languageOfFile, withExtension } from './scriptLanguage.js';
import { errorText } from './useScriptRun.js';
import type { ScriptApi } from './useScriptRun.js';

declare const React: typeof import('react');
const { useEffect, useRef, useState } = React;
type Report = Pick<ReturnType<typeof useActionStatus>, 'flash' | 'clear'>;
type FileChange = { changes: Partial<ScriptSession>; message: string };
type Words = typeof en.scriptConsole;

async function openFile(api: ScriptApi, z: Words, script: ScriptFile): Promise<FileChange | undefined> {
    const result = await api.openScriptFile();
    if (!result.success) {
        if (!result.canceled) throw new Error(result.error || '');
        return;
    }
    const { text, fileName, filePath } = result;
    return {
        changes: { text, fileName, filePath, fileText: text, language: languageOfFile(fileName, script.language), errorLine: 0 },
        message: z.opened(fileName),
    };
}

async function saveFile(api: ScriptApi, z: Words, script: ScriptFile): Promise<FileChange | undefined> {
    const suggested = withExtension(script.filePath || script.fileName, script.language);
    const result = await api.saveScriptFile(script.text, suggested, script.language);
    if (!result.success) {
        if (!result.canceled) throw new Error(result.error || '');
        return;
    }
    const { filePath } = result;
    const fileName = filePath.split(/[\\/]/).pop() || script.fileName;
    return {
        changes: { fileName, filePath, fileText: script.text, language: languageOfFile(fileName, script.language) },
        message: z.saved(filePath),
    };
}

export function useScriptFiles({ z, api, script, unsaved, patch, report, setInputDialog }: {
    z: Words; api: ScriptApi | undefined; script: ScriptFile; unsaved: boolean;
    patch: (changes: Partial<ScriptSession>) => void; report: Report;
    setInputDialog?: (dialog: object | null) => void;
}) {
    const [busy, setBusy] = useState(false);
    const pending = useRef<symbol | null>(null);
    useEffect(() => () => { pending.current = null; }, []);

    const pick = async (action: typeof openFile, failed: (reason: string) => string) => {
        if (pending.current) return;
        report.clear();
        if (!api) {
            report.flash('error', z.desktopOnly);
            return;
        }
        const id = Symbol();
        pending.current = id;
        setBusy(true);
        try {
            const result = await action(api, z, script);
            if (pending.current !== id || !result) return;
            patch(result.changes);
            report.flash('success', result.message);
        } catch (error) {
            if (pending.current === id) report.flash('error', failed(errorText(error)));
        } finally {
            if (pending.current === id) {
                pending.current = null;
                setBusy(false);
            }
        }
    };

    const read = () => pick(openFile, z.errOpen);
    const open = () => {
        if (unsaved && setInputDialog) {
            setInputDialog({
                confirm: true, danger: true, title: z.unsavedTitle, message: z.discardConfirm,
                confirmLabel: z.discardBtn,
                onConfirm: () => { setInputDialog(null); void read(); },
                onCancel: () => setInputDialog(null),
            });
        } else void read();
    };
    return { busy, open, save: () => pick(saveFile, z.errSave) };
}
