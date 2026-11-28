/**
 * Systematic Deviations: a global or per-material perturbation of the design (thickness scale and
 * offset, Δn and Δk), and the sweep of one parameter over a range. The perturbation is made on
 * the design (perturb.js) and the spectra are worked out by the backend (spectrum.js).
 */

export {
    emptyDeviation, THICKNESS_OFFSET_UNITS, cloneDeviation, isIdentityDeviation,
} from './systematicDeviations/deviationSpec.js';
export { enumerateUniqueMaterials } from './systematicDeviations/materials.js';
export { deviatedDesign } from './systematicDeviations/perturb.js';
export { deviatedSpectraRequest, deviatedSpectrumOf } from './systematicDeviations/spectrum.js';
export { applyParamValue } from './systematicDeviations/sweepParams.js';

import { cloneDeviation } from './systematicDeviations/deviationSpec.js';
import { deviatedSpectraRequest } from './systematicDeviations/spectrum.js';
import { applyParamValue } from './systematicDeviations/sweepParams.js';

/**
 * The request for a sweep: `sweep.param` varied linearly across [from, to] in `steps`
 * uniformly spaced points (at least 2), each made on `baseDev`, which is not changed.
 *
 * @param {object} req  { design, params, baseDev, sweep: {param, from, to, steps}, evalMode,
 *                      resolveMat, envId }
 * @returns {{paramValues: number[], request: object}} the swept values and the backend request
 *          for the spectrum at each (deviatedSpectraRequest)
 */
type SpectrumRequest = Parameters<typeof deviatedSpectraRequest>[0];
type Sweep = { param: Parameters<typeof applyParamValue>[1]; from: number; to: number; steps?: number };
type SweepRequest = Omit<SpectrumRequest, 'deviations'> & {
    baseDev: Parameters<typeof cloneDeviation>[0];
    sweep: Sweep;
};
type SpectrumAnswer = { lambda: number[]; series: { T: number[]; R: number[]; A: number[] }[] }[];

export function deviationSweepRequest({ design, params, baseDev, sweep, evalMode, resolveMat, envId }: SweepRequest) {
    const steps = Math.max(2, Math.floor(sweep?.steps || 11));
    const from = Number.isFinite(sweep?.from) ? sweep.from : 0;
    const to = Number.isFinite(sweep?.to) ? sweep.to : 1;
    const paramValues = Array.from({ length: steps }, (_, i) => from + (to - from) * (i / (steps - 1)));
    const deviations = paramValues.map(value => applyParamValue(cloneDeviation(baseDev), sweep.param, value));
    return { paramValues, request: deviatedSpectraRequest({ design, params, deviations, evalMode, resolveMat, envId }) };
}

/**
 * The 2-D arrays of a sweep from the backend's answer to its request, shape [steps × nLambda],
 * indexed [paramIndex][λIndex]: `{ paramValues, lambda, T2D, R2D, A2D }`.
 */
export function sweepResultOf(paramValues: number[], answer: SpectrumAnswer) {
    const series = paramValues.map((_, i) => answer[i]!.series[0]!);
    return {
        paramValues, lambda: answer[0]!.lambda,
        T2D: series.map(s => s.T), R2D: series.map(s => s.R), A2D: series.map(s => s.A),
    };
}
