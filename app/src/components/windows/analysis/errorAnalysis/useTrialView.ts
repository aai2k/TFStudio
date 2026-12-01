import { useWindowCopy } from '../../windowSession.js';
import { errorAnalysisSession } from './sessionState.js';
import { startMonteCarloView } from './monteCarloRun.js';
import { monteCarloManualRange, monteCarloViewEnvironment, monteCarloViewKey, monteCarloViewPayload } from './viewModel.js';
import type { CompletedMonteCarloView, MonteCarloProgress, MonteCarloTrial, MonteCarloView, MonteCarloViewSpread, RunResult } from './monteCarloTypes.js';

declare const React: typeof import('react');
const { useEffect, useRef, useState } = React;

type Snapshot = RunResult['snapshot'];
type ActiveView = { snapshot: Snapshot; key: string };
type ViewStatus = ActiveView & { progress: MonteCarloProgress | null; error: string | null };
type Copy = ReturnType<typeof useWindowCopy>;
type ViewResult = Omit<CompletedMonteCarloView, 'corridorSigma' | 'showEnvelope' | 'yRange'>;

export function storeView(snapshot: Snapshot, copyId: Copy, entry: ViewResult) {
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
        { ...entry, corridorSigma, showEnvelope, yRange },
    ];
    errorAnalysisSession.write(snapshot.design, { result: { ...result, viewResults } }, copyId);
}

type Projection = ActiveView & { records: MonteCarloTrial[]; environmentId: string; view: MonteCarloView; copyId: Copy };

function projectView({ snapshot, key, records, environmentId, view, copyId }: Projection, onStatus: (value: ViewStatus) => void) {
    const environment = monteCarloViewEnvironment(snapshot, environmentId)!;
    const report = (progress: MonteCarloProgress | null, error: string | null = null) =>
        onStatus({ snapshot, key, progress, error });
    report({ i: 0, total: records.length });
    let mounted = true;
    const job = startMonteCarloView({
        ...monteCarloViewPayload(snapshot, view, environmentId), records,
    }, value => { if (mounted) report(value as MonteCarloProgress); });
    void job.done.then(data => {
        if (!mounted) return;
        if (data) storeView(snapshot, copyId, { key, view, environment, spread: data as MonteCarloViewSpread });
        report(null);
    }).catch(reason => {
        if (mounted) report(null, (reason as Error).message || String(reason));
    });
    return {
        stop: job.stop,
        dispose() {
            mounted = false;
            job.stop();
        },
    };
}

export function useTrialView(result: RunResult | null, view: MonteCarloView, environmentId: string, sampling: boolean, enabled: boolean) {
    const snapshot = result?.snapshot;
    const records = result?.trials;
    const key = monteCarloViewKey(view, environmentId);
    const copyId = useWindowCopy();
    const selectedView = result?.viewResults?.find(entry => entry.key === key);
    const [attempt, retry] = useState(0);
    const [status, setStatus] = useState<ViewStatus | null>(null);
    const jobRef = useRef<ReturnType<typeof projectView> | null>(null);

    const unavailableEnvironment = snapshot?.environments?.unavailable?.find(entry => entry.id === environmentId)?.reason;
    const recorded = snapshot && monteCarloViewEnvironment(snapshot, environmentId);
    const canEvaluate = enabled && !!records?.length && !!recorded;
    const hasView = !!selectedView;
    useEffect(() => {
        if (!snapshot || !records) return;
        if (!canEvaluate || hasView || sampling) return;
        const job = projectView({ snapshot, key, records, environmentId, view, copyId }, setStatus);
        jobRef.current = job;
        return () => {
            job.dispose();
            jobRef.current = null;
        };
        // The serialized key covers every input to the view, including the environment.
    }, [key, snapshot, records, hasView, sampling, canEvaluate, attempt, copyId]); // eslint-disable-line react-hooks/exhaustive-deps

    return {
        selectedView,
        status: status?.key === key && status.snapshot === snapshot ? status : null,
        stop: () => jobRef.current?.stop(),
        environmentNotRecorded: !!snapshot && !recorded,
        unavailableEnvironment, canEvaluate,
        retry: () => retry(previous => previous + 1),
    };
}
