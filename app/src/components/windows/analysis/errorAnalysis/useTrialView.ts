import { errorAnalysisSession } from './sessionState.js';
import { startMonteCarloView } from './monteCarloRun.js';
import { monteCarloManualRange, monteCarloViewEnvironment, monteCarloViewKey, monteCarloViewPayload } from './viewModel.js';
import type { CopyId } from '../../windowSession.js';
import { useWindowVisible } from '../../windowVisibility.js';
import type { MonteCarloJobs } from './monteCarloJobs.js';
import type { CompletedMonteCarloView, MonteCarloProgress, MonteCarloView, MonteCarloViewSpread, RunResult } from './monteCarloTypes.js';

declare const React: typeof import('react');
const { useEffect } = React;

type Snapshot = RunResult['snapshot'];
type ViewResult = Pick<CompletedMonteCarloView, 'key' | 'view' | 'environment' | 'spread'>;

// Results exist for this app session. A sequence orders simultaneous completions across window copies.
let completionOrder = 0;

export function storeView(snapshot: Snapshot, copyId: CopyId, entry: ViewResult | CompletedMonteCarloView) {
    const stored = errorAnalysisSession.peek(snapshot.design, copyId);
    if (stored.result?.snapshot !== snapshot) return;
    const { corridorSigma, showEnvelope, result } = stored;
    const completed = result.viewResults || [];
    const yRange = monteCarloManualRange(entry.view, stored);
    const controls = { corridorSigma, showEnvelope, yRange };
    let viewResults: CompletedMonteCarloView[];
    if ('resultId' in entry) {
        const sameRange = entry.yRange?.[0] === yRange?.[0] && entry.yRange?.[1] === yRange?.[1];
        if (entry.corridorSigma === corridorSigma && entry.showEnvelope === showEnvelope && sameRange) return;
        if (!completed.includes(entry)) return;
        viewResults = completed.map(view => view === entry ? { ...view, ...controls } : view);
    } else {
        const view = { ...entry, ...controls, resultId: crypto.randomUUID(), completionOrder: ++completionOrder };
        viewResults = [...completed.filter(previous => previous.key !== entry.key), view];
    }
    errorAnalysisSession.write(snapshot.design, { result: { ...result, viewResults } }, copyId);
}

type ViewRequest = { key: string; environmentId: string; view: MonteCarloView; copyId: CopyId; threads: string };

function followVisibleView(jobs: MonteCarloJobs, request: ViewRequest, pending: RunResult | null, designId: string | undefined, enabled: boolean) {
    const sampling = jobs.runRef.current;
    if (sampling) sampling.onBackgroundSamples = undefined;
    const current = jobs.viewRef.current;
    if (!pending) jobs.cancelView();
    else if (current?.snapshot !== pending.snapshot || current.key !== request.key) projectView(jobs, pending, request);

    // If sampling finishes after this tab hides or unmounts, evaluate its last visible selection.
    return () => {
        const run = jobs.runRef.current;
        if (run && enabled && run.designId === designId) {
            run.onBackgroundSamples = samples => projectView(jobs, samples, request);
        }
    };
}

function projectView(jobs: MonteCarloJobs, result: RunResult, { key, environmentId, view, copyId, threads }: ViewRequest) {
    const { snapshot, trials: records } = result;
    if (errorAnalysisSession.peek(snapshot.design, copyId).result?.snapshot !== snapshot) return;
    const environment = monteCarloViewEnvironment(snapshot, environmentId);
    if (!environment || !records?.length) return;
    jobs.cancelView();
    const report = (progress: MonteCarloProgress | null, error: string | null = null) => {
        if (jobs.viewRef.current === control) jobs.patch({ viewStatus: { snapshot, key, progress, error } });
    };
    const payload = monteCarloViewPayload(snapshot, view, environmentId);
    const job = startMonteCarloView({
        ...payload, options: { ...payload.options, threads: threads === 'auto' ? undefined : Number(threads) }, records,
    }, value => report(value as MonteCarloProgress));
    const control = { snapshot, key, stop: job.stop };
    jobs.viewRef.current = control;
    report({ i: 0, total: records.length });
    void job.done.then(data => {
        if (jobs.viewRef.current !== control) return;
        if (data) storeView(snapshot, copyId, { key, view, environment, spread: data as MonteCarloViewSpread });
        report(null);
    }).catch(reason => {
        report(null, (reason as Error).message || String(reason));
    });
}

type TrialViewOptions = {
    designId: string | undefined;
    threads: string;
    result: RunResult | null;
    view: MonteCarloView;
    environmentId: string;
    enabled: boolean;
    copyId: CopyId;
    jobs: MonteCarloJobs;
    jobState: ReturnType<MonteCarloJobs['getSnapshot']>;
};

export function useTrialView({ designId, result, view, environmentId, enabled, copyId, jobs, jobState, threads }: TrialViewOptions) {
    const visible = useWindowVisible();
    const snapshot = result?.snapshot;
    const records = result?.trials;
    const key = monteCarloViewKey(view, environmentId);
    const selectedView = result?.viewResults?.find(entry => entry.key === key);
    const { sampling, viewStatus } = jobState;

    const unavailableEnvironment = snapshot?.environments?.unavailable?.find(entry => entry.id === environmentId)?.reason;
    const recorded = snapshot && monteCarloViewEnvironment(snapshot, environmentId);
    const canEvaluate = enabled && !!records?.length && !!recorded;
    const shouldProject = canEvaluate && !selectedView && !sampling;
    const request = { key, environmentId, view, copyId, threads };
    useEffect(() => {
        if (visible) return followVisibleView(jobs, request, shouldProject ? result : null, designId, enabled);
        // The serialized key covers every input to the view, including the environment.
    }, [visible, designId, key, snapshot, records, enabled, shouldProject, copyId, jobs, threads]); // eslint-disable-line react-hooks/exhaustive-deps

    return {
        selectedView,
        status: viewStatus?.key === key && viewStatus.snapshot === snapshot ? viewStatus : null,
        environmentNotRecorded: !!snapshot && !recorded,
        unavailableEnvironment, canEvaluate,
        retry: () => {
            if (shouldProject && result) projectView(jobs, result, request);
        },
    };
}
