/**
 * Witness-chip monitoring worksheet for the report, from the same engine the
 * Monitor Worksheet window uses. The chip plan, the monitoring wavelengths and
 * the monitor settings are the window's own for the design, so the report
 * prints the table the window shows; without the window's values the shipped
 * defaults apply. Rows are in deposition order, so the step number is the layer
 * number the report prints elsewhere.
 */

import { sessionDefaults } from '../../../constants/analysisDefaults.js';
import { assignChips } from '../../monitoring/monoSim.ts';
import { depositedAsFront, depositedSide } from '../../monitoring/depositedSide.ts';
import { usableChipGlass } from '../../../components/windows/simulation/monitorWorksheet/chipGlass.js';
import { planForSteps } from '../../../components/windows/simulation/monitorWorksheet/sessionState.js';
import { evaluateOnAnalysisWorker } from '../../../components/windows/analysis/useAnalysisEvaluation.js';
import { materialName } from './engines.js';
import type { SavedDesign } from '../../io/newDesign.js';
import type { Side } from '../../../backend/types/Side.js';
type Monitor = { side?: Side; char: string; theta: number; polarization: string; chipMaterial?: string; witnessRatio: number; signalErrorPct: number; absSignalErrorPct: number; maxTerminationErrPct: number; chipByStep?: number[] | null; lambdaByStep?: number[] | null; layersPerChip: number };
type Row = { material: string } & Record<string, unknown>;

/**
 * @param {object} design
 * @param {object} [monitor]  the Monitor Worksheet window's values for the design, under
 *                            the window's own keys: `side`, `char`, `theta`, `polarization`,
 *                            `layersPerChip`, `witnessRatio`, `signalErrorPct`,
 *                            `absSignalErrorPct`, `maxTerminationErrPct`, `chipMaterial`,
 *                            `chipByStep`, `lambdaByStep`
 */
export async function computeWorksheet(design: SavedDesign, monitor?: Partial<Monitor> | null) {
  const v = { ...sessionDefaults('monitorWorksheet'), ...(monitor || {}) } as Monitor;
  const side = v.side ?? depositedSide(design);
  const deposited = depositedAsFront(design, side);
  const stepCount = deposited?.frontLayers?.length || 0;
  // A chip glass that resolves nowhere gives way to the substrate, as it does in the window.
  const { chipMaterial } = usableChipGlass(design, v.chipMaterial);
  const chipGlass = materialName(design, chipMaterial || design?.substrate?.material);
  const settings = {
    char: v.char, theta: v.theta, pol: v.polarization, chipGlass, witnessRatio: v.witnessRatio,
    signalErrorPct: v.signalErrorPct, absSignalErrorPct: v.absSignalErrorPct, maxTerminationErrPct: v.maxTerminationErrPct,
  };
  if (!stepCount) return { rows: [], chips: [], settings, side };
  const out = await evaluateOnAnalysisWorker('monitorWorksheet', {
    design: deposited,
    options: {
      char: v.char, theta: v.theta, pol: v.polarization, chipMaterial,
      witnessRatio: v.witnessRatio,
      chipByStep: planForSteps(v.chipByStep, stepCount) || assignChips(stepCount, v.layersPerChip),
      lambdaByStep: planForSteps(v.lambdaByStep, stepCount),
      signalErrorPct: v.signalErrorPct, absSignalErrorPct: v.absSignalErrorPct,
      maxTerminationErrPct: v.maxTerminationErrPct,
    },
  }) as { rows: Row[]; chips: unknown[]; error?: { message: string } };
  if (out.error) throw new Error(out.error.message);
  return {
    rows: out.rows.map(row => ({ ...row, materialName: materialName(design, row.material) })),
    chips: out.chips, settings, side,
  };
}
