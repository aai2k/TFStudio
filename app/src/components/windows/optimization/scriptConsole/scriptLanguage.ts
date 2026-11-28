/**
 * A script's language follows the extension of the file it was opened from
 * and the picker in the console. Save suggests a file of that language.
 */

import type en from '../../../../constants/locales/en.js';
import type { PythonProbe, ScriptLanguage } from '../../../../backend/scriptConsole.js';

export const LANGUAGES = ['javascript', 'python'] as const;

const EXTENSIONS: Record<ScriptLanguage, string> = { javascript: '.js', python: '.py' };

/** The language of a file named `fileName`, or `fallback` for one whose extension is neither's. */
export function languageOfFile(fileName: string | null | undefined, fallback: ScriptLanguage): ScriptLanguage {
    const name = String(fileName || '').toLowerCase();
    return LANGUAGES.find(language => name.endsWith(EXTENSIONS[language]!)) || fallback;
}

/** `name`, a file's name or path, with the extension of `language` in place of a .js or .py one; script.js or script.py for none. */
export function withExtension(name: string | null | undefined, language: ScriptLanguage) {
    const base = String(name || '').replace(/\.(js|py)$/i, '');
    return `${base || 'script'}${EXTENSIONS[language]}`;
}

/**
 * What the console and Preferences > Automation say of the Python a Python
 * script runs in, from what the main process found (findPython): { type,
 * text }, type 'success' for a Python found and 'error' for one missing.
 */
export function pythonStatus(z: typeof en.scriptConsole, answer: PythonProbe | null | undefined) {
    if (answer?.found) return { type: 'success', text: z.python.found(answer.found.version, answer.found.path) };
    const missing = answer?.missing || { reason: 'none' };
    if (missing.reason === 'old') return { type: 'error', text: z.python.old(missing.version, missing.path) };
    if (missing.reason === 'setPath') return { type: 'error', text: z.python.setPath(missing.path) };
    return { type: 'error', text: z.python.none };
}
