import { embedDesignMaterials } from '../../../utils/materials/designMaterials.js';
import { designWithPool } from '../../../utils/synthesis/poolRequest.js';
import { hasEnvironments } from '../../../utils/environments/environments.js';
import { evaluateSpecification } from '../../../utils/environments/environmentSpecification.js';
import { sensitivityEnvironments } from '../../../utils/environments/environmentSensitivity.js';
import { useReportWindowProgress } from '../windowProgress.js';
import { evaluateMeritDisplay } from '../optimization/meritDisplay.js';
import { toleranceSpecInputs } from './toleranceSpecInputs.js';
import { computeCurveResults } from './plotEngine/curveRunner.js';
import { useVisibleRequest } from './useVisibleRequest.js';
import type { electronApi } from '../../../backend/electronApi.js';

declare const React: typeof import('react');

type Material = { shiftOf?: unknown; mixOf?: unknown; scatterOf?: unknown; trialOffset?: unknown };
type Design = { materials?: Record<string, Material>; qualifiers?: object[]; frontLayers?: { material: string }[]; backLayers?: { material: string }[]; surfaceMode?: string };
type Payload = {
    design?: Design; candidateDesign?: Design; designs?: Design[]; operands?: Record<string, unknown>[];
    deviation?: unknown; interlayers?: unknown; coarse?: boolean;
    options?: { chipMaterial?: string; env?: string }; setup?: { chips?: { chipMaterial?: string } };
    params?: object; curves?: object[]; char?: unknown; evalMode?: unknown; record?: unknown; environment?: string;
};
type Answer<Data> = { data: Data | null; error: string | null; errorDetail?: string; busy: boolean };
type Evaluation<Data, Request> = Answer<Data> & { payload?: Request | null; operation?: string | null };
type AnalysisWindow = Window & { electronAPI?: Pick<typeof electronApi, 'analysisEvaluate'> };
type Progress = { done: number; total: number };

const { useEffect, useMemo, useState } = React;

// A design a deviation was made on (systematicDeviations/perturb.js), interlayers were put in
// (inhomogeneities/model.js) or roughness was given (roughnessScattering/model.js) already
// carries the definitions it needs, those of its materials and the shifts, mixes and scatter
// layers made of them.
const derives = (record: Material) => record && !record.trialOffset && (record.shiftOf || record.mixOf || record.scatterOf);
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
const EMPTY: Evaluation<never, never> = { data: null, error: null, busy: false, payload: null, operation: null };
const FROZEN_MONTE_CARLO = new Set(['monteCarloRun', 'trialCurve', 'monteCarloView', 'monteCarloTrialView', 'monteCarloTrialDesign']);

// Asks the backend to run `operation` on `payload`.
function runOnBackend(operation: string, payload: Payload | null): Promise<unknown> {
    const run = (window as AnalysisWindow).electronAPI?.analysisEvaluate;
    if (!run) return Promise.reject(new Error('The backend has no analysis evaluation.'));
    // These requests already carry the run's material definitions and frozen environments.
    const sent = (FROZEN_MONTE_CARLO.has(operation) ? payload : portable(payload))!;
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
    const glass = sent?.options?.chipMaterial || sent?.setup?.chips?.chipMaterial;
    if (['monitorWorksheet', 'autoChipLambdas', 'processSteps', 'processLive'].includes(operation) && glass) {
        return run(operation, { ...sent, design: designWithPool(payload!.design!, [{ id: glass }]) });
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
    return operation === 'meritDisplay' && payload?.design
        ? evaluateMeritDisplay(run, payload.design, sent)
        : run(operation, sent);
}

// Returns the cleanup for the request, including cancellation for Pulse Analysis.
function watchedEvaluation(operation: string, payload: Payload | null, report: (answer: Answer<unknown>) => void) {
    const pulse = operation === 'pulseAnalysis' && payload ? new AbortController() : null;
    let live = true;
    const answer = pulse
        ? evaluateCancellableAnalysis('pulseAnalysis', payload!, pulse.signal)
        : runOnBackend(operation, payload);
    answer.then(
        data => { if (live) report({ data, error: null, busy: false }); },
        error => {
            if (!live) return;
            console.error('[Analysis evaluation]', error);
            const errorDetail = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
            report({ ...FAILED, errorDetail });
        },
    );
    return () => {
        live = false;
        pulse?.abort();
    };
}

/**
 * Run a display evaluation outside the renderer, on the backend. Replacing a design
 * drops the answer to the stale one. While the answer for a new payload is computed, the
 * last answer of the same operation stays on screen, so a plot that follows a running
 * optimization does not blank between its steps; `busy` is reported only when there is
 * nothing to show yet. A retained answer carries the payload that produced it.
 */
export function useAnalysisEvaluation<Data = unknown, Request extends object | null = object | null>(
    active: boolean, operation: string, payload: Request,
): Evaluation<Data, Request> {
    const latest = useMemo(() => active ? { operation, payload } : null, [active, operation, payload]);
    const request = useVisibleRequest(latest);
    const [answered, setAnswered] = useState<{ request: typeof request; evaluation: Evaluation<Data, Request> } | null>(null);

    useEffect(() => {
        if (!request) return;
        const { operation, payload } = request;
        return watchedEvaluation(operation, payload as Payload | null, next => {
            setAnswered({ request, evaluation: { ...next, data: next.data as Data | null, payload, operation } });
        });
    }, [request]);
    const pending = request != null && request !== answered?.request;
    useReportWindowProgress(pending ? 'running' : null);

    const state = answered?.evaluation ?? EMPTY;
    if (!request || !pending || (state.operation === request.operation && state.data != null)) return state;
    return { data: null, error: null, busy: true };
}

// Use when an answer belongs to exactly one request. A RetainedView may still
// display the previous result, but calculations and CSV always read this one.
export function useCurrentEvaluation<Data>(active: boolean, operation: string, payload: object | null) {
    const answer = useAnalysisEvaluation<Data>(active, operation, payload);
    const pending = active && answer.payload !== payload;
    return { ...answer, pending, data: active && !pending ? answer.data : null };
}

/**
 * One evaluation for an action rather than a display: resolves with the result, rejects
 * with the backend's error.
 */
export function evaluateOnAnalysisWorker(operation: string, payload: object | null): Promise<unknown> {
    return runOnBackend(operation, payload as Payload | null);
}

/** Runs an interactive analysis with a backend job ID and optional progress. */
export async function evaluateCancellableAnalysis(
    operation: 'pulseAnalysis' | 'plotPoints', payload: object, signal: AbortSignal,
    progress?: (value: Progress) => void,
): Promise<unknown> {
    signal.throwIfAborted();
    const runId = crypto.randomUUID();
    let active = true;
    let stopDelivered = false;
    const poll = () => {
        if (signal.aborted) {
            // Repeat until accepted in case the worker has yet to register the job.
            if (!stopDelivered) {
                void evaluateOnAnalysisWorker(`${operation}Stop`, { runId })
                    .then(delivered => { stopDelivered = Boolean(delivered); }).catch(() => {});
            }
        } else if (progress) {
            void evaluateOnAnalysisWorker(`${operation}Progress`, { runId }).then(result => {
                if (active && !signal.aborted && result) progress(result as Progress);
            }).catch(() => {});
        }
    };
    signal.addEventListener('abort', poll);
    const timer = setInterval(poll, 100);
    try {
        const answer = await evaluateOnAnalysisWorker(`${operation}Run`, { ...payload, runId });
        signal.throwIfAborted();
        return answer;
    } finally {
        active = false;
        clearInterval(timer);
        signal.removeEventListener('abort', poll);
    }
}
