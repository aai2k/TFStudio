import { embedDesignMaterials } from '../../../utils/materials/designMaterials.js';
import { trialCurveRequest } from '../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import { designWithPool } from '../../../utils/synthesis/poolRequest.js';
import { hasEnvironments } from '../../../utils/environments/environments.js';
import { evaluateSpecification } from '../../../utils/environments/environmentSpecification.js';
import { sensitivityEnvironments } from '../../../utils/environments/environmentSensitivity.js';
import { toleranceSpecInputs } from './toleranceSpecInputs.js';
import { computeCurveResults } from './plotEngine/curveRunner.js';
import type { electronApi } from '../../../backend/electronApi.js';

declare const React: typeof import('react');

type Material = { shiftOf?: unknown; mixOf?: unknown; scatterOf?: unknown };
type Design = { materials?: Record<string, Material>; qualifiers?: object[]; frontLayers?: { material: string }[]; backLayers?: { material: string }[]; surfaceMode?: string };
type Payload = {
    design?: Design; candidateDesign?: Design; designs?: Design[]; operands?: Record<string, unknown>[];
    deviation?: unknown; interlayers?: unknown; coarse?: boolean;
    options?: { chipMaterial?: string; env?: string }; setup?: { chips?: { chipMaterial?: string } };
    params?: object; curves?: object[]; char?: unknown; evalMode?: unknown; record?: unknown; environment?: string;
};
type Answer<Data> = { data: Data | null; error: string | null; busy: boolean };
type Evaluation<Data, Request> = Answer<Data> & { payload?: Request | null; operation?: string | null };
type AnalysisWindow = Window & { electronAPI?: Pick<typeof electronApi, 'analysisEvaluate'> };

const { useEffect, useState } = React;

// A design a deviation was made on (systematicDeviations/perturb.js), interlayers were put in
// (inhomogeneities/model.js) or roughness was given (roughnessScattering/model.js) already
// carries the definitions it needs, those of its materials and the shifts, mixes and scatter
// layers made of them.
const derives = (record: Material) => record?.shiftOf || record?.mixOf || record?.scatterOf;
const carriesDerived = (design: Design) => Object.values(design?.materials || {}).some(derives);
const embedded = (design: Design): Design => (carriesDerived(design) ? design : embedDesignMaterials(design));

// The payload with every design in it carrying its materials, since the backend reads
// the catalogs on disk, which do not hold what is edited and not saved yet.
function portable(payload: Payload | null) {
    if (!payload) return payload;
    return {
        ...payload,
        ...(payload.design ? { design: embedded(payload.design) } : {}),
        ...(payload.candidateDesign
            ? { candidateDesign: embedded(payload.candidateDesign) }
            : {}),
        ...(Array.isArray(payload.designs)
            ? { designs: payload.designs.map(embedded) }
            : {}),
    };
}

const FAILED = { data: null, error: 'ANALYSIS_EVALUATION_FAILED', busy: false };

// Asks the backend to run `operation` on `payload`.
function runOnBackend(operation: string, payload: Payload | null): Promise<unknown> {
    const run = (window as AnalysisWindow).electronAPI?.analysisEvaluate;
    if (!run) return Promise.reject(new Error('The backend has no analysis evaluation.'));
    const sent = portable(payload)!;
    // A design's specification is judged environment by environment, each on the design that
    // environment sees, one evaluation of the backend for each. A design whose materials resolve
    // nowhere here has no results.
    if (operation === 'specification') {
        const check = (design: Design, qualifiers: object[], options: { coarse?: boolean }) => run('qualifierChecks', { design, qualifiers, coarse: !!options?.coarse });
        const recipe = { deviation: sent.deviation, interlayers: sent.interlayers };
        return Promise.all((sent.designs || []).map(design =>
            evaluateSpecification(design.qualifiers || [], design, { coarse: sent.coarse }, check,
                (id: string) => toleranceSpecInputs(design as Parameters<typeof toleranceSpecInputs>[0], recipe as Parameters<typeof toleranceSpecInputs>[1], id)).catch(() => null)));
    }
    // The witness chip's glass is a material outside the design: its definition travels with it.
    const glass = sent.options?.chipMaterial || sent.setup?.chips?.chipMaterial;
    if (['monitorWorksheet', 'autoChipLambdas', 'processSteps', 'processLive'].includes(operation) && glass) {
        return run(operation, { ...sent, design: designWithPool(payload!.design!, [{ id: glass }]) });
    }
    // The curve of one Monte Carlo trial from its record, beside the design's own: the request
    // carries the design, the grid and the environment as the window sees them.
    if (operation === 'trialCurve') {
        const { design, params, ...trial } = payload!;
        return run(operation, trialCurveRequest(design, params, trial as { char: unknown; evalMode: unknown; record: unknown; environment?: string }));
    }
    // A layer sensitivity ranking of a design with environments reads the merit in each of the
    // environments the probe names, each on the design that environment sees.
    if (operation === 'layerSensitivity' && hasEnvironments(sent.design)) {
        const environments = sensitivityEnvironments(sent.design!, sent.operands!, sent.options?.env);
        return run(operation, { ...sent, environments });
    }
    // The curves of the Plot Engine are read at the points of their sweeps, a few requests of the
    // backend each.
    if (operation === 'plotCurves') {
        const { curves, design } = sent as {
            curves: Parameters<typeof computeCurveResults>[0];
            design: Parameters<typeof computeCurveResults>[1];
        };
        return computeCurveResults(curves, design, run);
    }
    return run(operation, sent);
}

// Runs `operation` on the backend and reports its answer through `report`; returns what
// stops listening for it.
function watchedEvaluation(operation: string, payload: Payload | null, report: (answer: Answer<unknown>) => void) {
    let live = true;
    runOnBackend(operation, payload).then(
        data => { if (live) report({ data, error: null, busy: false }); },
        error => {
            console.error('[Analysis evaluation]', error);
            if (live) report(FAILED);
        },
    );
    return () => { live = false; };
}

/**
 * Run a display evaluation outside the renderer, on the backend. Replacing a design
 * drops the answer to the stale one. While the answer for a new payload is computed, the
 * last answer of the same operation stays on screen, so a plot that follows a running
 * optimization does not blank between its steps; `busy` is reported only when there is
 * nothing to show yet. Pass a retention key when the previous answer applies
 * only to a particular view, such as one side of a coating.
 */
export function useAnalysisEvaluation<Data = unknown, Request extends object | null = object | null>(
    active: boolean, operation: string, payload: Request, retentionKey?: string,
): Evaluation<Data, Request> {
    const [state, setState] = useState<Evaluation<Data, Request> & { retentionKey?: string }>({ data: null, error: null, busy: false, payload: null, operation: null });

    useEffect(() => (active
        ? watchedEvaluation(operation, payload as Payload | null, next => setState({ ...next, data: next.data as Data | null, payload, operation, retentionKey }))
        : undefined), [active, operation, payload, retentionKey]);

    if (!active || (state.payload === payload && state.retentionKey === retentionKey)) return state;
    return state.data != null && state.operation === operation && state.retentionKey === retentionKey
        ? { data: state.data, error: null, busy: false }
        : { data: null, error: null, busy: true };
}

/**
 * One evaluation for an action rather than a display: resolves with the result, rejects
 * with the backend's error.
 */
export function evaluateOnAnalysisWorker(operation: string, payload: object | null): Promise<unknown> {
    return runOnBackend(operation, payload as Payload | null);
}
