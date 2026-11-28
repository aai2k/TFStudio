/**
 * Phase dispersion of a coating for the report: phase, group delay, group delay dispersion,
 * chromatic dispersion coefficient and third-order dispersion against wavelength, from the same
 * analytic evaluation the Group Delay window uses, read from the backend on the block's own grid.
 */

import { buildLambdaGrid, chromaticDispersionCoefficient } from '../../physics/thinFilmMath.js';
import { evaluateOnAnalysisWorker } from '../../../components/windows/analysis/useAnalysisEvaluation.js';
import type { SavedDesign } from '../../io/newDesign.js';
type Settings = { lambdaStart?: number; lambdaEnd?: number; lambdaStep?: number; theta?: number; target?: string; pol?: string; side?: string };
type Value = { valid: boolean; phaseDeg?: number | null; gd?: number | null; gdd?: number | null; tod?: number | null };

/**
 * @param {object} design
 * @param {object} s  { lambdaStart, lambdaEnd, lambdaStep, theta, target: 'R'|'T',
 *                      pol: 'avg'|'s'|'p', side: 'front'|'back' }
 * @returns {Promise<{ lambda, phaseDeg, gd, gdd, cdc, tod, invalid: number, side, target, pol, theta }>}
 *          gd in fs, gdd in fs², cdc in fs/nm, tod in fs³
 */
export async function computeGdGdd(design: SavedDesign, s: Settings) {
  const { lambdaStart = 400, lambdaEnd = 800, lambdaStep = 1, theta = 0, target = 'R', pol = 'avg', side = 'front' } = s;
  if (!(lambdaStep > 0)) throw new Error(`Wavelength step must be positive: ${lambdaStep} nm`);
  const lambda = buildLambdaGrid(lambdaStart, lambdaEnd, lambdaStep);
  const { values } = await evaluateOnAnalysisWorker('plotPoints', {
    designs: [design],
    points: lambda.map(wavelength => ({ design: 0, lambda: wavelength, theta })),
    quantity: { family: 'phase', side, polarization: pol, response: target },
  }) as { values: Value[] };
  const pick = (key: 'phaseDeg' | 'gd' | 'gdd' | 'tod') => values.map(v => (v.valid && v[key] != null ? v[key]! : NaN));
  const gdd = pick('gdd');
  return {
    lambda,
    phaseDeg: pick('phaseDeg'), gd: pick('gd'), gdd, tod: pick('tod'),
    cdc: gdd.map((value, i) => chromaticDispersionCoefficient(value, lambda[i]!)),
    invalid: values.filter(v => !v.valid).length,
    side, target, pol, theta,
  };
}
