import type { buildDepositionModel } from './model.js';
import type { useSetupState } from './useSetupState.js';
import type { useDepositionState } from './useDepositionState.js';
declare const React: typeof import('react');
type ModelArgs = Parameters<typeof buildDepositionModel>;
type Setup = ReturnType<typeof useSetupState>;
type Spectrum = { lambda: number[]; values: number[] };
type Steps = { lambda: number[]; baseline: number[]; steps: number[][] };

import { useRefreshRevision } from '../../../../state/refreshAll.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';

const { useMemo, useRef } = React;

// What the backend reads a run with: the setup of the window and the chip plan, null for the part.
function backendSetup(setup: Setup, chipPlan: ModelArgs[2]) {
    return {
        activeSide: setup.activeSide,
        secondSurface: setup.secondSurface,
        quantity: setup.quantity,
        aoi: setup.aoi,
        polarization: setup.polarization,
        lambdaStart: setup.lambdaStart,
        lambdaEnd: setup.lambdaEnd,
        lambdaStep: setup.lambdaStep,
        chips: chipPlan,
    };
}

/**
 * The spectra the window draws, from the backend: the piece before its first layer (`baselineSpec`),
 * after each finished layer (`stepSpectra`) and with the layer under way part grown (`liveSpec`),
 * each `{ lambda, values }`. The piece is read in air, so the design's media are not part of what
 * the answer depends on; the chip plan and the chip glass are, since they change the stack, and so
 * are a catalog edit and Refresh all, either of which can give a material other n,k under the same
 * id. The live curve keeps the last one while the next is worked out, so a run does not flicker.
 */
export function useSpectra(design: ModelArgs[0], setup: Setup, deposition: ReturnType<typeof useDepositionState>, chipPlan: ModelArgs[2] = null) {
    const catalogRevision = useCatalogRevision();
    const refreshRevision = useRefreshRevision();
    const validRange = setup.lambdaEnd > setup.lambdaStart && setup.lambdaStep > 0;
    const run = useMemo(() => (design && validRange ? { design, setup: backendSetup(setup, chipPlan) } : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [design, validRange, setup.activeSide, setup.secondSurface, setup.quantity, setup.aoi,
            setup.polarization, setup.lambdaStart, setup.lambdaEnd, setup.lambdaStep, chipPlan,
            catalogRevision, refreshRevision]);

    const steps = useAnalysisEvaluation<Steps>(!!run, 'processSteps', run);
    const live = useAnalysisEvaluation<{ values: number[] }>(!!run && deposition.N > 0, 'processLive', useMemo(
        () => (run ? { ...run, layerIdx: deposition.layerIdx, frac: deposition.frac } : null),
        [run, deposition.layerIdx, deposition.frac]));

    const lambdas = steps.data?.lambda || [];
    const baselineSpec = useMemo(
        () => (steps.data ? { lambda: steps.data.lambda, values: steps.data.baseline } : null),
        [steps.data]);
    const stepSpectra = useMemo(
        () => steps.data?.steps.map(values => ({ lambda: steps.data!.lambda, values })) ?? null,
        [steps.data]);
    const shownLive = useRef<Spectrum | null>(null);
    if (deposition.N === 0) shownLive.current = null;
    else if (live.data) shownLive.current = { lambda: lambdas, values: live.data.values };
    const liveSpec = deposition.N === 0 ? baselineSpec : shownLive.current;

    return { baselineSpec, stepSpectra, liveSpec, lambdas };
}
