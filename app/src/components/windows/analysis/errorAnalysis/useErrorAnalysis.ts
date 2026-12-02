import { normalizeSeed, randomSeed } from '../../../../utils/physics/errorAnalysis/mcConfig.js';
import { environmentsOf, hasEnvironments } from '../../../../utils/environments/environments.js';
import { useAfterRefreshAll } from '../../../../state/refreshAll.js';
import { startMonteCarloRun } from './monteCarloRun.js';
import { monteCarloJobs, type SamplingHandle } from './monteCarloJobs.js';
import { hasPerturbableLayers } from './trialModel.js';
import { errorAnalysisSession } from './sessionState.js';
import { useWindowCopy, useWindowSession } from '../../windowSession.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { monteCarloManualRange } from './viewModel.js';
import { fieldSides, monteCarloView } from './viewSelection.js';
import { storeView, useTrialView } from './useTrialView.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { SetStateAction } from 'react';
import type { ErrorAnalysisSession, MonteCarloProgress, MonteCarloResult, RunResult } from './monteCarloTypes.js';

declare const React: typeof import('react');
type Params = Pick<ErrorAnalysisSession, 'lambdaStart' | 'lambdaEnd' | 'lambdaStep' | 'theta' | 'polarization'>;
type RunOptions = Pick<ErrorAnalysisSession, 'char' | 'nTrials' | 'corridorSigma' | 'rmsAbsNm' | 'rmsRelPct' | 'rmsReN' | 'rmsImN' | 'distribution' | 'perMaterial' | 'keepOPT' | 'seed'> & {
    design: SavedDesign | null | undefined;
    threads?: string;
    params: Params;
    evalMode: string;
    runRef: { current: SamplingHandle | null };
    setError: (value: string | null) => void;
    setRunning: (value: boolean) => void;
    setProgress: (value: MonteCarloProgress) => void;
    setResult: (value: RunResult | null) => void;
    setSeed: (value: number | null) => void;
    environments?: string[];
    noLayersMessage: string;
};

const { useCallback, useEffect, useMemo, useState, useSyncExternalStore } = React;

/** Materialize all environments for subsequent views of these draws, even those excluded from yield. */
function runEnvironments(design: SavedDesign | null | undefined) {
    if (!hasEnvironments(design)) return undefined;
    return environmentsOf(design).map(env => env.id);
}

function runSettings(options: RunOptions, design: SavedDesign, seed: number) {
    const {
        char, evalMode, nTrials, corridorSigma, rmsAbsNm, rmsRelPct, rmsReN, rmsImN,
        distribution, perMaterial, keepOPT, environments, threads,
    } = options;
    const qualifiers = design.qualifiers || [];
    return {
        char, evalMode, nTrials, corridorSigma, seed, rmsAbsNm, rmsRelPct, rmsReN, rmsImN,
        distribution, perMaterialErrors: perMaterial,
        keepOpticalThickness: keepOPT && (rmsReN > 0 || rmsImN > 0),
        evaluateSpec: qualifiers.length > 0, qualifiers, recordTrials: true, environments,
        retainAllSides: true, samplesOnly: true,
        ...(threads && threads !== 'auto' ? { threads: Number(threads) } : {}),
    };
}

/**
 * One Monte-Carlo run with the window's settings, off the window's thread
 * (monteCarloRun.js). The corridor width goes to the run too, so the run
 * records the k its corridor was drawn with. `runRef` holds the run while it
 * goes, so Stop can end it; a stopped run's result is the trials reported,
 * and none when it reported none. Both coatings are sampled independently of
 * the evaluation side, and the request is frozen for every subsequent view.
 */
export async function executeRun(options: RunOptions) {
    const {
        design, params, nTrials, seed, runRef,
        setError, setRunning, setProgress, setResult, setSeed, noLayersMessage,
    } = options;
    if (!design || !hasPerturbableLayers(design, 'total')) {
        setError(noLayersMessage);
        return;
    }
    // The seed field keeps the seed this run is drawn from, so running again
    // with the same settings replays it. An empty field draws a fresh seed.
    const runSeed = normalizeSeed(seed) ?? randomSeed();
    if (runSeed !== seed) setSeed(runSeed);
    setError(null);
    setRunning(true);
    setProgress({ i: 0, total: nTrials });
    // Stop reaches the run from here on: pressed before it starts, it starts none.
    let stopped = false;
    let stopBackend = () => {};
    const control: SamplingHandle = {
        designId: design.id,
        stop() {
            if (stopped) return;
            stopped = true;
            stopBackend();
        },
    };
    runRef.current?.stop();
    runRef.current = control;
    const isCurrent = () => runRef.current === control;
    try {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (!isCurrent()) return;
        if (stopped) { setResult(null); return; }
        const run = startMonteCarloRun(design, params, runSettings(options, design, runSeed), progress => {
            if (isCurrent()) setProgress(progress as MonteCarloProgress);
        });
        stopBackend = run.stop;
        // A run stopped before it reported a trial has no result, and the one on
        // screen was made with other settings, so it goes too.
        const result = await run.done as MonteCarloResult | null;
        if (!isCurrent()) return;
        const samples = result && { ...result, snapshot: run.snapshot };
        setResult(samples);
        if (samples && isCurrent()) control.onBackgroundSamples?.(samples);
    } catch (error) {
        if (isCurrent()) setError((error as Error).message || String(error));
    } finally {
        if (isCurrent()) {
            runRef.current = null;
            setRunning(false);
        }
    }
}

export function useErrorAnalysis({ design, evalMode, noLayersMessage }: { design: SavedDesign | null | undefined; evalMode: string; noLayersMessage: string }) {
    const copyId = useWindowCopy();
    const [session, setField, patchSession] = useWindowSession(errorAnalysisSession, design);
    const {
        char, nTrials, corridorSigma, rmsAbsNm, rmsRelPct, rmsReN, rmsImN,
        distribution, perMaterial, keepOPT, showEnvelope, seed, threads,
    } = session;
    const result = session.result?.snapshot.design.id === design?.id ? session.result : null;
    // The evaluation grid is held as flat keys so Settings can edit each of them,
    // and gathered back into the shape the spectrum functions take.
    const { lambdaStart, lambdaEnd, lambdaStep, theta, polarization } = session;
    const params = useMemo(
        () => ({ lambdaStart, lambdaEnd, lambdaStep, theta, polarization }),
        [lambdaStart, lambdaEnd, lambdaStep, theta, polarization],
    );
    const setParams = (value: Partial<ErrorAnalysisSession> | ((current: ErrorAnalysisSession) => Partial<ErrorAnalysisSession>)) => patchSession(current => (
        typeof value === 'function' ? value(current) : value));
    const setChar = (value: string) => setField('char', value);
    const setNTrials = (value: number) => setField('nTrials', value);
    const setCorridorSigma = (value: number) => setField('corridorSigma', value);
    const setRmsAbsNm = (value: number) => setField('rmsAbsNm', value);
    const setRmsRelPct = (value: number) => setField('rmsRelPct', value);
    const setRmsReN = (value: number) => setField('rmsReN', value);
    const setRmsImN = (value: number) => setField('rmsImN', value);
    const setDistribution = (value: string) => setField('distribution', value);
    const setPerMaterial = (value: boolean) => setField('perMaterial', value);
    const setKeepOPT = (value: boolean) => setField('keepOPT', value);
    const setShowEnvelope = (value: boolean) => setField('showEnvelope', value);
    const setSeed = (value: number | null) => setField('seed', value);
    const setResult = useCallback((value: RunResult | null) => {
        // The run belongs to the design it started from, even after a tab switch.
        errorAnalysisSession.write(design, { result: value }, copyId);
    }, [design, copyId]);

    const jobs = monteCarloJobs(copyId);
    const jobState = useSyncExternalStore(jobs.subscribe, jobs.getSnapshot);
    const { sampling, progress, error } = jobState;
    const [showTrials, setShowTrials] = useState(false);

    const environment = useEnvironmentChoice(design as SavedDesign);
    const environmentId = environment.views[0]!.id;
    const savedEnvironment = result?.snapshot.environments?.list.find(entry => entry.id === environmentId);
    const shownDesign = (savedEnvironment && 'design' in savedEnvironment ? savedEnvironment.design
        : result?.snapshot.design ?? environment.views[0]!.design) as SavedDesign;
    const sides = fieldSides(shownDesign);
    const view = monteCarloView(session, shownDesign);
    const viewAvailable = view.kind !== 'field' || sides[view.side];
    const evaluated = useTrialView({ designId: design?.id, result, view, environmentId, enabled: viewAvailable, copyId, jobs, jobState, threads });
    const selectedView = evaluated.selectedView;
    const environments = useMemo(() => runEnvironments(design), [design]);
    const manualRange = monteCarloManualRange(view, session);

    useEffect(() => {
        if (result && selectedView) storeView(result.snapshot, copyId, selectedView);
    }, [result, copyId, selectedView, corridorSigma, showEnvelope, manualRange?.[0], manualRange?.[1]]);

    const run = useCallback(() => executeRun({
        design, params, evalMode, char, nTrials, corridorSigma, rmsAbsNm, rmsRelPct, threads,
        rmsReN, rmsImN, distribution, perMaterial, keepOPT, seed, runRef: jobs.runRef,
        setError: error => jobs.patch({ error }),
        setRunning: sampling => jobs.patch({ sampling }),
        setProgress: progress => jobs.patch({ progress }),
        setResult, setSeed, environments, noLayersMessage,
    }), [design, params, evalMode, char, nTrials, corridorSigma, threads,
        rmsAbsNm, rmsRelPct, rmsReN, rmsImN, distribution, perMaterial, keepOPT, seed, environments,
        noLayersMessage, setResult, jobs]);

    useAfterRefreshAll(() => {
        if (result && !jobs.runRef.current && !jobs.getSnapshot().viewStatus?.progress) void run();
    });

    const stop = () => {
        if (sampling) jobs.runRef.current?.stop();
        else jobs.viewRef.current?.stop();
    };
    const evaluationProgress = evaluated.status?.progress;
    const running = sampling || !!evaluationProgress;

    return {
        design, evalMode,
        params, setParams, char, setChar, nTrials, setNTrials, session,
        corridorSigma, setCorridorSigma, rmsAbsNm, setRmsAbsNm,
        rmsRelPct, setRmsRelPct, rmsReN, setRmsReN, rmsImN, setRmsImN,
        distribution, setDistribution, perMaterial, setPerMaterial, keepOPT, setKeepOPT,
        seed, setSeed, result, running, sampling, progress: sampling ? progress : evaluationProgress,
        error: error ?? evaluated.status?.error, showTrials, setShowTrials,
        showEnvelope, setShowEnvelope, stop, handleRun: run,
        environment, environmentId, selectedView, shownDesign, view, viewAvailable, sides, manualRange,
        environmentNotRecorded: evaluated.environmentNotRecorded,
        unavailableEnvironment: evaluated.unavailableEnvironment,
        retryView: evaluated.canEvaluate && !selectedView && !running ? evaluated.retry : null,
        showEditor: session.showEditor, setShowEditor: (value: SetStateAction<boolean>) => setField('showEditor', value),
        showTable: session.showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
    };
}
