// Refinement method catalog and per-method configuration.
//
//   sqp        Bounded Sequential QP (second-order; hard MNT/MXT box)
//   dls        Damped Least Squares / Levenberg–Marquardt (local)
//   cg         Conjugate Gradient (local, gradient-only; large designs)
//   newton     Modified Newton (dense analytic Hessian; quadratic endgame)
//   newton-cg  Truncated Newton (matrix-free; scales to large stacks)
//   trust-region  Trust-region Newton with a projected search (box step; Needle's refiner)
//   dls-multi  DLS from N perturbed starts, keep best (local, escapes shallow mins)
//   de         Differential Evolution (global, gradient-free, worker-pool parallel)
//   sa         Simulated Annealing (global, gradient-free)
//   all        try every method, keep the best result (dls-multi last; slowest)
// CG is the most robust large-design local polisher; DE/SA are global explorers
// for poor/multimodal starts.
export const REFINE_METHODS = ['sqp', 'dls', 'cg', 'newton', 'newton-cg', 'trust-region', 'dls-multi', 'de', 'sa', 'all'];

// Order used by 'all'. dls-multi last (slowest).
export const ALL_ORDER = ['cg', 'dls', 'newton', 'newton-cg', 'sqp', 'trust-region', 'de', 'sa', 'dls-multi'];

// Fixed comparison budgets for Try all and the optimizer benchmark. The second-order
// methods (newton / newton-cg / sqp / trust-region) converge quadratically near
// the minimum, so they need far fewer steps than LM.
export const MAXITER_FOR: Partial<Record<string, number>> = { cg: 600, dls: 500, newton: 200, 'newton-cg': 200, sqp: 200, 'trust-region': 200, sa: 400, de: 250 };

// Methods whose runs draw random numbers. Their runs take a seed, which the
// Design History row keeps.
export const STOCHASTIC_METHODS = new Set(['de', 'sa', 'dls-multi']);

// Multi-start settings a run uses when none are given: restarts and the ±
// percentage each restart scales a free thickness by. The workers the
// multi-start and DE use at once default to the thread count the app
// recommends for this computer (settings.js).
export const DEFAULT_SETTINGS = Object.freeze({ nRestarts: 20, perturbPct: 30 });

// Fixed budget for comparing one of the methods, including each DLS restart.
export const defaultMaxIter = (method: string) => MAXITER_FOR[method] || 500;

export const cyclePresets = [1, 5, 10, 50] as const;
export type CycleChoice = { mode: 'automatic' | 'custom' | number; custom: number };

/** A null limit asks the engine to use the selected method's automatic stopping policy. */
export function cycleLimit({ mode, custom }: CycleChoice): number | null {
    if (mode === 'automatic') return null;
    return mode === 'custom' ? custom : mode;
}

// Unlocked layer count the surface mode exposes; parallel DE needs four.
export function countFreeVars(design: { surfaceMode?: string | null; frontLayers?: { locked?: boolean }[] | null; backLayers?: { locked?: boolean }[] | null } | null | undefined) {
    const sm = design?.surfaceMode || 'front_only';
    const cnt = (arr: { locked?: boolean }[] | null | undefined) => (arr || []).filter(l => !l.locked).length;
    if (sm === 'back_only') return cnt(design!.backLayers);
    if (sm === 'both_independent') return cnt(design!.frontLayers) + cnt(design!.backLayers);
    return cnt(design!.frontLayers);
}

/**
 * The end-of-run pill of a finished run: 'target' when the merit reached zero
 * to the six decimals shown, 'maxiter' when the optimizer worker reports that
 * the iteration cap cut the run off, otherwise 'stalled', the merit no longer
 * falling.
 */
export function endReasonFor(mf: number, workerReason: string | null | undefined) {
    if (mf < 1e-6) return 'target';
    return workerReason === 'maxiter' ? 'maxiter' : 'stalled';
}
