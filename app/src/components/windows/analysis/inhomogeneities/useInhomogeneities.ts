import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import {
    cloneInhomogeneity, emptyInhomogeneity,
} from '../../../../utils/physics/inhomogeneity.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { designInterfaces } from '../designInterfaces.js';
import { useCurrentEvaluation } from '../useAnalysisEvaluation.js';
import { usePreparedRequest, useVisibleMemo } from '../useVisibleRequest.js';
import {
    activeDesignSides, buildSpecificationInputs, inhomogeneityRequest, inhomogeneitySpectraOf, NEW_INTERLAYER,
} from './model.js';
import { inhomogeneityDesignSession, inhomogeneityViewSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import type { SetStateAction } from 'react';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
import type { Inhomogeneity, Interlayer, Side, SpectrumAnswer } from './model.js';
declare const React: typeof import('react');

const { useCallback, useMemo } = React;
const keyFor = (side: Side) => (side === 'back' ? 'backInterlayers' : 'interlayers');

function computeSpecificationState(design: SavedDesign, inh: Inhomogeneity) {
    if (!design?.frontLayers) return null;
    try {
        return buildSpecificationInputs(design, inh);
    } catch (_) {
        return null;
    }
}

function upsertInhomogeneity(previous: Inhomogeneity, side: Side, afterIndex: number, patch: Partial<Interlayer>) {
    const key = keyFor(side);
    const list = (previous[key] || []).slice();
    const index = list.findIndex(interlayer => interlayer.afterIndex === afterIndex);
    if (index >= 0) {
        list[index] = { ...list[index]!, ...patch };
    } else {
        list.push({ afterIndex, ...NEW_INTERLAYER, ...patch });
    }
    return { ...previous, [key]: list };
}

function removeInhomogeneity(previous: Inhomogeneity, side: Side, afterIndex: number) {
    const key = keyFor(side);
    return {
        ...previous,
        [key]: (previous[key] || []).filter(interlayer => interlayer.afterIndex !== afterIndex),
    };
}

// `ih` is t.inhomogeneities, for the names of the interfaces.
export function useInhomogeneities(ih: typeof en.inhomogeneities) {
    const { design } = useLiveDesign();
    // The environment the spectra are computed in, Current or one the
    // droplist names, on what it is scored on and under its own cone. The
    // interlayers are one list for every environment, each at an interface of
    // the layer list, grading between the materials that meet there in the
    // environment shown.
    const environment = useEnvironmentChoice(design);
    const { design: shown, mode: evalMode } = environment.views[0]!;
    const [designSession, setDesignField] = useWindowSession(inhomogeneityDesignSession, design);
    // Memoised so the fallback is one stable object: a fresh one per render
    // would invalidate every memo below it on every render.
    const inh = useMemo(() => designSession.inh || emptyInhomogeneity(), [designSession.inh]);
    const setInh = useCallback((next: SetStateAction<Inhomogeneity>) => {
        setDesignField('inh', current => {
            const base = current || emptyInhomogeneity();
            return cloneInhomogeneity(typeof next === 'function' ? next(base) : next);
        });
    }, [setDesignField]);

    const [view, setViewField] = useWindowSession(inhomogeneityViewSession, design);
    const { showCurves, lambdaStart, lambdaEnd, lambdaStep, aoi, showEditor, showTable } = view;
    const activeSides = activeDesignSides(shown, evalMode);
    const hasBack = (design?.backLayers?.length || 0) > 0;
    const interfaces = useMemo(() => designInterfaces(shown, ih), [shown, ih]);
    // Always averaged: the spectrum carries Ts/Tp, Rs/Rp and As/Ap alongside,
    // so the curve switches pick a polarization without recomputing anything.
    const params = useMemo(() => ({
        lambdaStart, lambdaEnd, lambdaStep, theta: aoi, polarization: 'avg',
    }), [lambdaStart, lambdaEnd, lambdaStep, aoi]);

    // Both spectra come from the backend, averaged over the cone of incidence the
    // design is lit by, as Optical Evaluation's own.
    const { value: request, deferred } = usePreparedRequest(
        () => inhomogeneityRequest({ design: shown, params, inh, evalMode }), [shown, params, inh, evalMode]);
    const evaluated = useCurrentEvaluation<SpectrumAnswer>(!!request && !deferred, 'opticalSpectra', request);
    const { baseline, perturbed } = useMemo(() => inhomogeneitySpectraOf(evaluated.data), [evaluated.data]);
    const error = request && !deferred ? evaluated.error : null;
    const specInputs = useVisibleMemo(() => computeSpecificationState(design, inh), [design, inh]);

    const findInterlayer = useCallback((side: Side, afterIndex: number) =>
        (inh[keyFor(side)] || []).find(interlayer => interlayer.afterIndex === afterIndex), [inh]);
    const upsertInterlayer = useCallback((side: Side, afterIndex: number, patch: Partial<Interlayer>) => {
        setInh(previous => upsertInhomogeneity(previous, side, afterIndex, patch));
    }, [setInh]);
    const removeInterlayer = useCallback((side: Side, afterIndex: number) => {
        setInh(previous => removeInhomogeneity(previous, side, afterIndex));
    }, [setInh]);
    const clearAll = useCallback(() => setInh(emptyInhomogeneity()), [setInh]);

    return {
        design, evalMode, inh, environment, shownDesign: shown,
        showCurves,
        toggleCurve: (key: string) => setViewField('showCurves',
            current => ({ ...current, [key]: !current[key] })),
        lambdaStart, setLambdaStart: (value: number) => setViewField('lambdaStart', value),
        lambdaEnd, setLambdaEnd: (value: number) => setViewField('lambdaEnd', value),
        lambdaStep, setLambdaStep: (value: number) => setViewField('lambdaStep', value),
        aoi, setAoi: (value: number) => setViewField('aoi', value),
        showEditor, setShowEditor: (value: SetStateAction<boolean>) => setViewField('showEditor', value),
        showTable, setShowTable: (value: SetStateAction<boolean>) => setViewField('showTable', value),
        error, pending: deferred || evaluated.pending, activeSides, hasBack, interfaces, baseline, perturbed, specInputs,
        findInterlayer, upsertInterlayer, removeInterlayer, clearAll,
    };
}
