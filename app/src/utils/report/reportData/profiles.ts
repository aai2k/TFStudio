/**
 * Depth-resolved section data: ellipsometry spectrum Ψ(λ)/Δ(λ), refractive-index
 * profile n(z), and electric-field profile |E(z)|².
 */

import { computeRIProfile } from '../../physics/thinFilmMath.js';
import { designMaterialLookup } from '../../materials/designMaterials.js';
import { evaluateOnAnalysisWorker } from '../../../components/windows/analysis/useAnalysisEvaluation.js';
import { mediumId } from './engines.js';
import type { SavedDesign } from '../../io/newDesign.js';
type Options = { lambdaStart?: number; lambdaEnd?: number; lambdaStep?: number; thetas?: number[]; aoi?: number; lambda?: number; theta?: number; pol?: string };
type EllipsometrySweep = { x: number[]; psi?: (number | null)[]; delta?: (number | null)[] };
type Field = { incidentIndex: number; s?: Record<string, unknown>; p?: Record<string, unknown>; avg?: Record<string, unknown> };

// The one coated side these blocks read: the back of a design coated on the back alone, lit from
// the exit medium, and the front of any other, as the PSI and EFMX merit rows and the Electric
// Field window read it. The layers run in the order light meets them, from that medium to the
// substrate.
function litSide(design: SavedDesign) {
  if (design.surfaceMode !== 'back_only') return { name: 'front', medium: design.incidentMedium, layers: design.frontLayers || [] };
  return { name: 'back', medium: design.exitMedium, layers: [...(design.backLayers || [])].reverse() };
}

// ── Ellipsometry spectrum Ψ(λ), Δ(λ) per AOI ────────────────────────────────
export async function computeEllipsometrySpectrum(design: SavedDesign, opts: Options = {}) {
  const { lambdaStart = 400, lambdaEnd = 800, lambdaStep = 5 } = opts;
  if (!(lambdaStep > 0)) throw new Error(`Wavelength step must be positive: ${lambdaStep} nm`);
  const thetas = (opts.thetas && opts.thetas.length) ? opts.thetas
               : (opts.aoi != null ? [opts.aoi] : [65]);
  const side = litSide(design).name;
  // Δ in the Azzam-Bashara sign the Ellipsometry window opens in.
  const sweeps = await Promise.all(thetas.map(thetaDeg => evaluateOnAnalysisWorker('ellipsometrySweeps', {
    designs: [design],
    options: { mode: 'spectral', side, lambdaStart, lambdaEnd, lambdaStep, thetaDeg, deltaConvention: 'azzam' },
  }))) as [EllipsometrySweep][];
  const nan = (values: (number | null)[] | undefined) => (values || []).map(value => (value == null ? NaN : value));
  return {
    lambda: sweeps[0]![0].x,
    series: sweeps.map(([sweep], k) => ({ theta: thetas[k], psi: nan(sweep.psi), delta: nan(sweep.delta) })),
  };
}

// ── Refractive-index profile n(z) ───────────────────────────────────────────
export function computeRiProfile(design: SavedDesign, opts: Options = {}) {
  const resolveMaterial = designMaterialLookup(design);
  const lam = opts.lambda ?? design.referenceWavelength ?? 550;
  const side = litSide(design);
  // getNK() returns a complex pair [re, im]; computeRIProfile wants { n, k }.
  const [n0n, n0k] = resolveMaterial(mediumId(side.medium)).getNK(lam);
  const [nsn, nsk] = resolveMaterial(design.substrate?.material).getNK(lam);
  const layers = side.layers
    .filter(l => l.material && l.thickness! > 0)
    .map(l => { const material = resolveMaterial(l.material);
                const [nr, nk] = material.getNK(lam);
                return { n: nr, k: nk, d: l.thickness!, name: material.name || l.material }; });
  const prof = computeRIProfile({ n: n0n, k: n0k }, { n: nsn, k: nsk }, layers);
  return prof ? { lambda: lam, ...prof } : { lambda: lam, z: [], n: [], k: [], layerBounds: [] };
}

// ── Electric-field profile |E(z)|² ──────────────────────────────────────────
// `pol` is 's', 'p' or 'avg', the mean of the s and p fields, sampled as the Electric Field
// window samples them.
export async function computeEField(design: SavedDesign, opts: Options = {}) {
  const lam = opts.lambda ?? design.referenceWavelength ?? 550;
  const theta = opts.theta ?? 0;
  const pol = opts.pol === 'p' || opts.pol === 'avg' ? opts.pol : 's';
  const side = litSide(design).name;
  const [field] = await evaluateOnAnalysisWorker('fieldProfiles', {
    designs: [design], options: { lambda: lam, theta, pol, side },
  }) as [Field | null];
  const profile = field?.[pol];
  if (!field || !profile) return { lambda: lam, theta, pol, incidentIndex: NaN, z: [], e2: [] };
  // The incident index sets the absolute scale of the field, so the report can draw the same
  // quantity the E-field window does.
  return { lambda: lam, theta, pol, incidentIndex: field.incidentIndex, ...profile };
}
