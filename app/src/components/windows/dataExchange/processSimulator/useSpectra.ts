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
import { useVisibleRequest } from '../../analysis/useVisibleRequest.js';
import { useWindowVisible } from '../../windowVisibility.js';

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
type FrameQueue = { request: Frame | null; next: Frame | null; working: boolean; visible: boolean };
type LiveResult = { run: Run; values: number[] | null };

function advanceFrame(queue: FrameQueue, publish: (result: LiveResult) => void) {
    if (!queue.visible || queue.working || !queue.next) return;
    const frame = queue.next;
    queue.next = null;
    queue.working = true;
    const finish = (answer: { values: number[] } | null) => {
        if (queue.request?.run === frame.run) publish({ run: frame.run, values: answer?.values ?? null });
    };
    void Promise.resolve().then(() => evaluateOnAnalysisWorker('processLive', {
        ...frame.run, layerIdx: frame.layerIdx, frac: frame.frac,
    })).then(answer => finish(answer as { values: number[] }), () => finish(null)).finally(() => {
        queue.working = false;
        advanceFrame(queue, publish);
    });
}

// Compute one frame at a time. While it runs, remember the most recent position
// of the timeline. While hidden, let the current frame finish and wait for the
// tab to open again before asking for the latest frame.
function useLiveValues(run: Run | null, layerIdx: number, frac: number) {
    const visible = useWindowVisible();
    const requested = useMemo(() => run ? { run, layerIdx, frac } : null, [run, layerIdx, frac]);
    const request = useVisibleRequest(requested);
    const [result, setResult] = useState<LiveResult | null>(null);
    const queue = useRef<FrameQueue>({ request: null, next: null, working: false, visible });
    useEffect(() => {
        const state = queue.current;
        return () => { state.request = null; state.next = null; };
    }, []);
    useEffect(() => {
        const state = queue.current;
        state.visible = visible;
        if (state.request !== request) {
            state.request = request;
            state.next = request;
        }
        advanceFrame(state, setResult);
    }, [request, visible]);
    return result?.run === run ? result : null;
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
    const liveRun = steps && deposition.N > 0 ? run : null;
    const live = useLiveValues(liveRun, deposition.layerIdx, deposition.frac);
    const lambdas = steps?.lambda ?? NO_WAVELENGTHS;
    const baselineSpec = useMemo(
        () => (steps ? { lambda: steps.lambda, values: steps.baseline } : null), [steps]);
    const stepSpectra = useMemo(
        () => steps?.steps.map(values => ({ lambda: steps.lambda, values })) ?? null, [steps]);
    const liveSpec: Spectrum | null = deposition.N === 0 ? baselineSpec : live?.values ? { lambda: lambdas, values: live.values } : null;

    const pending = (!!run && evaluated.payload !== run) || (!!liveRun && !live);
    return { baselineSpec, stepSpectra, liveSpec, lambdas, pending };
}
