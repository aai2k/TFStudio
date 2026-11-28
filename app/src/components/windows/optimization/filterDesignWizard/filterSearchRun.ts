import { evaluateOnAnalysisWorker } from '../../analysis/useAnalysisEvaluation.js';

// How often the backend is asked what the search has found.
const PROGRESS_MS = 150;

/**
 * One integer search on the backend (`filterSearchRun`), the whole of it the backend's: the
 * descent, the restarts and the merit. `request` is the wizard's request (`filterRequest`), `search`
 * the settings of the search, `{ cavities, seedMirror, seedSpacer, symMirrors, symCavities,
 * restarts, rngSeed }`. The result is the same for the same seed on any computer.
 *
 * `onProgress({ candidates, iteration })` hears what has been found while the search goes.
 * `done` resolves to `{ candidates, iteration }` when the search ends, or rejects with its error.
 * stop() asks the search to end with what it has.
 *
 * Returns { done, stop }.
 * @param {Record<string, unknown>} request
 * @param {unknown} search
 * @param {(progress: unknown) => void} [onProgress]
 */
export function startFilterSearch(request: Record<string, unknown>, search: unknown, onProgress: (progress: unknown) => void = () => {}) {
    const runId = `filter-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let finished = false;
    const poll = setInterval(() => {
        evaluateOnAnalysisWorker('filterSearchProgress', { runId })
            .then((progress: unknown) => { if (progress && !finished) onProgress(progress); })
            .catch(() => {});
    }, PROGRESS_MS);
    const done = evaluateOnAnalysisWorker('filterSearchRun', { ...request, search, runId })
        .finally(() => { finished = true; clearInterval(poll); });
    return {
        done,
        stop: () => { evaluateOnAnalysisWorker('filterSearchStop', { runId }).catch(() => {}); },
    };
}
