import { monteCarloRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import { evaluateOnAnalysisWorker } from '../useAnalysisEvaluation.js';

// How often the backend is asked how many trials are done.
const PROGRESS_MS = 150;

/**
 * Sampling and evaluating a view use separate jobs. Only sampling can keep a
 * partial result after Stop, because a view summarizes the entire sample.
 */
function startJob(operation: 'monteCarloRun' | 'monteCarloView', payload: object, onProgress: (progress: unknown) => void) {
    const runId = `mc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const request = evaluateOnAnalysisWorker(operation, { ...payload, runId });
    let keepResult = true;
    let finished = false;
    let retryStop = false;
    const requestStop = () => {
        retryStop = false;
        void evaluateOnAnalysisWorker('monteCarloStop', { runId })
            .then(delivered => { retryStop = !delivered; }, () => { retryStop = true; });
    };
    const poll = setInterval(() => {
        // A Stop sent before the backend registers the job needs to be delivered again.
        if (retryStop) { requestStop(); return; }
        evaluateOnAnalysisWorker('monteCarloProgress', { runId })
            .then(progress => { if (progress && !finished) onProgress(progress); })
            .catch(() => {});
    }, PROGRESS_MS);
    const done = request
        .then(result => (keepResult ? result : null))
        .finally(() => { finished = true; clearInterval(poll); });
    return {
        done,
        stop: ({ keep = true }: { keep?: boolean } = {}) => {
            keepResult = keep;
            if (!finished) requestStop();
        },
    };
}

export function startMonteCarloRun<D>(design: D, params: unknown, options: unknown, onProgress: (progress: unknown) => void = () => {}) {
    const snapshot = structuredClone(monteCarloRequest(design, params, options));
    return { ...startJob('monteCarloRun', snapshot, onProgress), snapshot };
}

export function startMonteCarloView(payload: object, onProgress: (progress: unknown) => void) {
    const job = startJob('monteCarloView', payload, onProgress);
    return { done: job.done, stop: () => job.stop({ keep: false }) };
}
