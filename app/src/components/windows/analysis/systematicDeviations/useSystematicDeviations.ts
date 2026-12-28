import { useDesign } from '../../../../state/DesignContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { MaterialHasNoIndexError } from '../../../../utils/materials/materialIndexAt.js';
import {
    cloneDeviation,
    deviatedDesign,
    deviatedSpectraRequest,
    deviatedSpectrumOf,
    deviationSweepRequest,
    emptyDeviation,
    enumerateUniqueMaterials,
    sweepResultOf,
} from '../../../../utils/physics/systematicDeviations.js';
import { evaluateOnAnalysisWorker, useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { systematicDeviationsSession } from './sessionState.js';
import { useWindowCopy, useWindowSession, type CopyId } from '../../windowSession.js';
import { useReportWindowProgress, windowProgressOf } from '../../windowProgress.js';
import { useAfterRefreshAll } from '../../../../state/refreshAll.js';
import { environmentViewKey, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { useRetainedResult } from '../useRetainedResult.js';
import { usePreparedRequest, useVisibleMemo } from '../useVisibleRequest.js';
import { BASE_ENVIRONMENT, hasEnvironments } from '../../../../utils/environments/environments.js';
import { staleSweepPatch, sweepForDesign, sweepParamKind } from './model.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { SetStateAction } from 'react';
import type { Deviation, Session } from './sessionState.js';
import type { Channel, Spectrum, SweepResult } from './tableModel.js';
import type { Sweep } from './model.js';
declare const React: typeof import('react');
type Params = { lambdaStart: number; lambdaEnd: number; lambdaStep: number; theta: number; polarization: string };
type OpticalAnswer = { lambda: number[]; series: (Record<string, number[]> & { theta: number })[] }[];
type Material = { id: string; roles: ('front' | 'back' | 'substrate' | 'incident' | 'exit')[] };
type Request = ReturnType<typeof deviatedSpectraRequest>;

const { useCallback, useEffect, useMemo } = React;

// The backend request for the spectrum of `design` with `deviation` made on its
// recipe and seen in environment `envId` (deviatedSpectraRequest): none, with the
// reason, when the deviation has no thickness, and none without one for a design
// that has no layers.
function spectrumRequest(design: SavedDesign, params: Params, deviation: Deviation, evalMode: string, envId: string): { request: Request | null; error: unknown } {
    if (!design?.frontLayers) return { request: null, error: null };
    try {
        const resolveMat = designMaterialLookup(design);
        return { request: deviatedSpectraRequest({ design, params, deviations: [deviation], evalMode, resolveMat, envId }), error: null };
    } catch (error) {
        return { request: null, error };
    }
}

// The spectrum the backend gives for a request of spectrumRequest, and why there
// is none: the reason the request could not be made, or that the backend failed.
function useDeviatedSpectrum({ value: built, deferred }: { value: ReturnType<typeof spectrumRequest> | null; deferred: boolean }) {
    const request = built?.request ?? null;
    const evaluated = useAnalysisEvaluation<OpticalAnswer>(!!request, 'opticalSpectra', request);
    const current = !deferred && request && evaluated.payload === request;
    return {
        pending: deferred || (!!request && !current),
        s: current && evaluated.data ? deviatedSpectrumOf(evaluated.data) as Spectrum | null : null,
        error: deferred ? null : built?.error || (current && evaluated.error ? new Error(evaluated.error) : null),
    };
}

// The deviated design the specification verdict is judged on. An optical-unit
// offset on a material with no index at λ₀ has no thickness; the spectrum
// reports that, and the verdict has nothing to judge.
function specDesign(design: SavedDesign, dev: Deviation) {
    try {
        return deviatedDesign(design, dev, designMaterialLookup(design));
    } catch (error) {
        if (error instanceof MaterialHasNoIndexError) return null;
        throw error;
    }
}

export function sweepBaseDeviation(sweep: Sweep) {
    const base: Deviation = emptyDeviation();
    if (sweepParamKind(sweep.param) !== 'offset') return base;
    const unit = sweep.offsetUnit || 'nm';
    if (sweep.param === 'globalThicknessOffset') {
        base.globalThicknessOffsetUnit = unit;
        return base;
    }
    const match = /^mat:(.+):dOffset$/.exec(sweep.param);
    if (match) {
        base.perMaterial[match[1]!] = {
            dn: 0, dk: 0, dScale: 1, dOffset: 0, dOffsetUnit: unit,
        };
    }
    return base;
}

// The sweep and its result as the design can use them. A swept material the
// design no longer uses is reset in the store, and the result swept on it
// dropped, so the selector, the run and the plot agree. The store is checked
// again when writing: for one render after a design switch `session` still
// holds the previous design's values, and those must not be written over the
// new design's.
function useDesignSweep(session: Session, uniqueMats: Material[], patch: (value: (stored: Session) => Partial<Session>) => void) {
    const sweep = useMemo(() => sweepForDesign(session.sweep, uniqueMats), [session.sweep, uniqueMats]);
    const stale = sweep !== session.sweep;
    useEffect(() => {
        if (stale) patch(stored => staleSweepPatch(stored, uniqueMats));
    }, [stale, uniqueMats, patch]);
    return { sweep, sweepResult: stale ? null : session.sweepResult };
}

type SweepInputs = { copyId: CopyId; design: SavedDesign; params: Params; sweep: Sweep; evalMode: string; envId: string };

async function evaluateSweep({ copyId, design, params, sweep, evalMode, envId }: SweepInputs) {
    const store = systematicDeviationsSession;
    if (!design?.frontLayers || store.peek(design, copyId).pendingSweep) return;
    const pendingSweep = Symbol('deviation sweep');
    store.write(design, { pendingSweep, sweepError: null }, copyId);
    const finish = (patch: Partial<Session>) => {
        if (store.peek(design, copyId).pendingSweep === pendingSweep) {
            store.write(design, { ...patch, pendingSweep: null }, copyId);
        }
    };
    try {
        const { paramValues, request } = deviationSweepRequest({
            design, params, baseDev: sweepBaseDeviation(sweep), sweep, evalMode,
            resolveMat: designMaterialLookup(design), envId,
        });
        const answer = await evaluateOnAnalysisWorker('opticalSpectra', request) as Parameters<typeof sweepResultOf>[1];
        const result: SweepResult = {
            ...sweepResultOf(paramValues, answer), param: sweep.param, offsetUnit: sweep.offsetUnit || 'nm',
        };
        if (hasEnvironments(design)) result.envId = envId;
        finish({ sweepResult: result });
    } catch (caught) {
        finish({ sweepError: caught });
    }
}

export function useSystematicDeviations() {
    const { design: current } = useDesign();
    const { design } = useLiveDesign();
    const copyId = useWindowCopy();
    const [session, setField, patch] = useWindowSession(systematicDeviationsSession, design);
    const {
        mode, channel, showBaseline, lambdaStart, lambdaEnd, lambdaStep,
        aoi, pol, sweepChannel, showEditor, showTable,
    } = session;
    const uniqueMats: Material[] = useMemo(() => enumerateUniqueMaterials(design), [design]);
    // The environment the deviation is seen in, Current or one the droplist
    // names, on what that environment is scored on (its own other side); the
    // deviation itself is made on the recipe.
    const environment = useEnvironmentChoice(design);
    const shownView = environment.views[0]!;
    const { id: envId, mode: evalMode } = shownView;
    const { sweep, sweepResult: sweptIn } = useDesignSweep(session, uniqueMats, patch);
    // A sweep is drawn in the environment it was run in, and kept for when that
    // one is shown again.
    const sweepResult = sweptIn && (sweptIn.envId ?? BASE_ENVIRONMENT) === envId ? sweptIn : null;
    // Memoised so the fallback is one stable object: a fresh one per render would
    // invalidate every memo below it on every render.
    const dev: Deviation = useMemo(() => session.dev || emptyDeviation(), [session.dev]);
    const setDev = useCallback((next: SetStateAction<Deviation>) => {
        setField('dev', current => {
            const base = current || emptyDeviation();
            return cloneDeviation(typeof next === 'function' ? next(base) : next);
        });
    }, [setField]);
    const setMode = (value: string) => setField('mode', value);
    const setChannel = (value: Channel | 'all') => setField('channel', value);
    const setShowBaseline = (value: boolean) => setField('showBaseline', value);
    const setLambdaStart = (value: number) => setField('lambdaStart', value);
    const setLambdaEnd = (value: number) => setField('lambdaEnd', value);
    const setLambdaStep = (value: number) => setField('lambdaStep', value);
    const setAoi = (value: number) => setField('aoi', value);
    const setPol = (value: string) => setField('pol', value);
    const setSweep = (value: SetStateAction<Sweep>) => setField('sweep', value);
    const setSweepChannel = (value: Channel | 'all') => setField('sweepChannel', value);
    const sweepRunning = session.pendingSweep !== null;
    useReportWindowProgress(windowProgressOf(sweepRunning));

    const params = useMemo(() => ({
        lambdaStart, lambdaEnd, lambdaStep, theta: aoi, polarization: pol,
    }), [lambdaStart, lambdaEnd, lambdaStep, aoi, pol]);
    const specDev = useVisibleMemo(() => specDesign(design, dev), [design, dev]);
    const baselineRequest = usePreparedRequest(
        () => spectrumRequest(design, params, emptyDeviation(), evalMode, envId),
        [design, params, evalMode, envId]
    );
    const deviatedRequest = usePreparedRequest(
        () => spectrumRequest(design, params, dev, evalMode, envId),
        [design, params, dev, evalMode, envId]
    );
    const baselineM = useDeviatedSpectrum(baselineRequest);
    const deviatedM = useDeviatedSpectrum(deviatedRequest);
    const computeError = deviatedM.error || baselineM.error;
    const pending = baselineM.pending || deviatedM.pending;
    // Both table columns use the deviated wavelength grid. Publish the new
    // pair together even when one of the two evaluations finishes first.
    const spectra = useRetainedResult(environmentViewKey(false, environment.views),
        { baseline: baselineM.s, deviated: deviatedM.s }, pending && !computeError);

    const runSweep = useCallback(() => {
        void evaluateSweep({ copyId, design: current, params, sweep, evalMode, envId });
    }, [copyId, current, params, sweep, evalMode, envId]);

    // A sweep that has been run is run again after Refresh all, against the
    // files just read.
    useAfterRefreshAll(() => {
        if (sweepResult && !sweepRunning) runSweep();
    });

    const resetDeviation = useCallback(() => setDev(emptyDeviation()), [setDev]);
    const updateGlobal = useCallback((field: keyof Omit<Deviation, 'perMaterial'>, value: number | string | null) => {
        setDev(previous => {
            const next: Deviation = cloneDeviation(previous);
            (next as Record<string, unknown>)[field] = value;
            return next;
        });
    }, [setDev]);
    const updateMat = useCallback((id: string, field: keyof Deviation['perMaterial'][string], value: number | string | null) => {
        setDev(previous => {
            const next: Deviation = cloneDeviation(previous);
            next.perMaterial = next.perMaterial || {};
            next.perMaterial[id] = next.perMaterial[id] || {
                dn: 0, dk: 0, dScale: 1, dOffset: 0, dOffsetUnit: 'nm',
            };
            (next.perMaterial[id] as Record<string, unknown>)[field] = value;
            return next;
        });
    }, [setDev]);

    return {
        design, dev, mode, channel, showBaseline,
        lambdaStart, lambdaEnd, lambdaStep, aoi, pol,
        sweep, sweepChannel, sweepResult, sweepRunning,
        error: session.sweepError, computeError,
        ...spectra, spectraCurrent: !pending && !computeError,
        uniqueMats, specDev, environment, shownDesign: shownView.design,
        setMode, setChannel, setShowBaseline,
        setLambdaStart, setLambdaEnd, setLambdaStep, setAoi, setPol,
        setSweep, setSweepChannel,
        showEditor, setShowEditor: (value: SetStateAction<boolean>) => setField('showEditor', value),
        showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        runSweep, resetDeviation, updateGlobal, updateMat,
    };
}
