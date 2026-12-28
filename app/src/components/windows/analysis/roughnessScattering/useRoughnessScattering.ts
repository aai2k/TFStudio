import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { emptyRoughness, cloneRoughness } from '../../../../utils/physics/scattering.js';
import { environmentViewKey, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { designInterfaces } from '../designInterfaces.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { useRetainedResult } from '../useRetainedResult.js';
import { usePreparedRequest } from '../useVisibleRequest.js';
import { getRoughnessContext, roughnessRequest, roughnessResultOf } from './model.js';
import { roughnessDesignSession, roughnessViewSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { ScatterCurve } from './figure.js';
declare const React: typeof import('react');
type Roughness = NonNullable<ReturnType<typeof roughnessDesignSession.peek>['rough']>;
type RoughnessUpdate = Roughness | ((current: Roughness) => Roughness);

const { useMemo, useCallback } = React;

function useRoughnessPlot(built: ReturnType<typeof roughnessRequest>, deferred: boolean, environmentKey: string, oblique: boolean) {
    const request = built?.request ?? null;
    const evaluated = useAnalysisEvaluation<Parameters<typeof roughnessResultOf>[0], typeof request>(!!built, 'opticalSpectra', request);
    const current = !deferred && !!request && evaluated.payload === request;
    const answer = current ? evaluated.data : null;
    const calc = useMemo(() => answer && built ? roughnessResultOf(answer, built.meta).data : null,
        [answer, built]);
    // The short-range model needs an additional spectrum for extrapolation.
    const viewKey = JSON.stringify([environmentKey, built?.meta.short]);
    const pending = deferred || (!!request && !current);
    const plotted = useRetainedResult(viewKey, { calc, oblique }, pending);
    return { ...plotted, current, pending, error: current ? evaluated.error : null };
}

// `rs` is t.roughnessScattering, which names a medium the design leaves unset.
export function useRoughnessScattering(rs: typeof en.roughnessScattering) {
    const { design } = useLiveDesign();
    // The environment the spectra are computed in, Current or one the
    // droplist names, on what it is scored on and under its own cone. The
    // roughness is one list for every environment, each at an interface of the
    // layer list, its transition layer taken out of the layer as the
    // environment shown deposits it.
    const environment = useEnvironmentChoice(design);
    const { design: shown, mode: evalMode, coned: coneActive } = environment.views[0]!;
    const [designSession, setDesignField] = useWindowSession(roughnessDesignSession, design);
    // Memoised so the fallback is one stable object: a fresh one per render would
    // invalidate every memo below it on every render.
    const rough = useMemo(() => designSession.rough || emptyRoughness(), [designSession.rough]);
    const setRough = useCallback((next: RoughnessUpdate) => {
        setDesignField('rough', current => {
            const base = current || emptyRoughness();
            return cloneRoughness(typeof next === 'function' ? next(base) : next);
        });
    }, [setDesignField]);

    const [view, setViewField] = useWindowSession(roughnessViewSession, design);
    const { showCurves, lambdaStart, lambdaEnd, lambdaStep, aoi, units, showEditor, showTable } = view;
    // Always averaged: the spectrum carries Ts/Tp and Rs/Rp alongside, so the
    // curve switches pick a polarization without recomputing anything.
    const params = useMemo(() => ({
        lambdaStart, lambdaEnd, lambdaStep, theta: aoi, polarization: 'avg',
    }), [lambdaStart, lambdaEnd, lambdaStep, aoi]);
    const context = getRoughnessContext(shown as SavedDesign, evalMode);
    const labels = useMemo(() => designInterfaces(shown, rs), [shown, rs]);
    // The spectra come from the backend, averaged over the cone of incidence the design is lit
    // by, as Optical Evaluation's own.
    const { value: built, deferred } = usePreparedRequest(
        () => roughnessRequest({ design: shown as SavedDesign, params, rough, evalMode }),
        [shown, params, rough, evalMode]);
    const plot = useRoughnessPlot(built, deferred, environmentViewKey(false, environment.views), aoi > 0 || coneActive);

    const setMode = useCallback((mode: string) => setRough(current => ({ ...current, mode })), [setRough]);
    const setUniformSigma = useCallback((value: number | null) => {
        setRough(current => ({ ...current, sigma: Math.max(0, value as number) }));
    }, [setRough]);
    const setUniformRange = useCallback((range: string) => {
        setRough(current => ({ ...current, range }));
    }, [setRough]);
    // An interface edited for the first time starts the list at the uniform
    // values, which is what the editor showed for every interface until then.
    const setInterfaceValue = useCallback((key: 'sigmas' | 'backSigmas' | 'ranges' | 'backRanges', fill: 'sigma' | 'range', index: number, value: number | string) => {
        setRough(current => {
            const list = (current[key] || []).slice();
            while (list.length <= index) list.push(current[fill] as never);
            list[index] = value as never;
            return { ...current, mode: 'perInterface', [key]: list };
        });
    }, [setRough]);
    const setInterfaceSigma = useCallback((side: string, index: number, value: number | null) => {
        setInterfaceValue(side === 'back' ? 'backSigmas' : 'sigmas', 'sigma', index, Math.max(0, value as number));
    }, [setInterfaceValue]);
    const setInterfaceRange = useCallback((side: string, index: number, range: string) => {
        setInterfaceValue(side === 'back' ? 'backRanges' : 'ranges', 'range', index, range);
    }, [setInterfaceValue]);
    const clearAll = useCallback(() => setRough(emptyRoughness()), [setRough]);

    return {
        design, evalMode, rough, labels, ...context, environment, shownDesign: shown,
        ...plot,
        lambdaStart, setLambdaStart: (value: number | null) => setViewField('lambdaStart', value as number),
        lambdaEnd, setLambdaEnd: (value: number | null) => setViewField('lambdaEnd', value as number),
        lambdaStep, setLambdaStep: (value: number | null) => setViewField('lambdaStep', value as number),
        aoi, setAoi: (value: number | null) => setViewField('aoi', value as number),
        showCurves,
        toggleCurve: (key: string) => setViewField('showCurves',
            current => ({ ...current, [key]: !current[key as ScatterCurve] })),
        units, setUnits: (value: string) => setViewField('units', value),
        showEditor, setShowEditor: (value: import('react').SetStateAction<boolean>) => setViewField('showEditor', value),
        showTable, setShowTable: (value: import('react').SetStateAction<boolean>) => setViewField('showTable', value),
        setMode, setUniformSigma, setUniformRange, setInterfaceSigma, setInterfaceRange, clearAll,
    };
}
