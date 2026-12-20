import { createWindowSession } from '../../windowSession.js';
import { LANGUAGES, languageOfFile } from './scriptLanguage.js';
import type { OutputLine, ScriptLanguage } from '../../../../backend/scriptConsole.js';

type Draft = { text: string; fileName: string; filePath: string; fileText: string; language: ScriptLanguage };
export type ScriptSession = Draft & { output: OutputLine[]; outputHidden: number; errorLine: number; splitSizes: number[] };

export const scriptConsoleSession = createWindowSession<ScriptSession>({
    text: '', fileName: '', filePath: '', fileText: '', language: LANGUAGES[0],
    output: [], outputHidden: 0, errorLine: 0, splitSizes: [60, 40],
});

const LAST_SCRIPT_KEY = 'tfstudio-script-console-v1';

export function loadLastScript(): Draft | null {
    try {
        const last = JSON.parse(localStorage.getItem(LAST_SCRIPT_KEY) ?? 'null');
        if (typeof last?.text !== 'string') return null;
        const fileName = String(last.fileName || '');
        if (!last.text && !fileName && !last.fileText) return null;
        return {
            text: last.text, fileName, filePath: String(last.filePath || ''), fileText: String(last.fileText || ''),
            language: last.language === 'python' || last.language === 'javascript'
                ? last.language : languageOfFile(fileName, LANGUAGES[0]),
        };
    } catch {
        return null;
    }
}

export function saveLastScript({ text, fileName, filePath, fileText, language }: Draft) {
    try {
        localStorage.setItem(LAST_SCRIPT_KEY, JSON.stringify({ text, fileName, filePath, fileText, language }));
    } catch { /* Storage can be full or blocked. */ }
}
