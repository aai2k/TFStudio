import { evaluateOnAnalysisWorker } from './useAnalysisEvaluation.js';

declare const React: typeof import('react');
const { useEffect, useRef, useState } = React;
type Progress = { done: number; total: number };
type Active = { id: string; stopped: boolean; operation: string };
type State<Result> = { result: Result | null; progress: Progress | null; error: string };

function requestStop(run: Active) {
    run.stopped = true;
    void evaluateOnAnalysisWorker(`${run.operation}Stop`, { runId: run.id }).catch(() => {});
}

function watch(run: Active, live: () => boolean, update: (progress: Progress) => void) {
    const poll = () => {
        // Stop can arrive while the blocking worker still waits to register.
        if (run.stopped) { requestStop(run); return; }
        void evaluateOnAnalysisWorker(`${run.operation}Progress`, { runId: run.id }).then(result => {
            if (result && live()) update(result as Progress);
        }).catch(() => {});
    };
    return setInterval(poll, 100);
}

export function useAnalysisJob<Result extends { stopped?: boolean }>(operation: string) {
    const [state, setState] = useState<State<Result>>({ result: null, progress: null, error: '' });
    const active = useRef<Active | null>(null);
    const stop = () => { if (active.current) requestStop(active.current); };
    useEffect(() => () => {
        stop();
        active.current = null;
    }, []);

    const start = async (payload: Record<string, unknown>, total = 0) => {
        if (active.current) return;
        const run = { id: crypto.randomUUID(), stopped: false, operation };
        active.current = run;
        const live = () => active.current === run && !run.stopped;
        setState({ result: null, error: '', progress: { done: 0, total } });
        const timer = watch(run, live, progress => setState(previous => ({ ...previous, progress })));
        try {
            const result = await evaluateOnAnalysisWorker(`${operation}Run`, { ...payload, runId: run.id }) as Result;
            if (live() && !result.stopped) setState(previous => ({ ...previous, result }));
        } catch (failure) {
            if (live()) setState(previous => ({ ...previous, error: String(failure) }));
        } finally {
            clearInterval(timer);
            if (active.current === run) {
                active.current = null;
                setState(previous => ({ ...previous, progress: null }));
            }
        }
    };
    return { ...state, busy: Boolean(state.progress), start, stop,
        clear: () => setState(previous => ({ ...previous, result: null, error: '' })) };
}
