import { normalizeSeed, randomSeed } from '../../../../utils/physics/errorAnalysis/mcConfig.js';
import { BASE_ENVIRONMENT, environmentsOf, hasEnvironments, isEnvironmentOn } from '../../../../utils/environments/environments.js';
import { startMonteCarloRun } from './monteCarloRun.js';
import { hasPerturbableLayers } from './trialModel.js';
import { errorAnalysisSession } from './sessionState.js';
import { useWindowCopy, useWindowSession } from '../../windowSession.js';
import { useRefreshRevision } from '../../../../state/refreshAll.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Dispatch, SetStateAction } from 'react';
import type { ErrorAnalysisSession, MonteCarloProgress, MonteCarloResult, RunResult } from './monteCarloTypes.js';

declare const React: typeof import('react');
type Params = Pick<ErrorAnalysisSession, 'lambdaStart' | 'lambdaEnd' | 'lambdaStep' | 'theta' | 'polarization'>;
type RunHandle = { stop: () => void };
type RunOptions = Pick<ErrorAnalysisSession, 'char' | 'nTrials' | 'corridorSigma' | 'rmsAbsNm' | 'rmsRelPct' | 'rmsReN' | 'rmsImN' | 'distribution' | 'perMaterial' | 'keepOPT' | 'seed'> & {
    design: SavedDesign | null | undefined;
    params: Params;
    evalMode: string;
    runRef: { current: RunHandle | null };
    setError: Dispatch<SetStateAction<string | null>>;
    setRunning: Dispatch<SetStateAction<boolean>>;
    setProgress: Dispatch<SetStateAction<MonteCarloProgress>>;
    setResult: (value: RunResult | null) => void;
    setSeed: (value: number | null) => void;
    environments?: string[];
    shownView?: { design: SavedDesign | null | undefined; mode: string };
    noLayersMessage: string;
};

const { useCallback, useEffect, useMemo, useRef, useState } = React;

// The curves of one environment's spread, as a run lists each environment's.
const SPREAD_KEYS = ['lambda', 'theory', 'mean', 'stdev', 'lower', 'upper', 'envLower', 'envUpper'] as const;

/**
 * The environments a run on `design` computes the spread of, by id: every
 * environment that is on and `shownId`, the one the window shows, in the
 * design's order, and environment 1 first in any case, so the run's own
 * curves, which the Report prints, are always the design's. Undefined on a
 * design without environments, whose run computes the design alone.
 */
export function runEnvironments(design: SavedDesign | null | undefined, shownId: string) {
    if (!hasEnvironments(design)) return undefined;
    return environmentsOf(design)
        .filter(env => env.id === BASE_ENVIRONMENT || isEnvironmentOn(env) || env.id === shownId)
        .map(env => env.id);
}

/**
 * `result` as the window shows it in environment `id`: its spread in that
 * environment in place of the first one's, its yield and trials as they are.
 * A result without spreads of its own, a run on a design without
 * environments, is environment 1's. Null when the run did not compute that
 * environment, or there is no result.
 */
export function shownSpread<T extends MonteCarloResult>(result: T | null, id: string): T | null {
    if (!result) return null;
    if (!result.environments) return id === BASE_ENVIRONMENT ? result : null;
    const spread = result.environments.find(entry => entry.id === id);
    if (!spread) return null;
    return { ...result, ...Object.fromEntries(SPREAD_KEYS.map(key => [key, spread[key]])) };
}

function runSettings(options: RunOptions, design: SavedDesign, seed: number) {
    const {
        char, evalMode, nTrials, corridorSigma, rmsAbsNm, rmsRelPct, rmsReN, rmsImN,
        distribution, perMaterial, keepOPT, environments,
    } = options;
    const qualifiers = design.qualifiers || [];
    return {
        char, evalMode, nTrials, corridorSigma, seed, rmsAbsNm, rmsRelPct, rmsReN, rmsImN,
        distribution, perMaterialErrors: perMaterial,
        keepOpticalThickness: keepOPT && (rmsReN > 0 || rmsImN > 0),
        evaluateSpec: qualifiers.length > 0, qualifiers, recordTrials: true, environments,
    };
}

/**
 * One Monte-Carlo run with the window's settings, off the window's thread
 * (monteCarloRun.js). The corridor width goes to the run too, so the run
 * records the k its corridor was drawn with. `runRef` holds the run while it
 * goes, so Stop can end it; a stopped run's result is the trials reported,
 * and none when it reported none. `shownView`, the environment shown (`{
 * design, mode }`, environment 1 by default), needs a layer to perturb on the
 * side it is scored on; without one the run sets `noLayersMessage`, the
 * window's own words for it.
 */
export async function executeRun(options: RunOptions) {
    const {
        design, params, evalMode, nTrials, seed, runRef,
        setError, setRunning, setProgress, setResult, setSeed,
        shownView = { design, mode: evalMode }, noLayersMessage,
    } = options;
    if (!design || !hasPerturbableLayers(shownView.design, shownView.mode)) {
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
    const control = { stop() {
        if (stopped) return;
        stopped = true;
        stopBackend();
    } };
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
        if (isCurrent()) setResult(result ? { ...result, snapshot: run.snapshot } : null);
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
        distribution, perMaterial, keepOPT, showEnvelope, seed, result,
    } = session;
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

    // Run status is deliberately not stored: a window that reopens mid-run shows
    // no result rather than a progress bar for a run it is no longer driving.
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState({ i: 0, total: 0 });
    const [error, setError] = useState<string | null>(null);
    const [showTrials, setShowTrials] = useState(false);
    const runRef = useRef<RunHandle | null>(null);

    // The environment shown, Current or one the droplist names; a run computes
    // it beside every environment that is on, so the droplist moves between
    // them on the same trials without a new run.
    const environment = useEnvironmentChoice(design as SavedDesign);
    const shownView = environment.views[0]!;
    const environments = useMemo(() => runEnvironments(design, shownView.id), [design, shownView.id]);
    const shown = useMemo(() => shownSpread(result, shownView.id), [result, shownView.id]);

    const run = useCallback(() => executeRun({
        design, params, evalMode, char, nTrials, corridorSigma, rmsAbsNm, rmsRelPct,
        rmsReN, rmsImN, distribution, perMaterial, keepOPT, seed, runRef,
        setError, setRunning, setProgress, setResult, setSeed, environments, shownView, noLayersMessage,
    }), [design, params, evalMode, char, nTrials, corridorSigma,
        rmsAbsNm, rmsRelPct, rmsReN, rmsImN, distribution, perMaterial, keepOPT, seed, environments, shownView,
        noLayersMessage, setResult]);

    // A run goes on when the window is closed, docked elsewhere or its tab
    // switched, and its result lands in the window's session.
    const stop = useCallback(() => {
        runRef.current?.stop();
        setRunning(false);
    }, []);

    // Once a run has been made, it is made again when the design, the channel,
    // the angle, the polarization or the surface changes, and after Refresh all
    // has read the files again.
    const refreshRevision = useRefreshRevision();
    const hasRunRef = useRef(!!result);
    const didMountRef = useRef(false);
    useEffect(() => {
        if (!didMountRef.current) {
            didMountRef.current = true;
            return;
        }
        if (hasRunRef.current && !running) run();
    }, [design?.id, char, params.theta, params.polarization, evalMode, refreshRevision]); // eslint-disable-line react-hooks/exhaustive-deps

    // An environment the last run did not compute, one that is off chosen
    // after it or while it went, is run again with the seed that run was drawn
    // from: the same trials, seen in that environment as well. Once for each
    // result and environment, so a run that fails is not started again and again.
    const missing = !!result && !shown;
    const ranFor = useRef<{ result: MonteCarloResult | null; id: string } | null>(null);
    useEffect(() => {
        if (!missing || running) return;
        if (ranFor.current?.result === result && ranFor.current?.id === shownView.id) return;
        ranFor.current = { result, id: shownView.id };
        run();
    }, [missing, running, shownView.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleRun = useCallback(async () => {
        hasRunRef.current = true;
        await run();
    }, [run]);

    return {
        design, evalMode,
        params, setParams, char, setChar, nTrials, setNTrials,
        corridorSigma, setCorridorSigma, rmsAbsNm, setRmsAbsNm,
        rmsRelPct, setRmsRelPct, rmsReN, setRmsReN, rmsImN, setRmsImN,
        distribution, setDistribution, perMaterial, setPerMaterial, keepOPT, setKeepOPT,
        seed, setSeed, result, running, progress, error, showTrials, setShowTrials,
        showEnvelope, setShowEnvelope, stop, handleRun,
        environment, shown, shownDesign: shownView.design, shownMode: shownView.mode,
        showEditor: session.showEditor, setShowEditor: (value: SetStateAction<boolean>) => setField('showEditor', value),
        showTable: session.showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
    };
}
