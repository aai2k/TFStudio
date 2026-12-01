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
import { evaluateOnAnalysisWorker, useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';

const { useEffect, useMemo, useRef, useState } = React;
const NO_WAVELENGTHS: number[] = [];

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

type Run = { design: NonNullable<ModelArgs[0]>; setup: ReturnType<typeof backendSetup> };
type Frame = { run: Run; layerIdx: number; frac: number };

// Compute one frame at a time. While it runs, remember the most recent position
// of the timeline so playback keeps moving without queuing a frame per tick.
function useLiveValues(run: Run | null, layerIdx: number, frac: number) {
    const [result, setResult] = useState<{ run: Run; values: number[] } | null>(null);
    const queue = useRef({ run: null as Run | null, next: null as Frame | null, working: false });
    useEffect(() => {
        const state = queue.current;
        return () => { state.run = null; state.next = null; };
    }, []);
    useEffect(() => {
        const state = queue.current;
        state.run = run;
        state.next = run ? { run, layerIdx, frac } : null;
        function advance() {
            if (state.working || !state.next) return;
            const frame = state.next;
            state.next = null;
            state.working = true;
            void Promise.resolve().then(() => evaluateOnAnalysisWorker('processLive', {
                ...frame.run, layerIdx: frame.layerIdx, frac: frame.frac,
            })).then(answer => {
                if (state.run === frame.run) setResult({ run: frame.run, values: (answer as { values: number[] }).values });
            }, () => {
                if (state.run === frame.run) setResult(null);
            }).finally(() => { state.working = false; advance(); });
        }
        advance();
    }, [run, layerIdx, frac]);
    return result?.run === run ? result.values : null;
}

/**
 * The spectra the window draws, from the backend: the piece before its first layer (`baselineSpec`),
 * after each finished layer (`stepSpectra`) and with the layer under way part grown (`liveSpec`),
 * each `{ lambda, values }`. The piece is read in air, so the design's media are not part of what
 * the answer depends on; the chip plan and the chip glass are, since they change the stack, and so
 * are a catalog edit and Refresh all, either of which can give a material other n,k under the same
 * id. The live curve is drawn with the matching run's wavelength grid.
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

    const evaluated = useAnalysisEvaluation<Steps>(!!run, 'processSteps', run);
    const steps = run && evaluated.payload === run ? evaluated.data : null;
    const values = useLiveValues(steps && deposition.N > 0 ? run : null, deposition.layerIdx, deposition.frac);
    const lambdas = steps?.lambda ?? NO_WAVELENGTHS;
    const baselineSpec = useMemo(
        () => (steps ? { lambda: steps.lambda, values: steps.baseline } : null), [steps]);
    const stepSpectra = useMemo(
        () => steps?.steps.map(values => ({ lambda: steps.lambda, values })) ?? null, [steps]);
    const liveSpec: Spectrum | null = deposition.N === 0 ? baselineSpec : values ? { lambda: lambdas, values } : null;

    return { baselineSpec, stepSpectra, liveSpec, lambdas };
}
