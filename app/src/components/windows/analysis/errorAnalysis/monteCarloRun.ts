import { monteCarloRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import { evaluateOnAnalysisWorker } from '../useAnalysisEvaluation.js';

// How often the backend is asked how many trials are done.
const PROGRESS_MS = 150;

/**
 * One Monte Carlo run on the backend (`monteCarloRun`): the draws, the spectra, the specification's
 * checks and the statistics are all its own. `options` are `monteCarloRequest`'s, plain data only.
 * The result is the same for the same seed on any computer.
 *
 * stop() ends the run after the chunk of trials under way and `done` resolves to the result of
 * the trials done so far, the first N: the result of a run of N trials with the same seed.
 * stop({ keep: false }) resolves `done` to null. `done` rejects with the run's error.
 *
 * Returns { done, stop }.
 * @param {unknown} design
 * @param {unknown} params
 * @param {unknown} options
 * @param {(progress: unknown) => void} [onProgress]
 */
export function startMonteCarloRun(design: unknown, params: unknown, options: unknown, onProgress: (progress: unknown) => void = () => {}) {
    const runId = `mc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let keepResult = true;
    let finished = false;
    const poll = setInterval(() => {
        evaluateOnAnalysisWorker('monteCarloProgress', { runId })
            .then(progress => { if (progress && !finished) onProgress(progress); })
            .catch(() => {});
    }, PROGRESS_MS);
    const done = evaluateOnAnalysisWorker('monteCarloRun', { ...monteCarloRequest(design, params, options), runId })
        .then(result => (keepResult ? result : null))
        .finally(() => { finished = true; clearInterval(poll); });
    return {
        done,
        stop: ({ keep = true }: { keep?: boolean } = {}) => {
            keepResult = keep;
            evaluateOnAnalysisWorker('monteCarloStop', { runId }).catch(() => {});
        },
    };
}
