import type { ScriptAnswer, ScriptFile, ScriptOutput } from '../../src/backend/scriptConsole.js';
import type { SavedDesign } from '../../src/utils/io/newDesign.js';

export function runWorker(runId: string, request: ScriptFile & { design: SavedDesign | null }): Promise<ScriptAnswer>;
export function stopWorker(runId: string): Promise<boolean> | undefined;
export function watchWorkerOutput(callback: (output: ScriptOutput) => void): () => void;
