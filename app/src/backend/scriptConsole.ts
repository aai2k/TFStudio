import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { runWorker, stopWorker, watchWorkerOutput } from '../../scripts/webview-console/host.mjs';
import type { SavedDesign } from '../utils/io/newDesign.js';

export type ScriptLanguage = 'javascript' | 'python';
export type LibraryScript = { text: string; fileName: string; filePath: string };
export type ScriptFile = { text: string; fileName: string; filePath: string | null; language: ScriptLanguage };
export type OutputLine = string | { text: string; cut: number };
export type ScriptOutput = { runId: string; lines: OutputLine[]; dropped: number };
export type PythonProbe = {
    found?: { version: string; path: string } | null;
    missing?: { reason: string; version?: string; path?: string } | null;
};
export type ScriptAnswer =
    | { state: 'done'; design?: SavedDesign | null; invalid?: string }
    | { state: 'error'; text: string; line?: number | null }
    | { state: 'stopped' | 'refused' | 'unavailable' }
    | { state: 'noPython'; missing: PythonProbe['missing'] }
    | { state: 'noFolder'; folder: string };

type FileAnswer<T> = ({ success: true } & T) | { success: false; canceled?: boolean; error?: string };

export const scriptConsoleApi = {
    runScript: (runId: string, request: ScriptFile & { design: SavedDesign | null }) =>
        request.language === 'javascript' ? runWorker(runId, request)
            : invoke<ScriptAnswer>('script_console_run', { runId, request }),
    stopScript: (runId: string) => stopWorker(runId) ?? invoke<boolean>('script_console_stop', { runId }),
    async onScriptOutput(callback: (output: ScriptOutput) => void) {
        const unlisten = await listen<ScriptOutput>('script-console-output', ({ payload }) => callback(payload));
        const unwatch = watchWorkerOutput(callback);
        return () => { unwatch(); unlisten(); };
    },
    openScriptFile: (copyId: string) => invoke<FileAnswer<LibraryScript>>('script_console_open', { copyId }),
    saveScriptFile: (text: string, suggestedName: string, language: ScriptLanguage, copyId: string) =>
        invoke<FileAnswer<{ filePath: string }>>('script_console_save', { request: { text, suggestedName, language, copyId } }),
    updateScriptFile: (text: string, filePath: string, language: ScriptLanguage, expectedText: string, copyId: string) =>
        invoke<FileAnswer<{ filePath: string }>>('script_console_save', {
            request: { text, suggestedName: filePath, language, expectedText, copyId },
        }),
    listScripts: () => invoke<{ folder: string; files: string[] }>('script_console_library', { request: { action: 'list' } }),
    readScript: (name: string) => invoke<LibraryScript>('script_console_library', { request: { action: 'read', name } }),
    writeScript: (name: string, text: string, expectedText?: string) =>
        invoke<LibraryScript>('script_console_library', { request: { action: 'write', name, text, expectedText: expectedText ?? null } }),
    renameScript: (name: string, newName: string, expectedText: string) =>
        invoke<LibraryScript>('script_console_library', { request: { action: 'rename', name, newName, expectedText } }),
    deleteScript: (name: string, expectedText: string) =>
        invoke<void>('script_console_library', { request: { action: 'delete', name, expectedText } }),
    revealScript: (name: string) => invoke<void>('script_console_reveal', { name }),
    async revealScriptsFolder() {
        const answer = await invoke<{ success: boolean; error?: string }>('host_reveal_user_path', { key: 'scripts' });
        if (!answer.success) throw new Error(answer.error || 'unavailable');
    },
    findPython: (setPath?: string) => invoke<PythonProbe>('script_console_find_python', { setPath: setPath ?? null }),
    choosePythonFile: () => invoke<{ path?: string; canceled?: boolean }>('script_console_choose_python'),
};
