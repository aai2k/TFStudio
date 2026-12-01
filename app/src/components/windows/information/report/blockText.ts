/**
 * Names and one-line summaries of blocks for the rail and the Add block list.
 * Pure: takes the `t.report.window` strings, the `t.units` symbols and a block.
 */

import { withDefaults } from '../../../../utils/report/blocks.js';
import { yScaleOf } from '../../analysis/opticalEvaluation/yScale.js';
import { DISPERSION_QUANTITY_KEYS } from '../../../../utils/report/sections/dispersion.js';
import { polText } from '../../../../utils/report/sections/format.js';
import { monteCarloReportSide, monteCarloReportViewName } from '../../../../utils/report/reportData/monteCarlo.js';
import type { MonteCarloReportSelection } from '../../../../utils/report/reportData/monteCarlo.js';
import type en from '../../../../constants/locales/en.js';
type Words = typeof en.report.window;
type Units = typeof en.units;
type Settings = { lambdaStart: number; lambdaEnd: number; thetas?: number[]; plot: string; tableStep: number; stackDiagram?: boolean; columns: string | number; extended?: boolean; groupPeriods?: boolean; table?: boolean; text?: string; curves?: Record<string, boolean>; yScale?: string; spectralUnit?: string; characteristic: string; illuminant: string; observer: string; theta: number; pol: string; polarization: string; target: string; side: string; quantities?: Record<string, boolean>; showPsi?: boolean; showDelta?: boolean; lambda?: number | null; envelope?: boolean } & MonteCarloReportSelection;

export function blockName(W: object, type: string) {
    return ((W as Words).blockNames as Record<string, string> | undefined)?.[type] || type;
}

const range = (s: Settings, units: Units) => `${s.lambdaStart}-${s.lambdaEnd} ${units.nm}`;
const angles = (list?: number[]) => (list || []).map(a => `${a}°`).join(', ');
const lambdaText = (W: Words, lambda: number | null | undefined, units: Units) => (lambda == null ? W.useRef : `${lambda} ${units.nm}`);

function plotAndTable(W: Words, s: Settings, points = false) {
    const parts: string[] = [];
    if (s.plot === 'none') parts.push(W.summaryNoPlot);
    parts.push(s.tableStep > 0 ? (points ? W.mcSummaryPoints(s.tableStep) : W.summaryTable(s.tableStep)) : W.summaryNoTable);
    return parts;
}

const SUMMARIES: Record<string, (W: Words, s: Settings, units: Units) => (string | null | undefined)[]> = {
    facts: (W, s) => (s.stackDiagram ? [W.stackDiagram] : []),
    layers: (W, s) => [
        s.columns === 'auto' ? W.auto : W.summaryColumns(s.columns),
        s.extended ? W.summaryExtended : null,
        s.groupPeriods ? W.summaryGrouped : null,
    ],
    materials: (W, s) => (s.table ? [W.asTable] : []),
    notes: (W, s) => [s.text && s.text.trim() ? W.summaryText : W.summaryDesignNotes],
    spectrum: (W, s, units) => [
        W.sourceWindows.spectrum, range(s, units), angles(s.thetas),
        Object.keys(s.curves || {}).filter(k => s.curves![k]).join(' '),
        s.yScale && s.yScale !== 'percent' ? yScaleOf(s.yScale).short : null,
        s.spectralUnit && s.spectralUnit !== 'nm' ? (units as Record<string, string>)[s.spectralUnit] : null,
        ...plotAndTable(W, s),
    ],
    color: (W, s) => [W.sourceWindows.color, s.characteristic, s.illuminant, `${s.observer}°`, `${s.theta}°`, polText(W, s.pol)],
    integrals: (W, s) => [W.sourceWindows.integrals, `${s.theta}°`, polText(W, s.polarization)],
    gdGdd: (W, s, units) => [
        W.sourceWindows.gdGdd, range(s, units), `${s.target} ${(W.sides as Record<string, string> | undefined)?.[s.side] || s.side}`, `${s.theta}°`, polText(W, s.pol),
        DISPERSION_QUANTITY_KEYS.filter(k => s.quantities?.[k]).map(k => (k === 'phase' ? W.phase : (W.dispersionNames as Record<string, string>)[k])).join(' '),
        ...plotAndTable(W, s),
    ],
    ellipsometry: (W, s, units) => [
        W.sourceWindows.ellipsometry, range(s, units), angles(s.thetas),
        [s.showPsi ? 'Ψ' : null, s.showDelta ? 'Δ' : null].filter(Boolean).join(' '), ...plotAndTable(W, s),
    ],
    efield: (W, s, units) => [W.sourceWindows.efield, lambdaText(W, s.lambda, units), `${s.theta}°`, polText(W, s.pol)],
    riProfile: (W, s, units) => [W.sourceWindows.riProfile, lambdaText(W, s.lambda, units)],
    monteCarlo: (W, s) => [
        monteCarloReportViewName(s.mcView ?? 'spectrum', W), s.mcSide ? monteCarloReportSide(s.mcSide, W) : null,
        s.mcViewKey ? null : W.mcLatestResult, s.envelope ? W.envelope : null, ...plotAndTable(W, s, s.mcView === 'field'),
    ],
    worksheet: W => [W.sourceWindows.worksheet, W.asInWindow],
};

/** One line describing the block's settings, or '' for a block without any. */
export function blockSummary(W: object, block: { type: string; settings: object }, units: object) {
    const make = SUMMARIES[block.type];
    if (!make) return '';
    return make(W as Words, withDefaults(block.type, block.settings) as Settings, units as Units).filter(part => part != null && part !== '').join(' · ');
}
