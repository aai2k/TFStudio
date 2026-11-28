/**
 * The run a characterization is.
 *
 * The extraction runs in the backend on a thread of its own (crate tf-nk). On a
 * spectroscopic ellipsometer's own grid it takes seconds; here the window stays
 * alive while it works, hears each stage it reaches, and can stop it.
 *
 * Only the run the ref still points at is allowed to report. A run that was
 * stopped or replaced keeps arriving for a while, and its progress and result
 * belong to a question nobody is asking any more.
 */

import {
    onCharacterization, startCharacterization as startRun, stopCharacterization as stopRun,
} from '../../../../backend/index.ts';
import { designWithPool } from '../../../../utils/synthesis/poolRequest.js';
import { characterizationRequest } from './model.js';
import type { CharacterizationEvent } from '../../../../backend/types/CharacterizationEvent.js';
import type { CharacterizationRequest } from '../../../../backend/types/CharacterizationRequest.js';

export type Handle = { run: number | null; queued: CharacterizationEvent[]; unlisten: (() => void) | null; done: boolean };
type Context = { design: object | null; settings: object; signature: string; stop: () => void; setRunning: (value: boolean) => void; setProgress: (value: { stage: string; done?: number; total?: number } | null) => void; setStartedAt: (value: number) => void; workerRef: { current: Handle | null }; patchRunState: (state: { result: unknown; ranWith: string }) => void };
type Prepared = { error: string; materialIds?: string[] } | { measurementMode: string; request: Omit<CharacterizationRequest, 'design'> };

const failure = (message: string | null) => ({ error: 'failed', message });

/** The design with the definitions of the witness's materials, which the backend reads. */
function designFor(design: object | null, sample: CharacterizationRequest['sample']) {
    return designWithPool(design || {}, [sample.incident, sample.substrate, sample.exit]
        .map(id => ({ id })));
}

/** A stage of the run as the window shows it: `{ stage, done, total }`, the counts where told. */
function progressOf(event: Extract<CharacterizationEvent, { kind: 'progress' }>) {
    return {
        stage: event.stage,
        ...(event.done == null ? {} : { done: event.done }),
        ...(event.total == null ? {} : { total: event.total }),
    };
}

/**
 * Start an extraction.
 *
 * A request the settings cannot produce is reported as the run's own result,
 * without a run, so the window says what is missing rather than spinning.
 */
export function startCharacterization(ctx: Context) {
    const prepared = characterizationRequest(ctx.design, ctx.settings) as Prepared;
    if ('error' in prepared && prepared.error) {
        ctx.patchRunState({ result: prepared, ranWith: ctx.signature });
        return;
    }
    const ready = prepared as Extract<Prepared, { request: unknown }>;
    startPreparedCharacterization(ctx, ready);
}

export function startPreparedCharacterization(
    ctx: Omit<Context, 'design' | 'settings'> & { design: object | null },
    ready: Extract<Prepared, { request: unknown }>,
) {
    ctx.stop();
    ctx.setRunning(true);
    ctx.setProgress(null);
    ctx.setStartedAt(Date.now());

    const handle: Handle = { run: null, queued: [], unlisten: null, done: false };
    ctx.workerRef.current = handle;
    const finish = (result: unknown) => {
        if (ctx.workerRef.current !== handle) return;
        ctx.workerRef.current = null;
        handle.done = true;
        handle.unlisten?.();
        const answer = result as Record<string, unknown>;
        ctx.patchRunState({
            result: answer.error ? answer : { ...answer, measurementMode: ready.measurementMode },
            ranWith: ctx.signature,
        });
        ctx.setRunning(false);
    };
    const route = (event: CharacterizationEvent) => {
        if (ctx.workerRef.current !== handle) return;
        if (event.kind === 'progress') ctx.setProgress(progressOf(event));
        else if (event.kind === 'finished' && event.end === 'done') finish(event.result);
        else if (event.kind === 'finished' && event.end === 'stopped') finish({ error: 'stopped' });
        else if (event.kind === 'finished' && event.end === 'failed') {
            console.error('[Characterization]', event.error);
            finish(failure(event.error));
        }
    };
    // The run's number comes back after it has started, and its first messages
    // can come before that: they wait for it.
    onCharacterization((event) => {
        if (handle.run === null) handle.queued.push(event);
        else if (event.run === handle.run) route(event);
    }).then((unlisten) => {
        if (handle.done) {
            unlisten();
            return null;
        }
        handle.unlisten = unlisten;
        return startRun({ design: designFor(ctx.design, ready.request.sample), ...ready.request });
    }).then((run) => {
        if (run == null) return;
        handle.run = run;
        // Stopped before its number came back: it is stopped now.
        if (handle.done) {
            stopRun(run);
            return;
        }
        handle.queued.filter(event => event.run === run).forEach(route);
        handle.queued = [];
    }).catch((caught) => {
        console.error('[Characterization]', caught);
        finish(failure((caught as { message?: string } | null)?.message || String(caught)));
    });
}

/** Stop the running extraction, if there is one, and leave the window idle. */
export function stopCharacterization(workerRef: { current: Handle | null }, setRunning: (value: boolean) => void) {
    const handle = workerRef.current;
    if (handle) {
        workerRef.current = null;
        handle.done = true;
        handle.unlisten?.();
        if (handle.run != null) stopRun(handle.run);
    }
    setRunning(false);
}
