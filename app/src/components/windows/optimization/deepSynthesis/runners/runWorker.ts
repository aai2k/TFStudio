// The run on the backend (`start_deep`): it reports its phases, gradual evolution steps, search rounds
// and every new best design as `synthesis` events, which become rows and trend points, and a Stop
// ends it at its next batch of jobs with the best design within the layer cap so far.

import { onSynthesis, startDeep, stopSynthesis } from '../../../../../backend/index.ts';
import { designWithPool } from '../../../../../utils/synthesis/poolRequest.js';
import { isCurrentRun } from './lifecycle.js';
import { handleEvent } from './events.js';
import { openBlock } from './runState.js';
import type { RunContext } from './runState.js';
import { eventOf, heldOf, resultOf } from './workerEvents.js';
import type { DeepLayerView, DeepRunRequest, SynthesisEvent } from '../../../../../backend/index.js';
import type { SavedDesign } from '../../../../../utils/io/newDesign.js';
import type { RecordContext, RecordState } from './record.js';

type Handle = { stop: () => void; leave: () => void };
type State = RecordState & { curDes: SavedDesign; pool: { id: string }[]; rows: unknown; cfg: { dMin: number; dMax: number; maxLayers: number }; seed: number; threads: number; runId: number; parts: unknown; bestLayers: DeepLayerView[] | null; bestMf: number; phase: string | null; steps: number; run: { best: ReturnType<typeof heldOf> }; handle: Handle };
type Context = RecordContext & RunContext & { runningRef: { current: boolean }; runWorkerRef: { current: Handle | null }; hist: RunContext['hist'] & { parts: unknown }; td: RunContext['td'] & { phaseStatus: Record<string, string> }; publish: (patch: { parts?: unknown; rounds?: number; phase?: string; statusMsg?: string; step?: number; round?: number; mf?: number; layerCount?: number; canReset?: boolean }) => void };
type StepEvent = Extract<SynthesisEvent, { kind: 'deepStep' }>;
type Outcome = { result: ReturnType<typeof resultOf>; failure?: Error } | null;

// The backend's request for a run.
function requestFor(S: State): DeepRunRequest {
    return {
        design: designWithPool(S.curDes, S.pool),
        operands: S.rows,
        pool: S.pool.map(entry => entry.id),
        minThicknessNm: S.cfg.dMin,
        maxThicknessNm: Number.isFinite(S.cfg.dMax) ? S.cfg.dMax : null,
        maxLayers: S.cfg.maxLayers,
        seed: S.seed,
        threads: S.threads,
    };
}

// What the end of the run says, as the window reads it: the best design within the cap (layers null
// and an infinite merit when there is none), the parts of the method the run used, how the start was
// made and what the search did.
// The run is this window's and no Stop has come.
const live = (ctx: Context, S: State) => ctx.runningRef.current && isCurrentRun(ctx, S);

// A step of a run that is under way.
function onStep(ctx: Context, S: State, event: StepEvent) {
    if (!isCurrentRun(ctx, S)) return;
    const { step } = event;
    if (step.kind === 'started') {
        openBlock(ctx, S);
        S.parts = step.parts;
        ctx.hist.parts = step.parts;
        ctx.publish({ parts: step.parts, rounds: step.rounds });
        return;
    }
    if (step.kind === 'regrid') {
        if (S.bestLayers && Number.isFinite(step.bestMf)) S.bestMf = step.bestMf!;
        return;
    }
    const mapped = eventOf(step);
    if (!mapped) return;
    S.run.best = heldOf(event.runBest);
    if (live(ctx, S)) handleEvent(ctx, S, mapped);
}

/**
 * Resolves to { result } when the run ends, { result: null, failure } when it fails, and null when
 * the window leaves it (lifecycle.js). A run the backend refuses before it starts (a design or a
 * setting it cannot take) fails with the reason.
 */
export async function runOnWorker(ctx: Context, S: State) {
    S.run = { best: null };
    let run: number | null = null;
    let stopAsked = false;
    const queued: SynthesisEvent[] = [];
    let finish: (outcome: Outcome) => void = () => {};
    const done = new Promise<Outcome>((resolve) => { finish = resolve; });
    const end = (outcome: Outcome) => finish(outcome);
    S.handle = {
        stop: () => {
            stopAsked = true;
            if (run !== null) stopSynthesis(run);
        },
        leave: () => {
            stopAsked = true;
            if (run !== null) stopSynthesis(run);
            end(null);
        },
    };
    ctx.runWorkerRef.current = S.handle;
    const handle = (event: SynthesisEvent) => {
        if (event.kind === 'deepStep') onStep(ctx, S, event);
        else if (event.kind === 'deepFinished') end({ result: resultOf(event) });
        else if (event.kind === 'finished') end({ result: null, failure: new Error(event.error || event.end) });
    };
    // The run's number comes back after it has started, and its first messages can come before that:
    // they wait for it.
    const stopListening = await onSynthesis((event) => {
        if (run === null) queued.push(event);
        else if (event.run === run) handle(event);
    });
    try {
        try {
            run = await startDeep(requestFor(S));
        } catch (failure) {
            return { result: null, failure: new Error(String((failure as { message?: unknown } | null)?.message ?? failure)) };
        }
        if (stopAsked) stopSynthesis(run);
        queued.filter(event => event.run === run).forEach(handle);
        const outcome = await done;
        return outcome;
    } finally {
        stopListening();
        if (ctx.runWorkerRef.current === S.handle) ctx.runWorkerRef.current = null;
    }
}
