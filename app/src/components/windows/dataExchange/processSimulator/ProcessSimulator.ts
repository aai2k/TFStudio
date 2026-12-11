import type { ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Setup = ReturnType<typeof useSetupState>;
type Deposition = ReturnType<typeof useDepositionState>;
type Colors = ComponentProps<typeof ProcessControls>['c'];

import { useDesign } from '../../../../state/DesignContext.js';
import { DEFAULT_OUTPUT } from '../../../../utils/io/processFileExport.js';
import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { AnalysisWindow, PlotArea, ProgressHairline } from '../../analysis/chrome/layout.js';
import { useRetainedResult } from '../../analysis/useRetainedResult.js';
import { DepositionSidebar } from './DepositionSidebar.js';
import { ProcessControls } from './ProcessControls.js';
import { SpectraChart } from './SpectraChart.js';
import { Timeline } from './Timeline.js';
import { buildStepPoints } from './figure.js';
import { useChipPlan } from './useChipPlan.js';
import { useDepositionState } from './useDepositionState.js';
import { useProcessSave } from './useProcessSave.js';
import { useSetupState } from './useSetupState.ts';
import { useSpectra } from './useSpectra.js';

const { createElement: h, useCallback, useMemo } = React;

/** What the spectrum on screen needs qualifying with. */
export function buildNotices({ sp, t, setup, deposition, chipMode, rangeNotice, chipGlassMissing }: { sp: typeof en.processSim; t: typeof en; setup: Setup; deposition: Deposition; chipMode: boolean; rangeNotice: ReturnType<typeof useMaterialsRangeNotice>; chipGlassMissing: string | null }) {
    const notices = [];
    if (rangeNotice) notices.push(rangeNotice);
    if (chipMode && chipGlassMissing) {
        notices.push({ label: t.materialResolution.chipGlassMissing(chipGlassMissing), tone: 'error' });
    }
    if (!chipMode && setup.secondSurface === 'coated' && deposition.otherDep.length === 0) {
        notices.push({ label: sp.hintNoOtherLayers });
    }
    if (!(setup.lambdaEnd > setup.lambdaStart && setup.lambdaStep > 0)) {
        notices.push({ label: sp.invalidRange, tone: 'error' });
    }
    return notices;
}

export function ProcessSimulator({ c, t }: { c: Colors; t: typeof en }) {
    const { design } = useDesign();
    const sp = t.processSim;
    const setup = useSetupState(DEFAULT_OUTPUT);
    const chipMode = setup.mode === 'chips';
    const chips = useChipPlan(design, setup.activeSide === 'front' ? 'front' : 'back', chipMode);
    const deposition = useDepositionState(design, setup, chips.plan);
    const spectra = useSpectra(design, setup, deposition, chips.plan);
    const save = useProcessSave(design, setup, deposition.N, sp, chips.plan);

    // The chart and the .res files cover the same range, so one warning
    // serves both, and its fix pulls that range back onto measured data.
    const { setLambdaStart, setLambdaEnd } = setup;
    const fixRange = useCallback(([from, to]: [number, number]) => {
        setLambdaStart(from);
        setLambdaEnd(to);
    }, [setLambdaStart, setLambdaEnd]);
    const rangeNotice = useMaterialsRangeNotice(
        deposition.evaluatedMaterials as Parameters<typeof useMaterialsRangeNotice>[0], setup.lambdaStart, setup.lambdaEnd, t, fixRange);

    // The finished-layer curves change with the design, not with the timeline,
    // so they are built once and reused across the frames of a run.
    const stepPoints = useMemo(
        () => buildStepPoints(spectra.lambdas, spectra.stepSpectra?.map(item => item.values)),
        [spectra.lambdas, spectra.stepSpectra],
    );
    const baselinePoints = useMemo(
        () => buildStepPoints(spectra.lambdas, spectra.baselineSpec && [spectra.baselineSpec.values])[0],
        [spectra.lambdas, spectra.baselineSpec],
    );
    // Memoised so the chart effect only refires when a curve or the focus
    // actually changed, not on every render of the window.
    const liveCurve = spectra.liveSpec?.values;
    const focusStep = deposition.pinnedStep ?? deposition.layerIdx;
    const chartData = useMemo<ComponentProps<typeof SpectraChart>['data']>(() => ({
        lambdas: spectra.lambdas,
        baselinePoints,
        stepPoints,
        liveCurve,
        // A held layer is what the chart follows; without one it follows the
        // layer being deposited, which is the one worth watching during a run.
        focusStep,
        showAll: setup.showAll,
        quantity: setup.quantity,
        // The set range, which the axis is pinned to; null until it is a range.
        range: setup.lambdaEnd > setup.lambdaStart ? [setup.lambdaStart, setup.lambdaEnd] : null,
    }), [spectra.lambdas, baselinePoints, stepPoints, liveCurve,
         focusStep, setup.showAll, setup.quantity, setup.lambdaStart, setup.lambdaEnd]);

    const chipControls = chipMode ? chips : null;
    const viewKey = useMemo(() => ({ design, side: setup.activeSide, mode: setup.mode, chips: chips.plan,
        quantity: setup.quantity }), [design, setup.activeSide, setup.mode, chips.plan, setup.quantity]);
    const displayedChart = useRetainedResult(viewKey, chartData, spectra.pending);
    return h(AnalysisWindow, { c },
        h(ProcessControls, {
            c, t, sp, setup, deposition, save, chipMode,
            notices: buildNotices({
                sp, t, setup, deposition, chipMode, rangeNotice,
                chipGlassMissing: chips.chipGlassMissing,
            }),
        }),
        save.progress && h(ProgressHairline, { c, progress: save.progress }),
        h('div', { style: { display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' } },
            h(DepositionSidebar, { c, t, sp, setup, deposition, design, chips: chipControls }),
            h(PlotArea, null, h(SpectraChart, { c, data: displayedChart, t })),
        ),
        h(Timeline, { c, sp, setup, deposition }),
    );
}
