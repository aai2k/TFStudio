import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { SavedDesign } from '../utils/io/newDesign.js';

export type ScriptLanguage = 'javascript' | 'python';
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
        invoke<ScriptAnswer>('script_console_run', { runId, request }),
    stopScript: (runId: string) => invoke<boolean>('script_console_stop', { runId }),
    onScriptOutput: (callback: (output: ScriptOutput) => void) =>
        listen<ScriptOutput>('script-console-output', ({ payload }) => callback(payload)),
    openScriptFile: () => invoke<FileAnswer<{ text: string; fileName: string; filePath: string }>>('script_console_open'),
    saveScriptFile: (text: string, suggestedName: string, language: ScriptLanguage) =>
        invoke<FileAnswer<{ filePath: string }>>('script_console_save', { text, suggestedName, language }),
    findPython: (setPath?: string) => invoke<PythonProbe>('script_console_find_python', { setPath: setPath ?? null }),
    choosePythonFile: () => invoke<{ path?: string; canceled?: boolean }>('script_console_choose_python'),
};
