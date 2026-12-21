import {
    RANGE_TARGET_TYPES, buildTargetGeometry, operandCurveKey, operandOverridesFromDrawnLine,
    applyHandleEdit, snapDrawnLine,
} from '../../../../utils/physics/spectrumTargets.js';
import { logOperand, makeOperand } from '../../../../utils/physics/optimizer.js';
import {
    SPECTRAL_UNITS, fromNm, spectralAxisOption, spectralDecimals,
} from '../../../../utils/physics/spectralAxis.js';
import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import {
    axisTooltip, cartesianOption, chartToolbox, dimmedBandSeries, formatChartReadout, lineSeries,
    seriesExtent, valueAxis, wavelengthRuling,
} from '../../../ui/chartOptions.js';
import { targetSeries } from '../../../ui/targetSeries.js';
import { plotMargin } from '../chrome/plot.js';
import { angleCount, environmentSuffix, resultColor } from './environmentSeries.js';
import { environmentLegend } from '../chrome/environmentLegend.js';
import {
    formatYExport, isLogYScale, plotPercent, yScaleAxisOption, yScaleOf, yScaleReadsQuantity,
    yScaleTooltip,
} from './yScale.js';
import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import type { Curves } from '../../../../backend/types/Curves.js';
import type { SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import type { SpectralUnitId } from '../../../../utils/physics/spectralAxis.js';
import type { YAxisComponentOption } from 'echarts';

type Key = 'T' | 'R' | 'A' | 'Ts' | 'Rs' | 'As' | 'Tp' | 'Rp' | 'Ap';
type Environment = { number: number; label: string };
type SpectrumSeries = Partial<Record<Key, Curves['reflectance']>> & { theta: number; env?: Environment | null };
type Spectrum = { lambda: number[]; series: object[]; environments?: Environment[] | null };
type Curve = ReturnType<typeof makeMeasuredCurve>;
type Target = SavedMeritOperand & { quantity?: string };
type Geometry = Required<import('../../../ui/targetSeries.js').Geometry>;
type Names = { measured: (name: string, quantity: string) => string; target: (type: string) => string;
    fitTarget: (name: string) => string; fitTargetUnnamed: string };
type SeriesOptions = { data?: Spectrum | null; showCurves: Record<string, boolean>; targets?: Target[] | null; targetsVisible?: boolean;
    overlays?: Curve[] | null; curveColors?: Record<string, string>; yScale?: string; curveLabels: Record<string, string>; legendNames?: Names };
type ChartOptions = SeriesOptions & { paperColor: string; bgColor: string; gridColor: string; textColor: string; editMode?: boolean;
    editTool?: string; yRange?: Parameters<typeof yScaleAxisOption>[1]; spectralUnit: string; lamRange?: { min: number; max: number };
    materialBands?: { x0: number; x1: number; label?: string }[]; spectralTitles: Record<SpectralUnitId, string> };
type Line = { x0: number; x1: number; y0: number; y1: number };
type EditBase = { operands: SavedMeritOperand[]; anchors?: SavedMeritOperand[]; snapOn: boolean; snapNm: number; snapPct: number; snapDecades: number; logScale: boolean };
type TableColumn = { cv: ReturnType<typeof buildCurves>[number]; theta: number; env: Environment | null; color: string; ys: number[]; label: string | null };

// Plot shape per curve. The names the reader sees live in
// t.opticalEval.curveLabels, keyed the same way.
const CURVE_SHAPES: { key: Key; dash: string; group: string }[] = [
    { key: 'T',  dash: 'solid',  group: 'avg' },
    { key: 'R',  dash: 'solid',  group: 'avg' },
    { key: 'A',  dash: 'solid',  group: 'avg' },
    { key: 'Ts', dash: 'dotted', group: 's' },
    { key: 'Rs', dash: 'dotted', group: 's' },
    { key: 'As', dash: 'dotted', group: 's' },
    { key: 'Tp', dash: 'dashed', group: 'p' },
    { key: 'Rp', dash: 'dashed', group: 'p' },
    { key: 'Ap', dash: 'dashed', group: 'p' },
];

export function buildCurves(colors: Record<string, string> = ANALYSIS_DEFAULTS.opticalEvaluation.colors) {
    return CURVE_SHAPES.map(shape => ({ ...shape, color: colors[shape.key]! }));
}

/** The switched-on curves the chosen unit can read, in plot order. */
export function readableCurves(showCurves: Record<string, boolean>, curveColors: Record<string, string> | undefined, yScale: string | undefined) {
    return buildCurves(curveColors)
        .filter(curve => showCurves[curve.key] && yScaleReadsQuantity(yScale, curve.key));
}

// A measured block names its channel in a field rather than in its type code;
// a block on the T-in-dB channel is a T curve.
function targetQuantity(operand: Target) {
    if (operand.type !== 'MCURVE') return operandCurveKey(operand);
    const quantity = operand.quantity || 'R';
    return logOperand(quantity)?.channel ?? quantity;
}

/**
 * The merit targets the chosen unit can place. A target is drawn at its own
 * quantity's level, so one the unit cannot read would sit among the curves
 * claiming a number it does not mean. The plot and the target editor share
 * this, so what can be drawn is what can be edited.
 */
export function readableTargets(targets: Target[] | null | undefined, yScale: string | undefined) {
    return (targets || []).filter(operand => yScaleReadsQuantity(yScale, targetQuantity(operand)));
}

export const CURVES = buildCurves();
export const CURVE_BY_KEY = Object.fromEntries(CURVES.map(curve => [curve.key, curve]));
export const CURVE_GROUPS = [
    { q: 'T', members: [{ pol: 'avg', key: 'T' }, { pol: 's', key: 'Ts' }, { pol: 'p', key: 'Tp' }] },
    { q: 'R', members: [{ pol: 'avg', key: 'R' }, { pol: 's', key: 'Rs' }, { pol: 'p', key: 'Rp' }] },
    { q: 'A', members: [{ pol: 'avg', key: 'A' }, { pol: 's', key: 'As' }, { pol: 'p', key: 'Ap' }] },
];

export const AOI_MAX = 6;
const AOI_ALPHA = [1, 0.72, 0.56, 0.45, 0.36, 0.30];

export function curveColorFor(curve: string, colors: Record<string, string> = ANALYSIS_DEFAULTS.opticalEvaluation.colors) {
    return curve === 'T' ? colors.T! : curve === 'A' ? colors.A! : colors.R!;
}

export function formatTheta(theta: number) { return Number.isInteger(theta) ? String(theta) : theta.toFixed(1); }
const aoiAlpha = (index: number, count: number) => count <= 1 ? 1 : (AOI_ALPHA[index] ?? 0.3);

function hexToRgba(hex: string, alpha: number) {
    const red = parseInt(hex.slice(1, 3), 16);
    const green = parseInt(hex.slice(3, 5), 16);
    const blue = parseInt(hex.slice(5, 7), 16);
    return `rgba(${red},${green},${blue},${alpha})`;
}

export function visibleOverlays(overlays: Curve[] | null | undefined) {
    return (overlays || []).filter(curve => curve && curve.visible !== false && curve.x?.length);
}

export function seriesLabel(label: string, result: SpectrumSeries, showAngle: boolean) {
    return label + (showAngle ? ` @ ${formatTheta(result.theta)}°` : '') + environmentSuffix(result);
}

export function measuredTraces(overlays: Curve[] | null | undefined, yScale: string | undefined) {
    return visibleOverlays(overlays)
        .filter(curve => yScaleReadsQuantity(yScale, curve.quantity))
        .map(curve => ({ curve, data: measuredCurveData(curve) }))
        .filter(({ data }) => data.x.length);
}

// `names` is t.legendNames; without it a curve goes by its own name.
export function buildMeasuredSeries(overlays: Curve[] | null | undefined, yScale: string | undefined, names?: { measured: (name: string, quantity: string) => string }) {
    return measuredTraces(overlays, yScale).map(({ curve, data }) => {
        return lineSeries({
        x: data.x, y: data.y.map(plotPercent(yScale, curve.quantity)),
        name: names ? names.measured(curve.name, curve.quantity) : curve.name, color: curve.color,
        // `emptyCircle` draws the reading hollow, so measured points stay
        // distinct from a computed curve, while the tooltip swatch keeps the
        // curve's real colour. Filling the symbol with transparent instead
        // leaves the tooltip with an invisible marker.
        width: 1.4, dash: 'dotted', symbol: 'emptyCircle', symbolSize: 4,
        });
    });
}

function computedSeries(data: Spectrum, showCurves: Record<string, boolean>, curveColors: Record<string, string> | undefined, yScale: string | undefined, curveLabels: Record<string, string>) {
    const enabled = readableCurves(showCurves, curveColors, yScale);
    const colors = curveColors ?? ANALYSIS_DEFAULTS.opticalEvaluation.colors;
    const angles = angleCount(data);
    const output: ReturnType<typeof lineSeries>[] = [];
    data.series.forEach((item, resultIndex) => {
        const result = item as SpectrumSeries;
        for (const curve of enabled) {
            if (!result[curve.key]) continue;
            output.push(lineSeries({
                x: data.lambda,
                y: result[curve.key]!.map(plotPercent(yScale, curve.key)),
                name: seriesLabel(curveLabels[curve.key]!, result, angles > 1),
                color: hexToRgba(resultColor(curve, result, colors), aoiAlpha(resultIndex % angles, angles)),
                width: 1.5,
                dash: curve.dash,
                // A fine grid is thinned before drawing. Triangle sampling
                // judges a point by its linear distance from its neighbours,
                // and inside a stopband every sample is a hair above zero on
                // that scale, so it can throw the deepest one away and draw the
                // notch shallower than it is on a logarithmic axis. Keeping
                // each frame's extremes preserves the floor the axis is for.
                sampling: data.lambda.length > 2000
                    ? (isLogYScale(yScale) ? 'minmax' : 'lttb') : undefined,
            }));
        }
    });
    return output;
}

/**
 * Target geometry a logarithmic axis can place.
 *
 * An antireflection target is written as R = 0, which has no position on a
 * logarithmic axis. Those points are dropped rather than drawn at the axis
 * floor, which would show a level nobody specified. Band shading carries
 * wavelengths only and is unaffected.
 */
function drawableTargetGeometry(geometry: Geometry) {
    return {
        ...geometry,
        lines: geometry.lines
            .map(line => ({ ...line, points: line.points.filter(point => point[1]! > 0) }))
            .filter(line => line.points.length),
        markers: geometry.markers.filter(marker => marker.y > 0),
    };
}

export function buildChartSeries({
    data, showCurves, targets, targetsVisible, overlays, curveColors, yScale, curveLabels, legendNames,
}: SeriesOptions) {
    const output: ReturnType<typeof targetSeries> = data?.lambda && data?.series?.length
        ? computedSeries(data, showCurves, curveColors, yScale, curveLabels) : [];
    output.push(...buildMeasuredSeries(overlays, yScale, legendNames));
    if (targetsVisible) {
        // A fit target whose curve is already drawn above must not be drawn a
        // second time from its own snapshot.
        const drawnCurveIds = new Set(visibleOverlays(overlays).map(curve => curve.id));
        const geometry = buildTargetGeometry(readableTargets(targets, yScale), { drawnCurveIds, names: legendNames }) as Geometry;
        output.push(...targetSeries(isLogYScale(yScale) ? drawableTargetGeometry(geometry) : geometry));
    }
    return output;
}

export function buildChartOption(options: ChartOptions) {
    const {
        data, showCurves, targets, targetsVisible, overlays, curveColors,
        paperColor, bgColor, gridColor, textColor,
        editMode, editTool, yRange, yScale, spectralUnit, lamRange, materialBands,
        spectralTitles, curveLabels, legendNames,
    } = options;
    const palette = { background: bgColor, paper: paperColor, grid: gridColor, text: textColor };
    const drawing = editMode && editTool === 'draw';
    const spectral = spectralAxisOption(spectralUnit, lamRange?.min!, lamRange?.max!, spectralTitles);
    // About eight ticks on a 1, 2, 2.5 or 5 nm step: 50 nm over 400-700 or
    // 400-800 nm. After a zoom the chart rules the visible span the same way
    // (wavelengthZoom.js).
    const ruling = spectralUnit === 'nm' ? wavelengthRuling(spectral.min!, spectral.max!) : null;
    const xAxis = valueAxis({
        name: spectral.name, color: textColor, gridColor,
        min: spectral.min, max: spectral.max,
        wavelength: spectralUnit === 'nm',
    });
    if (ruling) Object.assign(xAxis, { minInterval: ruling.minInterval, maxInterval: ruling.maxInterval });
    xAxis.axisLabel = { ...xAxis.axisLabel, ...spectral.axisLabel, ...ruling?.axisLabel };
    // A measured overlay is on the instrument's wavelength grid, not the
    // design's, so the tooltip is given the series to read them all itself.
    const series = buildChartSeries({
        data, showCurves, targets, targetsVisible, overlays, curveColors, yScale, curveLabels, legendNames,
    });
    // A logarithmic axis picks its ticks from the span it actually has to
    // cover, so it is measured before the decoration is added: bands carry
    // wavelengths only, and would contribute nothing but undefined ends.
    const vertical = yScaleAxisOption(yScale, yRange, seriesExtent(series, 1));
    // Band x coordinates are nanometres, like every plotted point, whatever
    // unit the axis is labelled in.
    series.push(...dimmedBandSeries(materialBands, palette));
    const key = data?.environments
        ? environmentLegend(data.environments, curveColors ?? ANALYSIS_DEFAULTS.opticalEvaluation.colors, textColor)
        : null;
    if (key) series.push(...key.series);
    // The pointer is read in the unit the axis is labelled in.
    const formatX = (nm: number) => formatChartReadout(fromNm(nm, spectralUnit));
    return cartesianOption({
        colors: palette,
        grid: plotMargin(),
        legend: key?.legend,
        tooltip: drawing ? { show: false } : axisTooltip({ ...yScaleTooltip(yScale), formatX, series }),
        toolbox: chartToolbox('spectrum', { dataZoom: !drawing, restore: true }),
        xAxis,
        yAxis: {
            ...valueAxis({
                name: vertical.name, formatter: vertical.formatter, color: textColor, gridColor,
                min: vertical.min, max: vertical.max, scale: vertical.scale,
                // A logarithmic axis brings its own spacing, chosen in the
                // unit's numbers rather than left at one line per decade.
                interval: vertical.interval,
                splitNumber: vertical.interval == null ? 10 : undefined,
            }),
            type: vertical.type,
        } as YAxisComponentOption,
        dataZoom: drawing ? undefined : [{
            type: 'inside', xAxisIndex: 0, filterMode: 'none',
            zoomOnMouseWheel: true, moveOnMouseMove: false, moveOnMouseWheel: false,
        }],
        series,
    });
}

/**
 * Columns for the results table and for the CSV, each with the colour its
 * heading is drawn in and, under All, the environment it was computed in.
 * `curveLabels` is t.opticalEval.curveLabels; the CSV names its columns from
 * the curve key and passes nothing, so a column then carries no display label
 * rather than an English one.
 */
/** @param {Record<string, string> | null} [curveLabels] */
export function buildTableColumns(data: Spectrum, showCurves: Record<string, boolean>, curveColors: Record<string, string> | undefined, yScale: string | undefined, curveLabels: Record<string, string>): (TableColumn & { label: string })[];
export function buildTableColumns(data: Spectrum, showCurves: Record<string, boolean>, curveColors: Record<string, string> | undefined, yScale: string | undefined, curveLabels?: Record<string, string> | null): TableColumn[];
export function buildTableColumns(data: Spectrum, showCurves: Record<string, boolean>, curveColors: Record<string, string> | undefined, yScale: string | undefined, curveLabels: Record<string, string> | null = null): TableColumn[] {
    const enabled = readableCurves(showCurves, curveColors, yScale);
    const colors = curveColors ?? ANALYSIS_DEFAULTS.opticalEvaluation.colors;
    const angles = angleCount(data);
    const columns: TableColumn[] = [];
    data.series.forEach(item => enabled.forEach(curve => {
        const series = item as SpectrumSeries;
        if (series[curve.key]) columns.push({
            cv: curve,
            theta: series.theta,
            env: series.env ?? null,
            color: resultColor(curve, series, colors),
            ys: series[curve.key]!,
            label: curveLabels ? seriesLabel(curveLabels[curve.key]!, series, angles > 1) : null,
        });
    }));
    return columns;
}

// The first column's name in each axis unit. nm keeps the name this export has
// always written; the others are names the spectrum importer reads its unit
// from, so a file in µm, cm⁻¹ or eV imports at the wavelengths it was written
// at. The importer has no frequency unit, so a file in THz does not.
const CSV_X_COLUMN = {
    nm: 'lambda_nm',
    um: 'Wavelength (µm)',
    cm1: 'Wavenumber (cm-1)',
    THz: 'Frequency (THz)',
    eV: 'Photon energy (eV)',
};

// A heading as CSV writes it: quoted, its quotes doubled, when it holds a
// comma, a quote or a line break, as an environment's name can.
const csvCell = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

/**
 * The curves the table shows, as CSV text, with the first column in
 * `spectralUnit`. That column keeps the two decimals nm has always been written
 * with, or takes the table's when its step needs more. Under All each column
 * names its environment after its quantity and angle.
 */
export function buildCSV(data: Spectrum | null | undefined, showCurves: Record<string, boolean>, yScale: string | undefined, spectralUnit = 'nm') {
    if (!data?.lambda || !data?.series?.length) return '';
    const unit = SPECTRAL_UNITS[spectralUnit as SpectralUnitId] ? spectralUnit as SpectralUnitId : 'nm';
    const multiple = angleCount(data) > 1;
    const suffix = yScaleOf(yScale).csvSuffix;
    const columns = buildTableColumns(data, showCurves, undefined, yScale).map(column => ({
        name: column.cv.key + suffix + (multiple ? `_${formatTheta(column.theta)}deg` : '') + environmentSuffix(column),
        values: column.ys,
    }));
    const x = data.lambda.map(nm => fromNm(nm, unit));
    const decimals = Math.max(2, spectralDecimals(x.slice(0, 2)));
    const header = [CSV_X_COLUMN[unit], ...columns.map(column => column.name)].map(csvCell).join(',');
    const rows = x.map((value, index) => [
        value.toFixed(decimals),
        ...columns.map(column => formatYExport(yScale, column.values[index]!)),
    ].join(','));
    return [header, ...rows].join('\n');
}

/**
 * A flat level read off a logarithmic axis is the middle of the stroke as it
 * was drawn, which is the geometric mean of its two ends in percent. The
 * arithmetic mean the operand builders take would land a hair under the upper
 * end. A ramp keeps both ends: its interior is a straight run in transmittance,
 * which is what the operand means.
 */
function levelledOnLogAxis(line: Line, logScale: boolean) {
    if (!logScale || !(line.y0 > 0) || !(line.y1 > 0)) return line;
    const level = Math.sqrt(line.y0 * line.y1);
    return { ...line, y0: level, y1: level };
}

/**
 * The grid levels snap to. On a linear axis it is `snapPct` percentage points;
 * on a logarithmic one it is `snapDecades` below full transmittance, the grid
 * both decibels and density are ruled on, so half a decade lands a level on
 * −40 dB or OD 4 rather than on a percentage.
 */
function levelSnap(logScale: boolean, snapDecades: number) {
    if (!logScale) return null;
    return {
        toUnit: (percent: number) => Math.log10(percent / 100),
        fromUnit: (decades: number) => 100 * 10 ** decades,
        step: snapDecades,
    };
}

/**
 * The merit rows with a target drawn on the plot added at the end. A drawn
 * line snaps to the ends of `anchors`, the rows the plot draws, which are all
 * of `operands` unless the plot shows one environment's rows alone.
 */
export function createTargetOperands(options: EditBase & { line: Line; editCurve: string; editPol: string; editKind: string; editAoi: number }) {
    const {
        operands, anchors = operands, line, editCurve, editPol, editKind, editAoi,
        snapOn, snapNm, snapPct, snapDecades, logScale,
    } = options;
    const drawn = snapOn
        ? snapDrawnLine(line, { operands: anchors, snapNm, snapPct, levelScale: levelSnap(logScale, snapDecades) })
        : line;
    const levelled = editKind === 'continuous' ? drawn : levelledOnLogAxis(drawn, logScale);
    return [...operands, makeOperand(
        operandOverridesFromDrawnLine(levelled, editCurve, editPol, editKind, editAoi))];
}

/**
 * The merit rows with the target `meta.opId` dragged to `coords`, snapped to
 * the ends of `anchors` as createTargetOperands snaps; every row stays, and
 * the edited one keeps its other fields, its environment among them.
 */
export function editTargetOperands(options: EditBase & { meta: { opId?: string | number | null; kind: string }; coords: Line }) {
    const { operands, anchors = operands, meta, coords, snapOn, snapNm, snapPct, snapDecades, logScale } = options;
    const edited = snapOn
        ? snapDrawnLine(coords, {
            operands: anchors, snapNm, snapPct, excludeId: meta.opId,
            levelScale: levelSnap(logScale, snapDecades),
        })
        : coords;
    return operands.map(operand => operand.id === meta.opId
        ? {
            ...operand,
            ...applyHandleEdit(meta, operand,
                RANGE_TARGET_TYPES.has(operand.type!) ? edited : levelledOnLogAxis(edited, logScale)),
        }
        : operand);
}

export function deleteTargetOperand(operands: SavedMeritOperand[], opId: string | number | null | undefined) {
    return operands.filter(operand => operand.id !== opId);
}
