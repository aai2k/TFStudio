/**
 * Table- and plot-based block builders: color, integrals, qualifiers, merit
 * operands, n(z) profile, field profile, notes and signatures.
 *
 * Each takes the block context { design, data, block, settings, tr, designName }
 * and returns one <section>'s HTML. A block whose data carries an `{ error }`
 * renders a note instead.
 */

import { lineChartSVG, escapeHtml } from '../svgChart.js';
import { withDefaults } from '../blocks.js';
import {
  componentOf, incidentAmplitudeVpm, plotValue, yAxisTitle,
} from '../../../components/windows/analysis/eFieldEvaluation/yScale.js';
import {
  isBlank, isColor, isConstant, isConstraint, isDmfs, isLinearThickness, isManufacturability,
  isMath, isMathPairRef, isMathSingleRef, readsWavelengthBand,
} from '../../physics/optimizer/operandModel.js';
import {
  colorFormat, colorQuantityLabels, illuminantObserverLabel,
} from '../../../components/windows/optimization/meritFunctionEditor/mfTable/colorRows.js';
import {
  DASH, pct, num, deg, tt as lookup, unitOf, polText, blockTitle, errNote, wrap, table, note, plotHeight, subtitleOf,
} from './format.js';
import { qualifierSummary, qualifierValueText } from '../../synthesis/qualifiers.js';
import { failureOf } from '../../environments/environmentSpecification.js';
import { environmentLabel } from '../../../components/windows/design/environments/currentEnvironment.js';
import type { computeColor, computeIntegrals, computeQualifiers, meritOperandsSummary } from '../reportData/sectionData.js';
import type { ChartSeries } from '../svgChart/lineChart.js';

type Translation = { units?: Record<string, string>; sectionTitles?: Record<string, string>; polAvg?: string; kinds?: Record<string, string>; summaries?: object; failingIn?: (labels: string[]) => string; layerRange?: (first: number, last: number) => string } & Record<string, unknown>;
type Settings = { plot?: string; text?: string; [key: string]: unknown };
type Context = { data: { blocks: Record<string, unknown> }; block: { id: string }; design: { notes?: string }; settings: Settings; tr: Translation; designName?: string; designLabel?: string };
type Color = Awaited<ReturnType<typeof computeColor>>;
type Integrals = Awaited<ReturnType<typeof computeIntegrals>>;
type Qualifiers = Awaited<ReturnType<typeof computeQualifiers>>;
type Operand = ReturnType<typeof meritOperandsSummary>[number];
type Profile = { z: number[]; n: number[]; lambda: number };
type Field = { z: number[]; e2: number[]; incidentIndex: number; lambda: number; theta: number; pol: string } & Record<string, number | number[]>;
const tt = (tr: object | null | undefined, key: string, fallback: string) => lookup(tr as Partial<Record<string, string>> | null | undefined, key, fallback);

/** The block's computed data, or the section to render when there is none. */
export function blockData<T = unknown>(ctx: { data: { blocks: Record<string, unknown> }; block: { id: string }; designName?: string; designLabel?: string }, type: string, title: string) {
  const d = ctx.data.blocks[ctx.block.id] as (T & { error?: string }) | null | undefined;
  if (!d) return { fail: wrap(type, title, errNote('not computed'), { subtitle: subtitleOf(ctx) }) };
  if (d.error) return { fail: wrap(type, title, errNote(d.error), { subtitle: subtitleOf(ctx) }) };
  return { d };
}

/** The color block's rows, shared with the comparison table. */
export function colorRows(r: Color['report'], tr: Translation | null | undefined) {
  const L = tr || {};
  const nm = unitOf(L, 'nm');
  let dominant = num(null);
  if (r.dom?.dom != null) dominant = `${num(r.dom.dom, 1)} ${nm} (${tt(L, 'purity', 'purity')} ${num(r.dom.purity * 100, 1)}%)`;
  else if (r.dom?.comp != null) dominant = `${tt(L, 'compl', 'compl.')} ${num(r.dom.comp, 1)} ${nm}`;
  return [
    ['x, y, Y', `${num(r.xy.x, 4)}, ${num(r.xy.y, 4)}, ${num(r.XYZ.Y, 3)}`],
    ['L*, a*, b*', `${num(r.Lab.L, 2)}, ${num(r.Lab.a, 2)}, ${num(r.Lab.b, 2)}`],
    ['C*ab, h°ab', `${num(r.Lab.C, 2)}, ${num(r.Lab.h, 1)}°`],
    ["u', v'", `${num(r.uvP.up, 4)}, ${num(r.uvP.vp, 4)}`],
    [tt(L, 'dominantWl', 'Dominant λ'), dominant],
    ['CCT', `${num(r.cct?.cct, 0)} K (Duv ${num(r.cct?.duv, 4)})`],
  ];
}

export function colorCaption(cdata: Color, tr: Translation | null | undefined) {
  const L = tr || {};
  const quantity = cdata.characteristic === 'T' ? tt(L, 'transmittance', 'Transmittance') : tt(L, 'reflectance', 'Reflectance');
  return `${escapeHtml(quantity)} · ${escapeHtml(cdata.observer)}° · ${escapeHtml(cdata.illuminant)} · ${escapeHtml(tt(L, 'aoi', 'AOI'))} ${deg(cdata.theta)}°`;
}

export function buildColor(ctx: Context) {
  const { tr } = ctx;
  const title = blockTitle(tr, 'color', 'Color');
  const { d: result, fail } = blockData<Color>(ctx, 'color', title);
  if (fail) return fail;
  const cdata = result!;
  const r = cdata.report;
  const swatch = `<div class="tf-swatch" style="background:${escapeHtml(cdata.rgb)}"></div>`;
  const rows = table([tt(tr, 'quantity', 'Quantity'), tt(tr, 'value', 'Value')].map(escapeHtml),
    colorRows(r, tr).map(([k, v]) => [escapeHtml(k), escapeHtml(v)]), { align: ['l', 'r'] });
  const inner = `<div class="tf-cols"><div class="tf-swatch-wrap">${swatch}</div><div>${rows}</div></div>`;
  return wrap('color', title, inner, { subtitle: subtitleOf(ctx, colorCaption(cdata, tr)) });
}

export function buildIntegrals(ctx: Context) {
  const { tr } = ctx;
  const title = blockTitle(tr, 'integrals', 'Integral values');
  const { d: result, fail } = blockData<Integrals>(ctx, 'integrals', title);
  if (fail) return fail;
  const iv = result!;
  const rows = iv.defs.map(def => {
    const v = iv.values[def.key];
    return [escapeHtml(def.label || def.key), v ? pct(v.value, 2) + ' %' : num(null)];
  });
  const sub = `${escapeHtml(tt(tr, 'aoi', 'AOI'))} ${deg(iv.theta)}° · ${escapeHtml(polText(tr, iv.pol))}`;
  return wrap('integrals', title,
    table([tt(tr, 'quantity', 'Quantity'), tt(tr, 'value', 'Value')].map(escapeHtml), rows, { align: ['l', 'r'] }),
    { subtitle: subtitleOf(ctx, sub) });
}

export function verdictMark(pass: boolean | null | undefined) {
  if (pass === true) return '<span class="tf-pass">✔</span>';
  if (pass === false) return '<span class="tf-fail">✘</span>';
  return '<span class="tf-skip">–</span>';
}

/** The unit symbols a qualifier's value is written with, in the document's language. */
export function qualifierUnits(tr: Translation | null | undefined) {
  return { nm: unitOf(tr, 'nm') };
}

export function qualifierLabel(ql: { label?: string; kind: string }, tr: Translation | null | undefined) {
  const L = tr || {};
  return ql.label || (L.kinds && L.kinds[ql.kind]) || ql.kind;
}

// A check's Detail cell: its summary, and on a design with environments, for
// a check that fails, the summary of the environment that fails it, named, as
// its value, the first environment's, can pass (failureOf).
function qualifierDetail(r: object, tr: Translation, units: { nm: string }) {
  const { result, environment } = failureOf(r);
  const text = qualifierSummary(result, tr.summaries as Record<string, string | ((...args: string[]) => string)> | undefined, units);
  if (!environment || typeof tr.failingIn !== 'function') return text;
  return `${tr.failingIn([environmentLabel(environment as { name?: string }, environment.number)])}: ${text}`;
}

function verdictBanner(v: { total: number; allPass: boolean; passing: number }, tr: Translation) {
  if (v.total === 0) return '';
  const cls = v.allPass ? 'tf-pass' : 'tf-fail';
  const text = v.allPass ? tt(tr, 'allPass', 'All requirements met') : tt(tr, 'someFail', 'Some requirements not met');
  return `<p class="tf-verdict ${cls}">${escapeHtml(text)} (${v.passing}/${v.total})</p>`;
}

export function buildQualifiers(ctx: Context) {
  const { tr } = ctx;
  const title = blockTitle(tr, 'qualifiers', 'Specification');
  const { d: result, fail } = blockData<Qualifiers>(ctx, 'qualifiers', title);
  if (fail) return fail;
  const q = result!;
  if (!q.qualifiers.length) {
    return wrap('qualifiers', title, note(escapeHtml(tt(tr, 'noQualifiers', 'No design requirements defined.'))), { subtitle: subtitleOf(ctx) });
  }
  const units = qualifierUnits(tr);
  const rows = q.qualifiers.map((ql, i) => {
    const r = q.results[i] || {};
    return [escapeHtml(qualifierLabel(ql as Parameters<typeof qualifierLabel>[0], tr)), escapeHtml(qualifierValueText(r, units)), escapeHtml(qualifierDetail(r, tr, units)), verdictMark(r.pass)];
  });
  const headers = [tt(tr, 'requirement', 'Requirement'), tt(tr, 'value', 'Value'), tt(tr, 'detail', 'Detail'), tt(tr, 'verdict', 'Verdict')].map(escapeHtml);
  return wrap('qualifiers', title, verdictBanner(q.verdict, tr) + table(headers, rows, { align: ['l', 'r', 'l', 'l'] }),
    { subtitle: subtitleOf(ctx) });
}

const COMPARISONS = { le: '≤', ge: '≥', eq: '=' };

function layerRange(tr: Translation | null | undefined, first: number, last: number) {
  const a = Math.round(first), b = Math.round(last);
  if (typeof tr?.layerRange === 'function') return tr.layerRange(a, b);
  return a === b ? `Layer ${a}` : `Layers ${a}-${b}`;
}

function referencedRow(rowNumber: number | null | undefined) { return rowNumber == null ? DASH : `#${rowNumber}`; }

/** What an operand that reads no wavelength puts in the λ / Layer cell, or null. */
function nonSpectralRange(op: Operand) {
  if (isBlank(op.type) || isDmfs(op.type)) return escapeHtml(op.comment) || DASH;
  if (isLinearThickness(op.type)) return COMPARISONS[op.cmp as keyof typeof COMPARISONS] || COMPARISONS.eq;
  if (isMathPairRef(op.type)) return `${referencedRow(op.ref1)}, ${referencedRow(op.ref2)}`;
  if (isMathSingleRef(op.type)) return referencedRow(op.ref1);
  return null;
}

/**
 * The λ / Layer cell. One column, but each operand family puts something else
 * in it, so the cell names its own unit rather than leaning on the header: a
 * wavelength or a band in nm, a layer range for a thickness constraint, the
 * comparison a total-thickness or film-stress row applies, the rows a math
 * operand reads, or the text of a comment row. A constant has none.
 */
function operandRange(op: Operand, tr: Translation) {
  const nonSpectral = nonSpectralRange(op);
  if (nonSpectral != null) return nonSpectral;
  if (op.lambdaStart == null || isConstant(op.type)) return DASH;
  const end = op.lambdaEnd ?? op.lambdaStart;
  if (isConstraint(op.type)) return escapeHtml(layerRange(tr, op.lambdaStart, end));
  const nm = escapeHtml(unitOf(tr, 'nm'));
  if (!readsWavelengthBand(op.type) || op.lambdaStart === end) return `${num(op.lambdaStart, 0)} ${nm}`;
  return `${num(op.lambdaStart, 0)}-${num(end, 0)} ${nm}`;
}

// A colour row's λ / Layer cell: its quantity as the Merit Function Editor's
// Color list names it, with its unit, and its illuminant and observer, which
// the row reads in place of a band.
function colorRange(op: Operand, tr: Translation) {
  return escapeHtml(`${colorQuantityLabels(op.color as string, tr as Translation & Parameters<typeof colorQuantityLabels>[1]).entry}, ${illuminantObserverLabel(op)}`);
}

// The places a target prints to: a colour row's, as the merit table prints it,
// or four.
const targetPlaces = (op: Operand) => colorFormat(op as unknown as Parameters<typeof colorFormat>[0])?.targetDecimals ?? 4;

const NO_INCIDENCE = [isManufacturability, isMath, isConstant, isBlank, isDmfs];

/** Angle and polarization are properties of a ray, so a row that scores no ray has neither. */
function hasIncidence(type: string) {
  return !NO_INCIDENCE.some(inFamily => inFamily(type));
}

export function buildMerit(ctx: Context) {
  const { tr } = ctx;
  const title = blockTitle(tr, 'merit', 'Merit function operands');
  const { d: result, fail } = blockData<Operand[]>(ctx, 'merit', title);
  if (fail) return fail;
  const m = result!;
  if (!m.length) {
    return wrap('merit', title, note(escapeHtml(tt(tr, 'noOperands', 'No merit-function operands defined.'))), { subtitle: subtitleOf(ctx) });
  }
  const rows = m.map(op => {
    const incidence = hasIncidence(op.type);
    // A constant is never scored, so it has no weight to report.
    return [
      `${op.index}`, escapeHtml(op.type), isColor(op.type) ? colorRange(op, tr) : operandRange(op, tr),
      incidence ? `${deg(op.aoi)}°` : DASH,
      incidence ? escapeHtml(op.pol) : DASH,
      op.target != null ? num(op.target, targetPlaces(op)) : num(null),
      isConstant(op.type) ? DASH : num(op.weight, 2),
    ];
  });
  const headers = ['#', tt(tr, 'type', 'Type'), tt(tr, 'lambdaOrLayer', 'λ / Layer'),
                   tt(tr, 'aoi', 'AOI'), tt(tr, 'pol', 'Pol'),
                   tt(tr, 'target', 'Target'), tt(tr, 'weight', 'Weight')].map(escapeHtml);
  return wrap('merit', title, table(headers, rows, { align: ['r', 'l', 'r', 'r', 'l', 'r', 'r'] }), { subtitle: subtitleOf(ctx) });
}

// A depth profile as one plot, or nothing when the block's plot is switched off.
function profilePlot(series: ChartSeries[], xLabel: string, yLabel: string, settings: Settings) {
  const height = plotHeight(settings.plot);
  if (height <= 0) return '';
  return `<div class="tf-plot">${lineChartSVG({ width: 720, height, series, xLabel, yLabel })}</div>`;
}

export function buildRiProfile(ctx: Context) {
  const { tr, settings } = ctx;
  const title = blockTitle(tr, 'riProfile', 'Refractive index profile');
  const { d: result, fail } = blockData<Profile>(ctx, 'riProfile', title);
  if (fail) return fail;
  const rp = result!;
  if (!rp.z || !rp.z.length) return wrap('riProfile', title, note(escapeHtml(tt(tr, 'noLayers', 'No layers'))), { subtitle: subtitleOf(ctx) });
  const plot = profilePlot([{ x: rp.z, y: rp.n, color: '#6a1b9a', label: 'n', step: true }],
    tt(tr, 'depthNm', 'Depth z, nm'), 'n', settings);
  return wrap('riProfile', title, plot, { subtitle: subtitleOf(ctx, `λ ${num(rp.lambda, 1)} ${escapeHtml(unitOf(tr, 'nm'))}`) });
}

export function buildEField(ctx: Context) {
  const { tr, settings } = ctx;
  const title = blockTitle(tr, 'efield', 'Electric field');
  const { d: result, fail } = blockData<Field>(ctx, 'efield', title);
  if (fail) return fail;
  const ef = result!;
  if (!ef.z || !ef.z.length) return wrap('efield', title, note(escapeHtml(tt(tr, 'noLayers', 'No layers'))), { subtitle: subtitleOf(ctx) });
  // Same quantity, component and conversion as the E-field window, so the two
  // cannot disagree about what the curve is.
  const { quantity, component } = withDefaults('efield', settings) as { quantity: string; component: string };
  const toAxis = plotValue(quantity, incidentAmplitudeVpm(ef.incidentIndex));
  const label = yAxisTitle(quantity, component);
  const values = (ef[componentOf(component).key] || ef.e2) as number[];
  const plot = profilePlot([{ x: ef.z, y: values.map(toAxis), color: '#00838f', label }],
    tt(tr, 'depthNm', 'Depth z, nm'), label, settings);
  const sub = `λ ${num(ef.lambda, 1)} ${escapeHtml(unitOf(tr, 'nm'))} · ${escapeHtml(tt(tr, 'aoi', 'AOI'))} ${deg(ef.theta)}° · ${escapeHtml(polText(tr, ef.pol))}`;
  return wrap('efield', title, plot, { subtitle: subtitleOf(ctx, sub) });
}

export function buildNotes(ctx: Context) {
  const { design, settings, tr } = ctx;
  const title = blockTitle(tr, 'notes', 'Notes');
  const text = (settings.text && settings.text.trim()) ? settings.text : (design.notes || '');
  const body = text.trim()
    ? `<div class="tf-notes">${escapeHtml(text)}</div>`
    : note(escapeHtml(tt(tr, 'noNotes', 'No notes.')));
  return wrap('notes', title, body, { subtitle: subtitleOf(ctx) });
}

export function buildSignatures(ctx: Context) {
  const { tr } = ctx;
  const title = blockTitle(tr, 'signatures', 'Signatures');
  const roles = [tt(tr, 'prepared', 'Prepared'), tt(tr, 'checked', 'Checked'), tt(tr, 'approved', 'Approved')];
  const line = escapeHtml(tt(tr, 'nameDate', 'name, date'));
  const inner = `<div class="tf-sign">${roles.map(r => `<div>${escapeHtml(r)} · ${line}</div>`).join('')}</div>`;
  return wrap('signatures', title, inner);
}
