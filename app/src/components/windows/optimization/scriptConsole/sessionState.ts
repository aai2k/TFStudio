import { createWindowSession } from '../../windowSession.js';
import { LANGUAGES, languageOfFile, withExtension } from './scriptLanguage.js';
import { builtins, type BuiltinScript } from './builtins.js';
import type { OutputLine, ScriptLanguage } from '../../../../backend/scriptConsole.js';

export type Draft = {
    text: string; fileName: string; filePath: string; fileText: string; language: ScriptLanguage;
    origin: 'file' | 'mine' | BuiltinScript['id'];
    editorSnapshot?: unknown;
};
export type ScriptSession = Draft & {
    drafts: Draft[];
    documentRevision: number;
    output: OutputLine[]; outputHidden: number; errorLine: number; splitSizes: number[];
    libraryOpen: boolean | null; libraryTab: 'builtin' | 'mine';
};

export const emptyDraft: Draft = {
    text: '', fileName: '', filePath: '', fileText: '', language: LANGUAGES[0], origin: 'file',
};

export const scriptConsoleSession = createWindowSession<ScriptSession>({
    ...emptyDraft, drafts: [], documentRevision: 0, libraryOpen: null, libraryTab: 'builtin',
    output: [], outputHidden: 0, errorLine: 0, splitSizes: [60, 40],
});

export function exampleDraft(example: BuiltinScript, language: ScriptLanguage): Draft {
    const text = example[language];
    return { text, fileText: text, language, origin: example.id, filePath: '', fileName: withExtension(example.id, language) };
}

const LAST_SCRIPT_KEY = 'tfstudio-script-console-v1';

function readDraft(last: Partial<Draft> | null): Draft | null {
    if (!last) return null;
    const fileName = String(last.fileName || '');
    const language = last.language === 'python' || last.language === 'javascript'
        ? last.language : languageOfFile(fileName, LANGUAGES[0]);
    const example = builtins.find(item => item.id === last.origin);
    if (example) return exampleDraft(example, language);
    if (typeof last.text !== 'string' || (!last.text && !fileName && !last.fileText)) return null;
    return {
        text: last.text, fileName, filePath: String(last.filePath || ''), fileText: String(last.fileText || ''),
        language, origin: last.origin === 'mine' && fileName ? 'mine' : 'file',
    };
}

export function loadLastScript(): (Draft & { drafts: Draft[] }) | null {
    try {
        const last = JSON.parse(localStorage.getItem(LAST_SCRIPT_KEY) ?? 'null');
        const drafts = Array.isArray(last?.drafts) ? last.drafts.map(readDraft).filter(
            (draft: Draft | null): draft is Draft => !!draft && draft.text !== draft.fileText,
        ) : [];
        const active = readDraft(last) ?? drafts.shift();
        return active ? { ...active, drafts } : null;
    } catch {
        return null;
    }
}

export function saveLastScript({ text, fileName, filePath, fileText, language, origin, drafts }: ScriptSession) {
    // Restore examples from the installed version, even after an app update.
    const draft = origin === 'file' || origin === 'mine'
        ? { text, fileName, filePath, fileText, language, origin } : { origin, language };
    try {
        // Undo history belongs to this editor session and can dwarf the source.
        const pending = drafts.map(({ editorSnapshot: _, ...source }) => source);
        localStorage.setItem(LAST_SCRIPT_KEY, JSON.stringify(pending.length ? { ...draft, drafts: pending } : draft));
    } catch { /* Storage can be full or blocked. */ }
}
