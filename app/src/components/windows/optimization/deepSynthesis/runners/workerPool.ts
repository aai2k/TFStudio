import { createRunState } from './runState.js';
import { runLoop } from './loop.js';
import type { RunContext } from './runState.js';

type RunStartPatch = { running: boolean; phase: null; step: number; round: number; rounds: number; parts: null; startInfo: null; statusMsg: string };
type Context = Parameters<typeof runLoop>[0] & RunContext & { publish: (patch: RunStartPatch | { canReset?: boolean; statusMsg?: string }) => void };

// Start a run on the window's context (runners/lifecycle.js). The run itself is the backend's
// (runWorker.js). Resolves when the run has ended and its result is written; a run that cannot start
// leaves its reason in the status line.
export function runDeepSynthesisWorker(ctx: Context) {
    if (ctx.runningRef.current || ctx.runWorkerRef.current) return undefined;
    const S = createRunState(ctx);
    if (!S) return undefined;
    ctx.poolRef.current = null;
    ctx.runningRef.current = true;
    ctx.publish({
        running: true, phase: null, step: 0, round: 0, rounds: 0,
        parts: null, startInfo: null, statusMsg: '',
    });
    return runLoop(ctx, S as unknown as Parameters<typeof runLoop>[1]);
}
