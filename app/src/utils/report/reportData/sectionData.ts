/**
 * Per-section data computations that reduce to tables/scalars: color, integral
 * values, qualifiers verdict, design summary, and the merit-operand list.
 */

import { colorReport, COLOR_RANGE_NM } from '../../physics/colorimetry.js';
import { DEFAULT_INTEGRALS, buildMfePresetList } from '../../physics/integralValues.js';
import { aggregateVerdict, evaluatedStacks, coatedThickness } from '../../synthesis/qualifiers.js';
import { evaluateSpecification } from '../../environments/environmentSpecification.js';
import type { CheckResult } from '../../environments/environmentSpecification.js';
import { evaluateOnAnalysisWorker } from '../../../components/windows/analysis/useAnalysisEvaluation.js';
import { designMaterialLookup } from '../../materials/designMaterials.js';
import { resolveColor } from '../../materials/catalogManager.js';
import { materialName, buildSpectrum } from './engines.js';
import { sessionDefaults } from '../../../constants/analysisDefaults.js';
import { exposedRgb } from '../../../components/windows/analysis/colorEvaluation/colorModel.js';
import type { SavedDesign, SavedLayer, SavedMeritOperand } from '../../io/newDesign.js';

type Options = { characteristic?: string; pol?: string; theta?: number; aoi?: number; observer?: string; illuminant?: string; step?: number; exposure?: string; defs?: { key: string; label?: string }[] };
type Operand = SavedMeritOperand & { lambdaStart?: number | null; lambdaEnd?: number | null; aoi?: number | null; pol?: string; target?: number | null; cmp?: string | null; comment?: string; color?: unknown; illuminant?: unknown; observer?: unknown };
type IntegralValue = { value: number | null; min: number | null; max: number | null; lamAtMin: number | null; lamAtMax: number | null; lamMin: number | null; lamMax: number | null };

// ── Color ───────────────────────────────────────────────────────────────────
// The spectrum is computed on the colour band every `step` nm and the colour is
// integrated over every point of it, as the Color Evaluation window does. `rgb`
// is the patch at the block's exposure, as the window shows it.
export async function computeColor(design: SavedDesign, opts: Options = {}) {
  const { characteristic = 'R', pol = 'avg', theta = 0,
          observer = '2', illuminant = 'D65', step = 1, exposure } = opts;
  const spec = await buildSpectrum(design, {
    lambdaStart: COLOR_RANGE_NM[0], lambdaEnd: COLOR_RANGE_NM[1], lambdaStep: step, thetas: [theta], pol,
  });
  const response = { lambda: spec.lambda, values: spec.series[0]![characteristic === 'T' ? 'T' : 'R'] };
  const report = colorReport(response, { observer, illuminant });
  return { characteristic, pol, theta, observer, illuminant, exposure, report, rgb: exposedRgb(report as unknown as Parameters<typeof exposedRgb>[0], exposure as string) };
}

// ── Integral values (Tvis / Tsol / TUV / TNIR …) ────────────────────────────
// The Integral Values window's grid at `theta` and `polarization`, so a narrow
// band, which a coarse step would miss or land on, prints the value the window
// shows.
export function integralGrid(theta: number, polarization: string) {
  const { lambdaStart, lambdaEnd, lambdaStep } = sessionDefaults('integralValues') as { lambdaStart: number; lambdaEnd: number; lambdaStep: number };
  return { lambdaStart, lambdaEnd, lambdaStep, theta, polarization };
}

// The spectrum at `theta` and `pol` on the Integral Values window's grid, and the integral of each
// definition of `defs` on it, which the backend works out as it does for that window.
export async function computeIntegrals(design: SavedDesign, opts: Options = {}) {
  const { pol = 'avg', defs = DEFAULT_INTEGRALS } = opts;
  const theta = opts.theta ?? opts.aoi ?? 0;
  const { lambdaStart, lambdaEnd, lambdaStep } = integralGrid(theta, pol);
  const spec = await buildSpectrum(design, { lambdaStart, lambdaEnd, lambdaStep, thetas: [theta], pol });
  const s0 = spec.series[0] || { T: [], R: [], A: [] };
  const wanted = new Set(defs.map(def => def.key));
  const definitions = buildMfePresetList([]).filter(def => wanted.has(def.key));
  const [values] = await evaluateOnAnalysisWorker('integralValues', {
    spectra: [{ lambda: spec.lambda, T: s0.T, R: s0.R, A: s0.A }],
    definitions: definitions.map(({ key, char, sourceSpec, detectorSpec, band }) => ({ key, char, sourceSpec, detectorSpec, band })),
  }) as [Record<string, IntegralValue>];
  const nan = (value: number | null) => (value == null ? NaN : value);
  const read = Object.fromEntries(Object.entries(values).map(([key, v]) => [key, {
    ...v, value: nan(v.value), min: nan(v.min), max: nan(v.max),
    lamAtMin: nan(v.lamAtMin), lamAtMax: nan(v.lamAtMax), lamMin: nan(v.lamMin), lamMax: nan(v.lamMax),
  }]));
  return { defs, values: read, theta, pol };
}
// ── Qualifiers verdict ──────────────────────────────────────────────────────
// `given` is the design's results worked out on the analysis worker, each check
// at its own Step; without them the checks are evaluated here at their default
// steps, which a fine Step cannot slow down. Either way each check is judged in
// every environment it is judged in (environmentSpecification.js).
export async function computeQualifiers(design: SavedDesign, given: object[] | null = null) {
  const quals = design.qualifiers || [];
  const check = (checked: SavedDesign, qualifiers: object[], options: { coarse?: boolean }) => evaluateOnAnalysisWorker(
    'qualifierChecks', { design: checked, qualifiers, coarse: !!options?.coarse });
  const results = given as CheckResult[] | null || await evaluateSpecification(quals, design, { coarse: true }, check);
  const verdict = aggregateVerdict(results);
  return { qualifiers: quals, results, verdict };
}

// ── Design summary (layer table + totals + materials) ───────────────────────
// Each layer carries the optical-thickness family at the reference wavelength:
//   OT   = n·d                 (optical thickness, nm)
//   QWOT = n·d / (λref/4)      (quarter-wave optical thickness, dimensionless)
//   FWOT = n·d / λref          (full-wave optical thickness, dimensionless)
// The stacks listed are the ones the design is evaluated with, and the total is
// the coated sides' thickness its TT row reads (coatedThickness).
export function designSummary(design: SavedDesign) {
  const resolveMaterial = designMaterialLookup(design);
  const { front, back } = evaluatedStacks(design) as { front: SavedLayer[]; back: SavedLayer[] };
  const lamRef = design.referenceWavelength ?? 550;
  const frontThk = front.reduce((s, l) => s + (l.thickness || 0), 0);
  const backThk  = back.reduce((s, l) => s + (l.thickness || 0), 0);

  // The display color is the same one the Design Editor and the analysis
  // plots use, so the stack diagram in the report matches the app.
  const colorOf = (id: string | undefined) => { try { return resolveColor(resolveMaterial(id)); } catch (_) { return '#999999'; } };

  const layerRow = (l: SavedLayer, i: number) => {
    const d = l.thickness ?? 0;
    let nRef = NaN;
    try { const [nr] = resolveMaterial(l.material).getNK(lamRef); nRef = nr; } catch (_) {}
    const ot = isFinite(nRef) ? nRef * d : NaN;
    return {
      index: i + 1, materialId: l.material, material: materialName(design, l.material),
      color: colorOf(l.material),
      thickness: d, locked: !!l.locked,
      n: nRef, ot, qwot: isFinite(ot) ? ot / (lamRef / 4) : NaN,
      fwot: isFinite(ot) ? ot / lamRef : NaN,
    };
  };

  const matIds = new Set<string>();
  [...front, ...back].forEach(l => { if (l.material) matIds.add(l.material); });
  const materials = [...matIds].map(id => {
    const m = resolveMaterial(id);
    let n = NaN, k = NaN;
    try { const [nr, ni] = m.getNK(lamRef); n = nr; k = ni; } catch (_) {}
    return { id, name: m?.name || id, n, k, color: colorOf(id) };
  });
  const substrateColor = colorOf(design.substrate?.material);

  return {
    name: design.name || '—',
    incidentMedium: materialName(design, design.incidentMedium),
    substrate: materialName(design, design.substrate?.material),
    substrateColor,
    substrateThickness: design.substrate?.thickness ?? null,  // mm
    exitMedium: materialName(design, design.exitMedium),
    referenceWavelength: lamRef,
    surfaceMode: design.surfaceMode || 'front_only',
    // Numbered as the Design Editor numbers them: layer 1 is next to the
    // substrate on both sides. Front layers are stored incident-side first, so
    // they are reversed here; back layers are stored substrate first.
    front: [...front].reverse().map(layerRow),
    back: back.map(layerRow),
    frontCount: front.length, backCount: back.length,
    frontThickness: frontThk, backThickness: backThk,
    totalThickness: coatedThickness(design),
    materials,
    notes: design.notes || '',
  };
}

// ── Merit-function operands (table only — no re-evaluation) ──────────────────
// A row also carries the arguments its own type reads instead of a wavelength
// band: the total-thickness comparison, a comment, the rows a math operand
// references, or a colour row's quantity, illuminant and observer. References resolve to row numbers here because operand ids are
// opaque and the printed table has no other way to name a row.
export function meritOperandsSummary(design: SavedDesign) {
  const operands = (design.meritOperands || []) as Operand[];
  const rowNumberOf = new Map(operands.map((op, i) => [op.id, i + 1]));
  return operands.map((op, i) => ({
    index: i + 1,
    type: op.type || '—',
    lambdaStart: op.lambdaStart ?? null,
    lambdaEnd: op.lambdaEnd ?? null,
    aoi: op.aoi ?? 0,
    pol: op.pol || 'avg',
    target: op.target ?? null,
    weight: op.weight ?? 1,
    cmp: op.cmp || null,
    comment: op.comment || '',
    ref1: rowNumberOf.get(op.refId ?? op.refId1) ?? null,
    ref2: rowNumberOf.get(op.refId2) ?? null,
    color: op.color ?? null,
    illuminant: op.illuminant ?? null,
    observer: op.observer ?? null,
  }));
}
