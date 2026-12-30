import type { Draft, ScriptSession } from './sessionState.js';
import { samePath } from './libraryFiles.js';

export function libraryDraft(session: ScriptSession, name: string) {
    if (session.origin === 'mine' && session.fileName === name) return session;
    return session.drafts.find(draft => draft.origin === 'mine' && draft.fileName === name);
}

function sameScript(a: Draft, b: Draft) {
    if (a.origin !== b.origin) return false;
    if (a.origin === 'file') return a.filePath === b.filePath || samePath(a.filePath, b.filePath);
    return a.fileName === b.fileName;
}

// Only keep other scripts that differ from disk. File paths in My Scripts
// may change when the user moves the data folder in Preferences.
export function switchDraft(session: ScriptSession, target: Draft, capture: (() => unknown) | null) {
    const { fileName, filePath, text, fileText, origin, language } = session;
    const existing = session.drafts.find(draft => sameScript(draft, target));
    const drafts = session.drafts.filter(draft => draft !== existing);
    if (text !== fileText) {
        if (sameScript(session, target)) return null;
        drafts.unshift({ fileName, filePath, text, fileText, origin, language, editorSnapshot: capture?.() });
    }
    const next = existing ? { ...existing, filePath: target.filePath } : target;
    return { ...next, drafts, editorSnapshot: next.editorSnapshot };
}
