import { useCallback, useEffect, type RefObject } from 'react';

export type RunContext = {
    runningRef: { current: boolean };
    activeRunRef: { current: object | null };
    abortRef: { current: AbortController | null };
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
export function reserveRun(ctx: RunContext, setBusy: (busy: boolean) => void) {
    if (ctx.activeRunRef.current) return null;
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
    return { signal: controller.signal, isCurrent, release };
}
