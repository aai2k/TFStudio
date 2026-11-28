/**
 * The spectrum of a design under a deviation, worked out by the backend (the analysis
 * `opticalSpectra`) on the design the deviation makes (perturb.js).
 */

import { BASE_ENVIRONMENT } from '../../environments/environments.js';
import { deviatedDesign } from './perturb.js';
import type { MaterialResolver } from './perturb.js';
import type { SavedDesign } from '../../io/newDesign.js';
import type { Deviation } from './deviationSpec.js';

/**
 * The backend request for the spectra of `design` under each deviation of `deviations`, in
 * environment `envId`, scored as `evalMode` ('front' | 'back' | 'total') says, over the
 * wavelength range of `params` at its angle: `{ lambdaStart, lambdaEnd, lambdaStep, theta }`.
 *
 * @throws {MaterialHasNoIndexError} for an offset in optical units on a material with no index at
 *         the design's reference wavelength
 */
export function deviatedSpectraRequest({ design, params, deviations, evalMode, resolveMat, envId = BASE_ENVIRONMENT }: { design: SavedDesign; params: { lambdaStart: number; lambdaEnd: number; lambdaStep: number; theta?: number | null }; deviations: Deviation[]; evalMode: string; resolveMat: MaterialResolver; envId?: string }) {
    const designs = deviations.map(deviation => deviatedDesign(design, deviation, resolveMat, envId));
    return {
        designs,
        evalModes: designs.map(() => evalMode),
        params: {
            lambdaStart: params.lambdaStart, lambdaEnd: params.lambdaEnd,
            lambdaStep: params.lambdaStep, thetas: [params.theta ?? 0],
        },
    };
}

/**
 * The spectrum of design `index` of an answer to deviatedSpectraRequest: `{ lambda, T, R, A, Ts,
 * Rs, As, Tp, Rp, Ap }` in fractions, or null when the answer has none for it.
 */
type Series = Record<string, number[]>;
export function deviatedSpectrumOf(answer: { lambda: number[]; series: Series[] }[] | null | undefined, index = 0) {
    const one = answer?.[index];
    const series = one?.series?.[0];
    if (!series) return null;
    return {
        lambda: one.lambda,
        T: series.T, R: series.R, A: series.A,
        Ts: series.Ts, Rs: series.Rs, As: series.As,
        Tp: series.Tp, Rp: series.Rp, Ap: series.Ap,
    };
}
