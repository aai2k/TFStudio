import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { niceAxisBounds } from '../../../ui/chartOptions.js';
import { toSignificantFigures } from '../../../../utils/math/significantFigures.js';
import { knotSteps, stepAtKnots } from '../knots.js';
import { environmentTable } from '../chrome/environmentTable.js';
import type { DelayView } from '../../../../backend/types/DelayView.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type en from '../../../../constants/locales/en.js';

type Values = DelayView['gdFs'];
type Quantity = 'phase' | 'gd' | 'gdd' | 'cdc' | 'tod';
type Field = 'phaseDeg' | 'gd' | 'gdd' | 'cdc' | 'tod';
type Entry = { key: Field; source?: Field; labelKey: 'phaseAxis' | 'gdAxis' | 'gddAxis' | 'cdcAxis' | 'todAxis';
    unit?: string; unitKey?: 'fs' | 'fs2' | 'fsPerNm' | 'fs3'; decimals?: number; significantFigures?: number; order: number; tableIndex: number };
export type Spectrum = { lambda: DelayView['wavelengthsNm']; phaseDeg: Values; gd: Values; gdd: Values; cdc: Values; tod: Values;
    knotSamples?: ({ index: number } & Record<string, number | number[] | undefined>)[]; phaseContinuousOrder?: number;
    outsideRange?: (string | null)[] };
type Environment = { number: number; label: string };
type SpectrumSet = { env: Environment; raw: Spectrum };
type Extent = { low: number; high: number; span: number; narrowed: boolean };
export type PlotData = { lambda: number[]; y: Values; extent?: Extent | null };
export type Row = { lambda: number; [key: string]: number | string | null | undefined };
type Table = { columns: ResultsColumn<Row>[]; rows: Row[] };
type Text = typeof en.gdgdd;
type Options = { quantity: string; referenceLambda: number; showReference: boolean; units?: Partial<typeof en.units>;
    outsideLabel: string; environmentLabel: string; sets?: SpectrumSet[] | null };

/**
 * Every quantity the window can show, in the order the selector offers them.
 *
 * `order` is the derivative of phase the quantity represents, not its position
 * in that list: the knot rule reads it to decide whether a curve steps at a
 * table knot. CDC is GDD against wavelength rather than against angular
 * frequency, so it is the same derivative and takes GDD's order.
 *
 * `decimals` is for the results table. CDC gets significant figures instead:
 * the conversion divides GDD by about a thousand across the visible and near
 * infrared, and multiplies it on a narrowband filter, so no fixed decimal count
 * reads well for both. `tableIndex` is where the column sits in that table,
 * which is not the order the selector uses. `unitKey` names the unit in
 * t.units, which a language writes in its own script; the degree sign is the
 * same in every language.
 */
const QUANTITIES: Record<Quantity, Entry> = {
    phase: { key: 'phaseDeg', source: 'phaseDeg', labelKey: 'phaseAxis', unit: '°', decimals: 2, order: 0, tableIndex: 3 },
    gd: { key: 'gd', labelKey: 'gdAxis', unitKey: 'fs', decimals: 3, order: 1, tableIndex: 0 },
    gdd: { key: 'gdd', labelKey: 'gddAxis', unitKey: 'fs2', decimals: 3, order: 2, tableIndex: 1 },
    cdc: { key: 'cdc', labelKey: 'cdcAxis', unitKey: 'fsPerNm', significantFigures: 5, order: 2, tableIndex: 2 },
    tod: { key: 'tod', labelKey: 'todAxis', unitKey: 'fs3', decimals: 3, order: 3, tableIndex: 4 },
};

/** The quantity ids, in selector order, so a caller need not restate them. */
export const GD_GDD_QUANTITIES = Object.keys(QUANTITIES);

// A plain object inherits from Object.prototype, so a stray id such as
// 'constructor' or 'toString' would resolve to a prototype member and slip past
// an `||` fallback. Only an own key names a quantity.
function quantityEntry(quantity: string) {
    return Object.hasOwn(QUANTITIES, quantity) ? QUANTITIES[quantity as Quantity] : QUANTITIES.gd;
}

/** How one quantity's numbers are written, wherever they are written. */
export function formatQuantity(entry: Pick<Entry, 'significantFigures' | 'decimals'>, value: number | null | undefined) {
    if (!Number.isFinite(value)) return '';
    return entry.significantFigures
        ? toSignificantFigures(value!, entry.significantFigures)
        : value!.toFixed(entry.decimals);
}

/**
 * `colors` are the configured curve colours; factory defaults when absent.
 * `units` is t.units.
 */
export function quantityMeta(quantity: string, text: Text, colors: Record<string, string> = ANALYSIS_DEFAULTS.gdGddEvaluation.colors, units: Partial<typeof en.units> = {}) {
    const entry = quantityEntry(quantity);
    const unit = entry.unitKey ? units[entry.unitKey] : entry.unit;
    return { ...entry, unit, label: text[entry.labelKey], color: colors.curve };
}

/**
 * The phase as the plot draws it with the reference shown: each value minus
 * the one at the sample nearest `referenceLambda` (nm), the first of two
 * equally near. Unchanged when that sample has no value.
 */
export function phaseFromReference(lambda: number[], phaseDeg: Values, referenceLambda: number) {
    let closestIndex = 0;
    let closestDistance = Infinity;
    for (let i = 0; i < lambda.length; i++) {
        const distance = Math.abs(lambda[i]! - referenceLambda);
        if (distance < closestDistance) {
            closestDistance = distance;
            closestIndex = i;
        }
    }
    const offset = phaseDeg[closestIndex];
    if (!Number.isFinite(offset)) return phaseDeg;
    return phaseDeg.map(value => Number.isFinite(value) ? value! - offset! : value);
}

function buildPlotData(raw: Spectrum | null, meta: Entry, quantity: string, referenceLambda: number, showReference: boolean): PlotData | null {
    if (!raw || !raw.lambda.length) return null;
    let y = raw[meta.key];
    if (quantity === 'phase' && showReference) y = phaseFromReference(raw.lambda, y, referenceLambda);
    const extent = centralExtent(y);
    const sides = knotSteps(raw.knotSamples, meta.key, {
        order: meta.order, continuousOrder: raw.phaseContinuousOrder ?? 3,
    });
    return { ...stepAtKnots(raw.lambda, y as number[], sides), extent };
}

// One-sided limits, written the way they are in an equation. A knot wavelength
// gets a row for each: the sample on the plot there is the mean of the two, and
// a number someone acts on should not be a midpoint without saying so.
const KNOT_SIDE_LABELS = ['λ−', 'λ+'];

// The table writes a wavelength to the digits it carries, at least one decimal
// and at most four. The automatic grid puts points between its own samples
// around narrow minima, never closer than 0.005 nm to the next, and one on each
// table knot, so a fixed 0.1 nm would show neighbouring rows at one wavelength.
const WAVELENGTH_DECIMALS = 4;

function formatWavelength(value: number) {
    const text = value.toFixed(WAVELENGTH_DECIMALS).replace(/0+$/, '');
    return text.endsWith('.') ? `${text}0` : text;
}

// Which series this spectrum carries, in the order the table shows them, which
// is the one QUANTITIES records rather than the selector's.
function tableSeries(raw: Spectrum, text: Text) {
    return Object.entries(QUANTITIES)
        .map(([id, entry]) => ({ ...entry, key: id as Quantity, label: text[entry.labelKey] }))
        .sort((left, right) => left.tableIndex - right.tableIndex)
        .filter(series => Array.isArray(raw[(series.source || series.key) as Field]));
}

// The columns a spectrum's table has besides wavelength and the quantities: the
// knot side where the stack has table knots inside the plotted range, and the
// material read outside its data where a sample was.
function optionalColumns(raw: Spectrum | null) {
    return {
        knots: (raw?.knotSamples || []).length > 0,
        outside: (raw?.outsideRange || []).some(Boolean),
    };
}

// `shown` holds the optional columns the table has, the spectrum's own unless
// given; under All every environment's table has those any of them needs.
function buildTable(raw: Spectrum | null, lambdaAxis: string, text: Text, outsideLabel: string, shown = optionalColumns(raw)): Table {
    if (!raw?.lambda?.length) return { columns: [], rows: [] };
    const series = tableSeries(raw, text);
    const knots = new Map((raw.knotSamples || []).map(sample => [sample.index, sample]));
    // Rows taken from outside a material's data are marked with that material,
    // the same name the plot's shaded band carries. On the plot the band says
    // which part of the curve is not measurement; a row read from the table, or
    // from the exported file, has only this column to say so.
    const { outside } = shown;
    const columns: ResultsColumn<Row>[] = [
        { key: 'lambda', label: lambdaAxis, align: 'left', fmt: value => formatWavelength(value as number) },
        ...(shown.knots
            ? [{ key: 'knot', label: text.knotColumn, align: 'left' as const, fmt: (value: Row[string]) => value || '' }]
            : []),
        ...(outside
            ? [{ key: 'outside', label: outsideLabel, align: 'left' as const, fmt: (value: Row[string]) => value || '' }]
            : []),
        ...series.map(entry =>
            ({ key: entry.key, label: entry.label, fmt: (value: Row[string]) => formatQuantity(entry, value as number | null | undefined) })),
    ];
    // Phase is continuous at a knot, so both of its rows carry the unwrapped
    // value the series already holds; the three derivatives take a side.
    const valueAt = (item: ReturnType<typeof tableSeries>[number], index: number, side: number | null) => {
        const fromSeries = Boolean(item.source) || side === null;
        return fromSeries ? raw[item.source || item.key as Field][index] : (knots.get(index)![item.key] as number[])[side!];
    };
    const rowAt = (index: number, side: number | null) => {
        const row: Row = { lambda: raw.lambda[index]! };
        if (side !== null) row.knot = KNOT_SIDE_LABELS[side];
        if (outside) row.outside = raw.outsideRange?.[index] || '';
        for (const item of series) row[item.key] = valueAt(item, index, side);
        return row;
    };
    const rows: Row[] = [];
    for (let index = 0; index < raw.lambda.length; index++) {
        for (const side of knots.has(index) ? [0, 1] : [null]) rows.push(rowAt(index, side));
    }
    return { columns, rows };
}

// The central extent keeps at least 96% of the samples in view, and only
// narrows when the extremes actually dominate: if the full extent is less than
// OUTLIER_RATIO times that central span, nothing is excluded.
const TAIL_FRACTION = 0.02;
const OUTLIER_RATIO = 4;
const RANGE_PADDING = 0.06;

/**
 * The vertical extent a quantity occupies, the full one unless its extremes
 * dominate, in which case the central 96%. `narrowed` says which it is.
 *
 * GD, GDD, CDC and TOD are logarithmic derivatives of the reflection coefficient, so
 * wherever the coefficient passes near a zero they grow by orders of magnitude
 * over a fraction of a nanometre. Those excursions are correct, but they are a
 * Taylor expansion evaluated far outside its useful range, at a wavelength where
 * almost nothing reflects. A single cut cannot be tighter than the 2nd to the
 * 98th percentile and stay honest, because the excursions are not a handful of
 * isolated points but a continuous heavy tail, one per minimum.
 */
function centralExtent(values: Values | undefined): Extent | null {
    const finite: number[] = [];
    for (const value of values || []) if (Number.isFinite(value)) finite.push(value!);
    if (!finite.length) return null;
    const sorted = finite.sort((a, b) => a - b);
    const low = sorted[0]!;
    const high = sorted[sorted.length - 1]!;
    const fullSpan = high - low;
    const quantile = (fraction: number) => sorted[Math.round(fraction * (sorted.length - 1))]!;
    const innerLow = quantile(TAIL_FRACTION);
    const innerHigh = quantile(1 - TAIL_FRACTION);
    const innerSpan = innerHigh - innerLow;
    if (!(fullSpan > 0) || !(innerSpan > 0) || fullSpan < OUTLIER_RATIO * innerSpan) {
        return { low, high, span: fullSpan, narrowed: false };
    }
    return { low: innerLow, high: innerHigh, span: innerSpan, narrowed: true };
}

/**
 * A vertical range that shows the curve rather than one spike.
 *
 * The extent is the one the curve was segmented against, so the axis and the
 * knot threshold read the same number and the series is sorted once.
 *
 * `outside` reports how many samples fall beyond the returned range, so the
 * window can say so rather than quietly cropping.
 */
export function autoYRange(plotData: { y: Values; extent?: Extent | null } | null) {
    const extent = plotData?.extent ?? centralExtent(plotData?.y);
    if (!extent) return null;
    const pad = extent.span * RANGE_PADDING;
    const bounds = niceAxisBounds(extent.low - pad, extent.high + pad, { targetTicks: 10 });
    const range: [number, number] = [bounds!.min, bounds!.max];
    if (!extent.narrowed) return { range, interval: bounds!.interval, outside: 0 };
    let outside = 0;
    for (const value of plotData!.y) {
        if (Number.isFinite(value) && (value! < range[0] || value! > range[1])) outside++;
    }
    return { range, interval: bounds!.interval, outside };
}

// The table under All: each environment's rows in turn after an Environment
// column, since each environment's grid has wavelengths of its own around its
// minima and table knots. A column any environment needs is there for all.
function allEnvironmentsTable(sets: SpectrumSet[], tableOf: (raw: Spectrum, shown: { knots: boolean; outside: boolean }) => Table, environmentLabel: string) {
    const needs = sets.map(set => optionalColumns(set.raw));
    const shown = { knots: needs.some(need => need.knots), outside: needs.some(need => need.outside) };
    return environmentTable(sets.map(set => ({ env: set.env, table: tableOf(set.raw, shown) })), environmentLabel);
}

/**
 * The curve, its automatic range and the table of one spectrum, or under All,
 * when `options.sets` holds each environment's spectrum as `{ env, raw }`, a
 * curve per environment in `sets`, the range taken over every curve and the
 * table of every environment, `options.environmentLabel` naming its first
 * column. `plotData` is then the first environment's curve.
 */
export function buildGdGddView(raw: Spectrum | null, options: Options, text: Text, colors: Record<string, string>, lambdaAxis: string) {
    const meta = quantityMeta(options.quantity, text, colors, options.units);
    const plot = (one: Spectrum | null) => buildPlotData(
        one, meta, options.quantity, options.referenceLambda, options.showReference);
    const tableOf = (one: Spectrum | null, shown?: { knots: boolean; outside: boolean }) => buildTable(one, lambdaAxis, text, options.outsideLabel, shown);
    if (options.sets) {
        const sets = options.sets.map(set => ({ env: set.env, data: plot(set.raw) }));
        const table = allEnvironmentsTable(options.sets, tableOf, options.environmentLabel);
        return {
            meta,
            plotData: sets[0]!.data,
            sets,
            autoRange: autoYRange({ y: sets.flatMap(set => set.data?.y ?? []) }),
            tableColumns: table!.columns as ResultsColumn<Row>[],
            tableRows: table!.rows,
        };
    }
    const table = tableOf(raw);
    const plotData = plot(raw);
    return {
        meta,
        plotData,
        autoRange: autoYRange(plotData),
        tableColumns: table.columns,
        tableRows: table.rows,
    };
}

export function buildLayerSummary(design: { frontLayers?: { material?: string; thickness?: number }[]; backLayers?: { material?: string; thickness?: number }[] }, side: string) {
    const layers = (side === 'back' ? design.backLayers : design.frontLayers) || [];
    const visibleLayers = layers.filter(layer => layer.material && layer.thickness! > 0);
    return {
        layerCount: visibleLayers.length,
        totalThickness: visibleLayers.reduce((sum, layer) => sum + layer.thickness!, 0),
    };
}
