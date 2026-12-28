import { useCallback, useEffect, type RefObject } from 'react';
import type { SavedDesign, SavedLayer, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import { activeBaseline, openRunBlock, type Baseline, type Run } from './runBlocks.js';
import type { synthesisRows } from './synthesisMath.js';

export type RunContext = {
    designRef: RefObject<SavedDesign>;
    baseDesignRef: RefObject<SavedDesign | null>;
    operandsRef: RefObject<SavedMeritOperand[]>;
    checkpointRef: RefObject<(() => void) | null>;
    runsRef: RefObject<Run<SavedLayer>[]>;
    savedDesignRef: RefObject<Baseline<SavedLayer> | null>;
    runOpenRef: RefObject<boolean>;
    genCountRef: RefObject<number>;
    setCanReset: (enabled: boolean) => void;
    reconcileBaseWithEdits: () => void;
    stopOpt: (message: string) => void;
    runningRef: RefObject<boolean>;
    activeRunRef: RefObject<object | null>;
    abortRef: RefObject<AbortController | null>;
    setStatusMsg: (message: string) => void;
    stopIfEdited: () => void;
};

// A committed edit takes priority over both in-flight previews and a pending
// final answer. Check during rendering and again on events that beat the render.
export function useStopOnEdit(getRevision: () => number, base: RefObject<number>,
    active: RefObject<object | null>, stop: (message: string) => void) {
    const revision = getRevision?.() ?? 0;
    const stopIfEdited = useCallback(() => {
        if (active.current && (getRevision?.() ?? 0) !== base.current) stop('');
    }, [getRevision, base, active, stop]);
    useEffect(stopIfEdited, [revision, stopIfEdited]);
    return stopIfEdited;
}

// Reserve the window and expose Stop while the backend validates the request.
// Only a confirmed start sets runningRef and opens an undo block, so stopping a
// pending request cannot restore layers from an earlier run.
function reserveRun(ctx: RunContext, setBusy: (busy: boolean) => void) {
    const controller = new AbortController();
    ctx.activeRunRef.current = controller;
    ctx.abortRef.current = controller;
    ctx.setStatusMsg('');
    setBusy(true);
    const isCurrent = () => {
        if (ctx.activeRunRef.current !== controller) return false;
        ctx.stopIfEdited();
        return ctx.activeRunRef.current === controller;
    };
    const release = () => {
        if (!isCurrent()) return;
        ctx.activeRunRef.current = null;
        ctx.abortRef.current = null;
        ctx.runningRef.current = false;
        setBusy(false);
    };
    function whenCurrent<Args extends unknown[]>(callback: (...args: Args) => void) {
        return (...args: Args) => { if (isCurrent()) callback(...args); };
    }
    return { signal: controller.signal, isCurrent, whenCurrent, release };
}

// A Stop leaves the block open. Resuming it keeps the original Reset baseline
// and generation count, with one undo checkpoint for the whole block.
function openBlock(ctx: RunContext, design: SavedDesign, onNewBlock?: () => void) {
    if (ctx.runOpenRef.current) return;
    ctx.checkpointRef.current?.();
    ctx.runsRef.current = openRunBlock(ctx.runsRef.current, ctx.designRef.current);
    ctx.savedDesignRef.current = activeBaseline(ctx.runsRef.current);
    ctx.baseDesignRef.current = design;
    ctx.genCountRef.current = 0;
    onNewBlock?.();
    ctx.runOpenRef.current = true;
    ctx.setCanReset(true);
}

type WindowOptions = {
    name: string;
    setBusy: (busy: boolean) => void;
    onNewBlock?: () => void;
    onStart?: () => void;
};

function prepareRun(ctx: RunContext, pending: ReturnType<typeof reserveRun>, options: WindowOptions) {
    ctx.reconcileBaseWithEdits();
    const design = ctx.baseDesignRef.current || ctx.designRef.current;
    let started = false;
    const onStart = pending.whenCurrent(() => {
        started = true;
        openBlock(ctx, design, options.onNewBlock);
        ctx.runningRef.current = true;
        options.onStart?.();
    });
    const fail = (message: string) => {
        if (started) ctx.stopOpt(message); else ctx.setStatusMsg(message);
    };
    return {
        design: design as SavedDesign & NonNullable<Parameters<typeof synthesisRows>[0]>,
        operands: (ctx.operandsRef.current || []) as Parameters<typeof synthesisRows>[1],
        signal: pending.signal, whenCurrent: pending.whenCurrent, onStart, fail, clock: { last: 0 },
    };
}

export type WindowRun = ReturnType<typeof prepareRun>;

// Stop, Reset, edits and design switches invalidate all callbacks, including
// the final answer and any error arriving after another run has started.
export function startRun(ctx: RunContext, options: WindowOptions, launch: (run: WindowRun) => Promise<void>) {
    if (ctx.activeRunRef.current) return Promise.resolve();
    const pending = reserveRun(ctx, options.setBusy);
    const run = prepareRun(ctx, pending, options);
    let promise;
    try {
        promise = launch(run);
    } catch (err) {
        promise = Promise.reject(err);
    }
    return promise.catch(err => {
        console.error(`[${options.name}] the run failed:`, err);
        if (pending.isCurrent()) run.fail(String(err?.message || err));
    }).finally(pending.release);
}
