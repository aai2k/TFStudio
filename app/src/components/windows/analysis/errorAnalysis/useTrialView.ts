import { errorAnalysisSession } from './sessionState.js';
import { startMonteCarloView } from './monteCarloRun.js';
import { monteCarloManualRange, monteCarloViewEnvironment, monteCarloViewKey, monteCarloViewPayload } from './viewModel.js';
import type { CopyId } from '../../windowSession.js';
import type { MonteCarloJobs, ViewTarget } from './monteCarloJobs.js';
import type { CompletedMonteCarloView, MonteCarloProgress, MonteCarloTrial, MonteCarloView, MonteCarloViewSpread, RunResult } from './monteCarloTypes.js';

declare const React: typeof import('react');
const { useEffect } = React;

type Snapshot = RunResult['snapshot'];
type ViewResult = Pick<CompletedMonteCarloView, 'key' | 'view' | 'environment' | 'spread'>;

export function storeView(snapshot: Snapshot, copyId: CopyId, entry: ViewResult | CompletedMonteCarloView) {
    const stored = errorAnalysisSession.read(snapshot.design, copyId);
    if (stored.result?.snapshot !== snapshot) return;
    const { corridorSigma, showEnvelope, result } = stored;
    const completed = result.viewResults || [];
    const last = completed.at(-1);
    const yRange = monteCarloManualRange(entry.view, stored);
    const sameRange = last?.yRange?.[0] === yRange?.[0] && last?.yRange?.[1] === yRange?.[1];
    const sameControls = last?.corridorSigma === corridorSigma && last.showEnvelope === showEnvelope && sameRange;
    if (last === entry && sameControls) return;
    const viewResults = [
        ...completed.filter(view => view.key !== entry.key),
        { ...entry, resultId: 'resultId' in entry ? entry.resultId : crypto.randomUUID(), corridorSigma, showEnvelope, yRange },
    ];
    errorAnalysisSession.write(snapshot.design, { result: { ...result, viewResults } }, copyId);
}

type Projection = ViewTarget & { records: MonteCarloTrial[]; environmentId: string; view: MonteCarloView; copyId: CopyId; threads: string };

function projectView(jobs: MonteCarloJobs, { snapshot, key, records, environmentId, view, copyId, threads }: Projection) {
    jobs.cancelView();
    const environment = monteCarloViewEnvironment(snapshot, environmentId)!;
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
    threads: string;
    result: RunResult | null;
    view: MonteCarloView;
    environmentId: string;
    enabled: boolean;
    copyId: CopyId;
    jobs: MonteCarloJobs;
    jobState: ReturnType<MonteCarloJobs['getSnapshot']>;
};

export function useTrialView({ result, view, environmentId, enabled, copyId, jobs, jobState, threads }: TrialViewOptions) {
    const snapshot = result?.snapshot;
    const records = result?.trials;
    const key = monteCarloViewKey(view, environmentId);
    const selectedView = result?.viewResults?.find(entry => entry.key === key);
    const { sampling, viewStatus } = jobState;

    const unavailableEnvironment = snapshot?.environments?.unavailable?.find(entry => entry.id === environmentId)?.reason;
    const recorded = snapshot && monteCarloViewEnvironment(snapshot, environmentId);
    const canEvaluate = enabled && !!records?.length && !!recorded;
    const shouldProject = canEvaluate && !selectedView && !sampling;
    useEffect(() => {
        if (!shouldProject || !snapshot || !records) {
            jobs.cancelView();
            return;
        }
        const current = jobs.viewRef.current;
        if (current?.snapshot === snapshot && current.key === key) return;
        projectView(jobs, { snapshot, key, records, environmentId, view, copyId, threads });
        // A docking move can unmount this component. Only a new selection or
        // an explicit close releases the work belonging to this copy.
        // The serialized key covers every input to the view, including the environment.
    }, [key, snapshot, records, shouldProject, copyId, jobs, threads]); // eslint-disable-line react-hooks/exhaustive-deps

    return {
        selectedView,
        status: viewStatus?.key === key && viewStatus.snapshot === snapshot ? viewStatus : null,
        environmentNotRecorded: !!snapshot && !recorded,
        unavailableEnvironment, canEvaluate,
        retry: () => {
            if (shouldProject && snapshot && records) projectView(jobs, { snapshot, key, records, environmentId, view, copyId, threads });
        },
    };
}
