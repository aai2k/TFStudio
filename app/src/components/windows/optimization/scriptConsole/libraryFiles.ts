import type { LibraryScript, ScriptLanguage } from '../../../../backend/scriptConsole.js';
import type en from '../../../../constants/locales/en.js';
import type { InputDialog } from '../../../dialogs/InputDialog.js';
import { uniqueDesignName } from '../../../../utils/io/designNaming.js';
import { languageOfFile, withExtension } from './scriptLanguage.js';
import { errorText } from './useScriptRun.js';

type Words = typeof en.scriptConsole.library;

export function scriptPath(folder: string, fileName: string) {
    const separator = folder.includes('\\') ? '\\' : '/';
    return folder + separator + fileName;
}

export function samePath(a: string, b: string | null) {
    if (!b) return false;
    if (!/^(?:[a-z]:[\\/]|\\\\)/i.test(a)) return a === b;
    const windowsPath = (path: string) => path.replaceAll('\\', '/').toLowerCase();
    return windowsPath(a) === windowsPath(b);
}

export function libraryError(words: Words, error: unknown) {
    const reason = errorText(error);
    switch (reason) {
        case 'exists':
        case 'invalidName':
        case 'changed':
        case 'missing':
        case 'unavailable': return words[reason];
        default: return words.err(reason);
    }
}

export function fileDraft({ fileName, filePath, text }: LibraryScript, origin: 'file' | 'mine', fallback: ScriptLanguage) {
    return { fileName, filePath, text, fileText: text, origin, language: languageOfFile(fileName, fallback) };
}

export function scriptName(value: string, language: ScriptLanguage, allowLanguageChange = false) {
    const name = value.trim();
    if (!name || /[\\/:*?"<>|\x00-\x1f]/.test(name) || /^\.(js|py)$/i.test(name)) return null;
    if (!allowLanguageChange && languageOfFile(name, language) !== language) return null;
    return /\.(js|py)$/i.test(name) ? name : withExtension(name, language);
}

export function renamedFile(original: string, value: string) {
    return scriptName(value, languageOfFile(original, 'python'));
}

export function duplicateName(name: string, names: string[], label: typeof en.explorer.duplicateName) {
    const dot = name.lastIndexOf('.');
    const base = label(name.slice(0, dot));
    const ext = name.slice(dot);
    return uniqueDesignName(base + ext, names, (_, index) => base + ' ' + index + ext);
}

export type ShowDialog = (dialog: Parameters<typeof InputDialog>[0]['inputDialog']) => void;
