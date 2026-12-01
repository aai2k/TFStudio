/**
 * Shared report engines: material resolution, the design's evaluation mode, and the spectrum sweep
 * that every section-data computation builds on. The spectrum is the backend's, the one the
 * analysis windows read, so the report sees identical n, k and identical spectra.
 */

import { evaluateOnAnalysisWorker } from '../../../components/windows/analysis/useAnalysisEvaluation.js';
import { resolveEvalMode } from '../../physics/evalMode.js';
import { designMaterialLookup } from '../../materials/designMaterials.js';
import type { SavedDesign } from '../../io/newDesign.js';
type Medium = string | { material?: string } | null | undefined;
type Options = { lambdaStart?: number; lambdaEnd?: number; lambdaStep?: number; wavenumberStep?: number; evenIn?: string; thetas?: number[]; aoi?: number; pol?: string };
type Sweep = { lambda?: number[]; series: ({ theta: number } & Record<string, number | (number | null)[] | undefined>)[] };

// ── Material resolution ─────────────────────────────────────────────────────
// The helper every analysis window uses, so the report sees the same n, k as the live tools.
export function resolveMaterial(design: SavedDesign, id: string | null | undefined) {
  return designMaterialLookup(design)(id);
}

export function materialName(design: SavedDesign, id: Medium) {
  return resolveMaterial(design, mediumId(id))?.name || mediumId(id) || '—';
}

// A medium field may be a plain id string ('Air') or an object { material }.
export function mediumId(m: Medium) {
  if (m && typeof m === 'object') return m.material;
  return m;
}

/** Evaluation mode for a design: 'front' | 'back' | 'total'. */
export function designEvalMode(design: SavedDesign) {
  return resolveEvalMode(design);
}

// ── Spectrum sweep (per-AOI series) ─────────────────────────────────────────
// Resolves to { lambda:[…], series:[{ theta, R,T,A, Rs,Ts,As, Rp,Tp,Ap }], evalMode }, the shape of
// Optical Evaluation's so a section can reuse the curves. When s or p is requested, R/T/A
// carry the selected polarization. With a cone set on the design, each
// angle is the cone axis and its spectrum is the average over the cone, as Optical Evaluation,
// Integral Values and Color Evaluation compute it. `evenIn` and `wavenumberStep` pick the grid: a
// spectrum read in cm⁻¹, THz or eV is sampled evenly in wavenumber, as the window does.
export async function buildSpectrum(design: SavedDesign, opts: Options = {}) {
  const { lambdaStart = 400, lambdaEnd = 800, lambdaStep = 2, wavenumberStep, evenIn } = opts;
  // Accept either a `thetas` list (multi-AOI) or a single `aoi` (wizard option).
  const thetas = (opts.thetas && opts.thetas.length) ? opts.thetas
               : (opts.aoi != null ? [opts.aoi] : [0]);
  const evalMode = designEvalMode(design);
  const [answer] = await evaluateOnAnalysisWorker('opticalSpectra', {
    designs: [design], evalModes: [evalMode],
    params: { lambdaStart, lambdaEnd, lambdaStep, wavenumberStep, evenIn, thetas },
  }) as [Sweep];
  const nan = (values: number | (number | null)[] | undefined) => ((values || []) as (number | null)[]).map(value => (value == null ? NaN : value));
  const suffix = opts.pol === 's' || opts.pol === 'p' ? opts.pol : '';
  return {
    lambda: answer.lambda || [],
    series: answer.series.map(series => ({
      theta: series.theta,
      R: nan(series[`R${suffix}`]), T: nan(series[`T${suffix}`]), A: nan(series[`A${suffix}`]),
      Rs: nan(series.Rs), Ts: nan(series.Ts), As: nan(series.As),
      Rp: nan(series.Rp), Tp: nan(series.Tp), Ap: nan(series.Ap),
    })),
    evalMode,
  };
}
