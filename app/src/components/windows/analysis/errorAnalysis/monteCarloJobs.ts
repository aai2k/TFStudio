import { setWindowProgress, windowProgressOf } from '../../windowProgress.js';
import { createWindowCopyResource, type CopyId } from '../../windowSession.js';
import type { MonteCarloProgress, RunResult } from './monteCarloTypes.js';

type JobHandle = { stop: () => void };
export type SamplingHandle = JobHandle & { designId: string; onBackgroundSamples?: (result: RunResult) => void };
type ViewTarget = { snapshot: RunResult['snapshot']; key: string };
type ViewStatus = ViewTarget & { progress: MonteCarloProgress | null; error: string | null };
type JobState = {
    sampling: boolean;
    progress: MonteCarloProgress;
    error: string | null;
    viewStatus: ViewStatus | null;
};

function createJobs(copyId: CopyId) {
    let state: JobState = { sampling: false, progress: { i: 0, total: 0 }, error: null, viewStatus: null };
    const listeners = new Set<() => void>();
    const runRef: { current: SamplingHandle | null } = { current: null };
    const viewRef: { current: (ViewTarget & JobHandle) | null } = { current: null };
    const patch = (update: Partial<JobState>) => {
        state = { ...state, ...update };
        const progress = state.sampling ? state.progress : state.viewStatus?.progress;
        setWindowProgress(copyId, windowProgressOf(!!progress, progress && { done: progress.i, total: progress.total }));
        for (const listen of listeners) listen();
    };
    const cancelView = () => {
        const view = viewRef.current;
        if (!view) return;
        viewRef.current = null;
        view.stop();
        patch({ viewStatus: null });
    };
    return {
        runRef, viewRef, patch, cancelView,
        getSnapshot: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        evictDesign(id: string | number) {
            const run = runRef.current;
            if (run?.designId === id) {
                runRef.current = null;
                run.stop();
                patch({ sampling: false, progress: { i: 0, total: 0 }, error: null });
            }
            if (viewRef.current?.snapshot.design.id === id) cancelView();
        },
        dispose() {
            const run = runRef.current;
            const view = viewRef.current;
            runRef.current = null;
            viewRef.current = null;
            run?.stop();
            view?.stop();
            setWindowProgress(copyId, null);
        },
    };
}

export type MonteCarloJobs = ReturnType<typeof createJobs>;
export const monteCarloJobs = createWindowCopyResource(
    createJobs, jobs => jobs.dispose(), (jobs, id) => jobs.evictDesign(id),
);
