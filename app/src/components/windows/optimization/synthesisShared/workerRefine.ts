/**
 * A single refinement pass off the UI thread, for the windows that refine a design they have
 * just changed: the Design Cleaner after a cleanup and Needle Manual after an insertion. The
 * pass is a refinement run of the backend, so the window keeps painting and taking input while
 * the steps run.
 *
 * A job is { method, operands, design, iters, dMin }: the method, the merit rows, the design,
 * the step budget and the thinnest any layer may get, nm. The run resolves with
 * { mfInitial, mfBest, design }, the design at the best point, and reports progress as
 * { step, iters, mf, frontLayers, backLayers }: the best merit so far and the layers of that
 * best point.
 */

import { runRefinement } from '../../../../utils/refinement/runRefinement.js';
import type { SavedLayer, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
type LayerLists<L extends SavedLayer> = { frontLayers: L[]; backLayers: L[] };
type Best<L extends SavedLayer> = LayerLists<L> & { mf: number | null };
type Job<D> = { design: D; operands: SavedMeritOperand[]; method: string; iters: number; dMin: number };
type Progress<L extends SavedLayer> = Best<L> & { step: number; iters: number };

// Runs `job` in the backend. Resolves when the run ends, or when `signal` aborts, with the best
// point it last reported; null when it aborts, or fails, before reporting a point. Rejects when
// the run cannot be made, for a row that cannot be evaluated.
export async function refineOffThread<L extends SavedLayer, D extends Partial<LayerLists<L>>>(job: Job<D> & { design: Partial<LayerLists<L>> }, _resolveMat: unknown, { signal, onProgress }: { signal?: AbortSignal; onProgress?: (progress: Progress<L>) => void } = {}) {
    if (signal && signal.aborted) return null;
    let mfInitial: number | null = null;
    let best: Best<L> | null = null;
    const result = await runRefinement<L>(job.design, job.operands, {
        method: job.method, maxIter: job.iters, minThickness: job.dMin,
    }, {
        signal,
        onProgress: (patch) => {
            if (patch.mfInitial != null) mfInitial = patch.mfInitial;
            if (!patch.best) return;
            best = { mf: patch.best.mf, frontLayers: patch.best.frontLayers, backLayers: patch.best.backLayers };
            if (onProgress) onProgress({ step: patch.iter ?? 0, iters: job.iters, ...best });
        },
    });
    if (result.stopReason === 'invalidOperand') throw new Error(result.message || 'a row cannot be evaluated');
    if (result.completed && result.frontLayers) {
        best = { mf: result.mf, frontLayers: result.frontLayers, backLayers: result.backLayers! };
        mfInitial = result.mfInitial ?? mfInitial;
    }
    return best && {
        mfInitial, mfBest: best.mf,
        design: { ...job.design, frontLayers: best.frontLayers, backLayers: best.backLayers },
    };
}
