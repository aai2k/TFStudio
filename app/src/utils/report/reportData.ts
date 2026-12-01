/**
 * Report data layer.
 *
 * Gathers every numeric result a report block can display, by asking the backend for the SAME
 * numbers the analysis windows show:
 *   - spectrum         → analysis opticalSpectra
 *   - CIE colour       → colorimetry.colorReport on that spectrum
 *   - Integral values  → analysis integralValues on that spectrum
 *   - Qualifiers       → environmentSpecification.evaluateSpecification over qualifierChecks
 *   - n(z) profile     → thinFilmMath.computeRIProfile; |E(z)|² → analysis fieldProfiles
 *   - Ψ and Δ          → analysis ellipsometrySweeps
 *   - Phase dispersion → analysis plotPoints
 *   - Monitoring worksheet → analysis monitorWorksheet
 *
 * A Monte-Carlo run is not repeated here: the block prints the last run the
 * Monte-Carlo window made for the design, handed in through `external`. The
 * monitoring worksheet is built on the chip plan and monitor settings the
 * Monitor Worksheet window holds for the design, handed in the same way. So are
 * the Specification results at the fine step the Specification window shows;
 * until they arrive the block evaluates the checks at the default step.
 *
 * Nothing here touches React or the DOM.
 */

import { designEvalMode, buildSpectrum } from './reportData/engines.js';
import {
  computeColor, computeIntegrals, computeQualifiers, designSummary, meritOperandsSummary,
} from './reportData/sectionData.js';
import {
  computeEllipsometrySpectrum, computeRiProfile, computeEField,
} from './reportData/profiles.js';
import { computeGdGdd } from './reportData/dispersion.js';
import { computeWorksheet } from './reportData/worksheet.js';
import { selectReportMonteCarlo } from './reportData/monteCarlo.js';
import { withDefaults } from './blocks.js';
import { gridEvenIn } from '../physics/spectralAxis.js';
import type { SavedDesign } from '../io/newDesign.js';
import type { MonteCarloReportRun, MonteCarloReportSelection } from './reportData/monteCarlo.js';
type Settings = { lambdaStart: number; lambdaEnd: number; lambdaStep: number; wavenumberStep?: number; spectralUnit: string; thetas: number[]; theta: number; polarization: string; pol: string; lambda?: number | null } & MonteCarloReportSelection;
type Block = { id: string; type: string; on: boolean; settings?: object | null };
type External = { specification?: (design: SavedDesign) => object[] | null; worksheet?: (design: SavedDesign) => Parameters<typeof computeWorksheet>[1]; monteCarlo?: (design: SavedDesign, settings: MonteCarloReportSelection) => readonly MonteCarloReportRun[] | { result: MonteCarloReportRun } | null };

export {
  resolveMaterial, materialName, designEvalMode, buildSpectrum,
} from './reportData/engines.js';
export {
  computeColor, computeIntegrals, computeQualifiers, designSummary, meritOperandsSummary,
} from './reportData/sectionData.js';
export {
  computeEllipsometrySpectrum, computeRiProfile, computeEField,
} from './reportData/profiles.js';

// One computation per block type that needs one, taking the design, the
// block's settings and the external results. Blocks that only format the
// design (title, facts, layers, materials, notes, signatures) have no entry.
const COMPUTE: Record<string, (design: SavedDesign, settings: Settings, external: External) => unknown> = {
  spectrum:     (design, s) => buildSpectrum(design, {
    lambdaStart: s.lambdaStart, lambdaEnd: s.lambdaEnd, lambdaStep: s.lambdaStep,
    wavenumberStep: s.wavenumberStep, evenIn: gridEvenIn(s.spectralUnit), thetas: s.thetas,
  }),
  color:        (design, s) => computeColor(design, s),
  integrals:    (design, s) => computeIntegrals(design, { theta: s.theta, pol: s.polarization }),
  qualifiers:   (design, _s, external) => computeQualifiers(design, external.specification?.(design)),
  merit:        (design) => meritOperandsSummary(design),
  riProfile:    (design, s) => computeRiProfile(design, { lambda: s.lambda ?? undefined }),
  efield:       (design, s) => computeEField(design, { lambda: s.lambda ?? undefined, theta: s.theta, pol: s.pol }),
  ellipsometry: (design, s) => computeEllipsometrySpectrum(design, {
    lambdaStart: s.lambdaStart, lambdaEnd: s.lambdaEnd, lambdaStep: s.lambdaStep, thetas: s.thetas,
  }),
  gdGdd:        (design, s) => computeGdGdd(design, s),
  worksheet:    (design, _s, external) => computeWorksheet(design, external.worksheet?.(design)),
  monteCarlo:   (design, s, external) => {
    const source = external.monteCarlo?.(design, s);
    return selectReportMonteCarlo(source && 'result' in source ? [source.result] : source ?? [], s, design);
  },
};

/**
 * Everything the enabled `blocks` need for one design.
 *
 * Results are keyed by block id, since two blocks of one type may carry
 * different settings. A failure is isolated to its block, so one bad section
 * never aborts the report.
 *
 * @param {object} design
 * @param {object[]} blocks
 * @param {object} [external]  what other windows hold: `monteCarlo(design)` returns
 *                             the runs from open copies of Monte Carlo, one `{ result }`, or null;
 *                             `worksheet(design)` returns the Monitor Worksheet window's values;
 *                             `specification(design)` returns the design's Specification
 *                             results at the fine step, or null;
 * @returns {{ summary: object, evalMode: string, blocks: Object<string, object> }}
 */
export async function gatherDesignData(design: SavedDesign, blocks: Block[], external: External = {}) {
  const data: { summary: ReturnType<typeof designSummary>; evalMode: ReturnType<typeof designEvalMode>; blocks: Record<string, unknown> } = { summary: designSummary(design), evalMode: designEvalMode(design), blocks: {} };
  await Promise.all(blocks.map(async (block) => {
    if (!block.on) return;
    const compute = COMPUTE[block.type];
    if (!compute) return;
    try { data.blocks[block.id] = await compute(design, withDefaults(block.type, block.settings) as Settings, external); }
    catch (e) { data.blocks[block.id] = { error: (e as Error).message || String(e) }; }
  }));
  return data;
}
