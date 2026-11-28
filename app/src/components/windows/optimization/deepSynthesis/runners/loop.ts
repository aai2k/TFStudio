import { saveHistory } from '../historyActions.js';
import { isCurrentRun } from './lifecycle.js';
import { recordBest } from './record.js';
import { runOnWorker } from './runWorker.js';
import type { RecordContext, RecordState } from './record.js';
import type { DeepLayerView } from '../../../../../backend/index.js';
type Result = { layers: DeepLayerView[] | null; mf: number; stopped: boolean; parts: unknown; start: unknown; error?: unknown };
type Outcome = { result: Result | null; failure?: Error; stoppedByUser: boolean; kept: boolean };
type Words = { statusStoppedEmpty: string; statusStopped: string; statusFailed: (message: string) => string; statusNoDesign: string; statusWorkerError: string; statusDone: (mf: number, count: number) => string; statusNoWorker: string };
type Context = Parameters<typeof runOnWorker>[0] & RecordContext & { poolRef: { current: { terminate: () => void } | null }; td: Parameters<typeof runOnWorker>[0]['td'] & Words; hist: RecordContext['hist'] & { parts: unknown; startInfo: unknown } };
type State = Parameters<typeof runOnWorker>[1] & RecordState & { workerPool?: { terminate: () => void } | null };

// The status a run ends on, first matching case. `kept` is whether this press
// recorded a design within the layer cap.
const END_MESSAGES: Array<[(outcome: Outcome) => unknown, (td: Words, outcome: Outcome) => string]> = [
    [({ stoppedByUser, kept }) => stoppedByUser && !kept, td => td.statusStoppedEmpty],
    [({ stoppedByUser }) => stoppedByUser, td => td.statusStopped],
    [({ failure }) => failure, (td, { failure }) => td.statusFailed(String(failure?.message || failure))],
    [({ result }) => !result || !Number.isFinite(result.mf), td => td.statusNoDesign],
    [({ result }) => result!.stopped, td => td.statusWorkerError],
    [() => true, (td, { result }) => td.statusDone(result!.mf, result!.layers!.length)],
];

function endMessage(td: Words, outcome: Outcome) {
    const [, message] = END_MESSAGES.find(([matches]) => matches(outcome))!;
    return message(td, outcome);
}

// A Stop leaves the run block open, so the next Run continues it; a run that
// ended on its own closes it.
function closeRun(ctx: Context, S: State, { result, stoppedByUser }: Pick<Outcome, 'result' | 'stoppedByUser'>) {
    ctx.runningRef.current = false;
    if (ctx.poolRef.current === S.workerPool) ctx.poolRef.current = null;
    Object.assign(ctx.hist, { runOpen: stoppedByUser, parts: result?.parts ?? S.parts, startInfo: result?.start ?? null });
}

// A job that failed in a worker comes back as result.error, with the run's
// best design; a Stop fails the jobs in flight on purpose, so it is not logged.
function logWorkerError(result: Result | null, stoppedByUser: boolean) {
    if (result?.error && !stoppedByUser) console.error('[DeepSynthesis] worker failed:', result.error);
}

// Write the run's result and its status.
function finish(ctx: Context, S: State, outcome: { result: Result | null; failure?: Error }) {
    try { S.workerPool?.terminate(); } catch (_) {}
    if (!isCurrentRun(ctx, S)) return;
    const { result } = outcome;
    const stoppedByUser = !ctx.runningRef.current;
    logWorkerError(result, stoppedByUser);
    if (result) recordBest(ctx, S, { layers: result.layers, mf: result.mf, kind: S.phase ?? 'refine' });
    closeRun(ctx, S, { result, stoppedByUser });
    ctx.publish({
        running: false, phase: null, parts: ctx.hist.parts, startInfo: ctx.hist.startInfo,
        statusMsg: endMessage(ctx.td, { ...outcome, stoppedByUser, kept: Number.isFinite(S.bestMf) }),
    });
    saveHistory(ctx);
}

// A run worker that never loaded refuses the run as a missing one does
// (runWorker.js buildRunWorker): no block was opened and the history is left
// as it was.
function refuse(ctx: Context, S: State) {
    try { S.workerPool?.terminate(); } catch (_) {}
    if (!isCurrentRun(ctx, S)) return;
    ctx.runningRef.current = false;
    if (ctx.poolRef.current === S.workerPool) ctx.poolRef.current = null;
    ctx.publish({ running: false, phase: null, statusMsg: ctx.td.statusNoWorker });
}

// The run on its worker (runWorker.js), then its ending. A left run resolves
// with no outcome and writes nothing.
export async function runLoop(ctx: Context, S: State) {
    const outcome = await runOnWorker(ctx, S);
    if ((outcome as (typeof outcome & { noWorker?: boolean }))?.noWorker) refuse(ctx, S);
    else finish(ctx, S, outcome ?? { result: null });
}
