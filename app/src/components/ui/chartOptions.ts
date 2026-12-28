/** Small native-ECharts option factories shared by TFStudio charts. */

import { getCurrentLocale, getLocale } from '../../constants/locales/index.js';
import { toCompactExponential, toSignificantFigures } from '../../utils/math/significantFigures.js';
import { escapeHtml } from '../../utils/report/svgChart/escapeHtml.js';
import type {
    EChartsOption, LineSeriesOption, ScatterSeriesOption, GridComponentOption,
    XAxisComponentOption, YAxisComponentOption, TooltipComponentOption,
    TooltipComponentFormatterCallbackParams, ToolboxComponentOption, LegendComponentOption, SeriesOption,
} from 'echarts';

export const CHART_CONTROLS_LAYER = 1;

type Palette = { background?: string; bg?: string; bgColor?: string; paper?: string; panel?: string;
    paperColor?: string; grid?: string; border?: string; gridColor?: string; text?: string;
    textColor?: string; accent?: string; accentColor?: string };
type Grid = Omit<GridComponentOption, 'left' | 'right' | 'top' | 'bottom'> & {
    l?: number; r?: number; t?: number; b?: number; left?: number; right?: number; top?: number; bottom?: number;
};
type Axis = XAxisComponentOption & { wavelength?: boolean };
type ValueAxis = Omit<Extract<XAxisComponentOption, { type?: 'value' }>, 'mainType'> & { wavelength?: boolean };
type ReadSeries = { data?: unknown; name?: string | number; type?: string;
    itemStyle?: { color?: unknown }; lineStyle?: { color?: unknown } };
type TooltipRow = Exclude<TooltipComponentFormatterCallbackParams, unknown[]> & { axisValue: number };
type TooltipRows = TooltipRow | TooltipRow[];
type Readout = (value: number) => string;
type AxisReadout = (value: number, significantDigits?: number) => string;
type LineArgs = Pick<LineSeriesOption, 'name' | 'data' | 'symbol' | 'symbolSize' | 'showSymbol' | 'yAxisIndex' | 'xAxisIndex' | 'connectNulls' | 'areaStyle' | 'stack' | 'z' | 'silent' | 'emphasis' | 'tooltip' | 'sampling' | 'encode' | 'step'> & {
    x?: ArrayLike<number>; y?: ArrayLike<number | null>; color?: string; width?: number; dash?: string;
    lineCap?: 'butt' | 'round' | 'square'; lineJoin?: 'bevel' | 'round' | 'miter';
};
type ScatterArgs = Pick<ScatterSeriesOption, 'name' | 'data' | 'symbol' | 'symbolSize' | 'yAxisIndex' | 'xAxisIndex' | 'z' | 'silent' | 'tooltip'> & { x?: ArrayLike<number>; y?: ArrayLike<number | null>; color?: string };
type AxisArgs = { name?: string; color?: string; gridColor?: string; min?: ValueAxis['min']; max?: ValueAxis['max'];
    position?: ValueAxis['position']; inverse?: boolean; axisLabel?: ValueAxis['axisLabel']; nameGap?: number;
    splitLine?: boolean; scale?: boolean; formatter?: NonNullable<ValueAxis['axisLabel']>['formatter'];
    interval?: number; splitNumber?: number; wavelength?: boolean };
type ToolboxApi = { getDom(): HTMLElement; dispatchAction(action: object): void };
type ToolboxFeature = { show?: boolean; title?: string; icon?: string | Record<string, string>; name?: string;
    pixelRatio?: number; filterMode?: 'none'; onclick?: (model?: unknown, api?: ToolboxApi) => void };
type ResetZoom = { id?: string; start?: number; end?: number };
type ResetView = Omit<EChartsOption, 'dataZoom'> & { dataZoom?: ResetZoom | ResetZoom[] };

export const THIN_X_SYMBOL = 'path://M-5,-4L-4,-5L0,-1L4,-5L5,-4L1,0L5,4L4,5L0,1L-4,5L-5,4L-1,0Z';
const RECTANGLE_ZOOM_ICON = 'path://M0,13.5h26.9 M13.5,26.9V0 M32.1,13.5H58V58H13.5 V32.1';
// ECharts' own Save as Image icon.
const SAVE_IMAGE_ICON = 'path://M4.7,22.9L29.3,45.5L54.7,23.4M4.6,43.6L4.6,58L53.8,58L53.8,43.6M29.2,45.1L29.2,0';

export function dashType(dash?: string): 'solid' | 'dotted' | 'dashed' {
    if (!dash || dash === 'solid') return 'solid';
    if (dash === 'dot' || dash === 'dotted') return 'dotted';
    return 'dashed';
}

export function xyData(x: ArrayLike<number> = [], y: ArrayLike<number | null> = [], extra?: (index: number) => Record<string, unknown>) {
    const size = Math.min(x.length, y.length);
    return Array.from({ length: size }, (_, index) => {
        const value = [x[index], y[index]];
        return extra ? { value, ...extra(index) } : value;
    });
}

export function lineSeries({
    x, y, data, name, color, width = 2, dash = 'solid', symbol = 'none',
    symbolSize = 4, showSymbol = symbol !== 'none', yAxisIndex = 0,
    xAxisIndex = 0, connectNulls = false, areaStyle, stack, z = 2,
    silent = false, emphasis, tooltip, sampling, encode, step,
    lineCap, lineJoin,
}: LineArgs = {}): LineSeriesOption {
    return {
        name,
        type: 'line',
        data: data || xyData(x, y),
        xAxisIndex,
        yAxisIndex,
        showSymbol,
        symbol,
        symbolSize,
        connectNulls,
        lineStyle: {
            color, width, type: dashType(dash),
            ...(lineCap ? { lineCap } : {}),
            ...(lineJoin ? { lineJoin } : {}),
        },
        itemStyle: { color },
        areaStyle,
        stack,
        z,
        silent,
        emphasis,
        tooltip,
        sampling,
        encode,
        step,
        animation: false,
    };
}

export function scatterSeries({
    x, y, data, name, color, symbol = 'circle', symbolSize = 7,
    yAxisIndex = 0, xAxisIndex = 0, z = 4, silent = false, tooltip,
}: ScatterArgs = {}): ScatterSeriesOption {
    return {
        name,
        type: 'scatter',
        data: data || xyData(x, y),
        xAxisIndex,
        yAxisIndex,
        symbol,
        symbolSize,
        itemStyle: { color },
        z,
        silent,
        tooltip,
        animation: false,
    };
}

/**
 * Turn the uncovered regions of `utils/materials/materialRange.js` into the
 * bands `dimmedBandSeries` draws, labelled with the materials short there.
 *
 * Every window that shades material coverage goes through here, so the label
 * cannot drift between one plot and the next.
 *
 * @param {{ x0: number, x1: number, materials: string[] }[]} regions
 * @param {(names: string) => string} bandLabel  `t.materialRange.bandLabel`
 */
export function materialCoverageBands(regions: { x0: number; x1: number; materials: string[] }[], bandLabel: (names: string) => string) {
    return regions.map(region => ({
        x0: region.x0,
        x1: region.x1,
        label: bandLabel(region.materials.join(', ')),
    }));
}

/**
 * Silent decoration series that dims x-axis bands of the plot.
 *
 * Used for wavelength spans where a curve is computed from clamped or
 * extrapolated material data. The shade is the theme's text colour at low
 * opacity, so it reads as a dimmed region in either theme and cannot be
 * mistaken for the coloured bands merit operands draw. Each band may carry a
 * label drawn inside its top edge.
 *
 * @param {{ x0: number, x1: number, label?: string }[]} bands
 */
export function dimmedBandSeries(bands: { x0: number; x1: number; label?: string }[] | null | undefined, colors?: Palette) {
    if (!bands?.length) return [];
    const palette = chartColors(colors);
    const host = lineSeries({ data: [], name: '', color: 'transparent', silent: true });
    host.markArea = {
        silent: true,
        data: bands.map(band => [
            {
                xAxis: band.x0,
                name: band.label || '',
                itemStyle: { color: palette.text, opacity: 0.08 },
                label: {
                    show: !!band.label, position: 'insideTop', distance: 6,
                    color: palette.text, fontSize: 10, opacity: 0.75,
                },
            },
            { xAxis: band.x1 },
        ]),
    };
    host.z = -3;
    return [host];
}

/**
 * `wavelength` says the axis is wavelength in nm. Used as the x axis of
 * `cartesianOption`, it is then kept to the computed range on round ticks,
 * 50 nm apart unless the span needs another step. The window drawing the
 * plot has to say so: the title is display text in the user's language.
 */
export function valueAxis({
    name, color = '#cccccc', gridColor = '#3a3a3a', min, max,
    position = 'bottom', inverse = false, axisLabel, nameGap = 30,
    splitLine = true, scale = false, formatter, interval, splitNumber,
    wavelength = false,
}: AxisArgs = {}) {
    return {
        type: 'value',
        name,
        nameLocation: 'middle',
        nameGap,
        nameTextStyle: { color, fontSize: 11 },
        position,
        inverse,
        min,
        max,
        interval,
        splitNumber,
        scale,
        axisLine: { show: true, lineStyle: { color } },
        axisTick: { show: true },
        axisLabel: {
            color,
            fontSize: 10,
            formatter: formatChartNumber,
            hideOverlap: true,
            ...(axisLabel || {}),
            ...(formatter ? { formatter } : {}),
        },
        splitLine: { show: splitLine, lineStyle: { color: gridColor, width: 1 } },
        ...(wavelength ? { wavelength: true } : {}),
    } satisfies ValueAxis;
}

function chartForToolbox(api: ToolboxApi) {
    const echarts = (globalThis as typeof globalThis & { echarts?: typeof import('echarts') }).echarts;
    return echarts?.getInstanceByDom?.(api.getDom?.());
}

function resetToolboxViewport(api: ToolboxApi, view: ResetView) {
    const chart = chartForToolbox(api);
    if (chart) {
        chart.setOption(view, { notMerge: false, lazyUpdate: false });
        return;
    }
    const zooms = (Array.isArray(view.dataZoom) ? view.dataZoom : [view.dataZoom])
        .filter((zoom): zoom is NonNullable<typeof zoom> => !!zoom);
    const batch = zooms.map(zoom => ({
        ...(zoom.id != null ? { dataZoomId: zoom.id } : {}),
        start: zoom.start ?? 0,
        end: zoom.end ?? 100,
    }));
    api.dispatchAction(batch.length > 1
        ? { type: 'dataZoom', batch }
        : { type: 'dataZoom', ...(batch[0] || { start: 0, end: 100 }) });
}

export function chartToolbox(fileName: string, {
    dataZoom = true, restore = true, colors, resetView,
}: { dataZoom?: boolean; restore?: boolean; colors?: Palette; resetView?: ResetView } = {}): ToolboxComponentOption {
    const palette = chartColors(colors);
    // The toolbox is built from a chart model rather than a component, and
    // every window that owns a chart would otherwise have to thread the locale
    // down to it for these tooltips.
    const locale = getLocale(getCurrentLocale()).chart;
    // ECharts' own Save as Image saves the chart in the colours on screen; this
    // one saves it in the Light theme (chartPicture.js).
    const feature: Record<string, ToolboxFeature> = {
        mySaveAsImage: {
            show: true,
            title: locale.saveImage,
            icon: SAVE_IMAGE_ICON,
            name: `TFStudio_${fileName}`,
            pixelRatio: 2,
            // Loaded on the click: these options are plain data and load without
            // React, and the picture is drawn through plotSurface.js, which needs it.
            onclick: async (_model, api) => {
                try {
                    const { saveChartPicture } = await import('./chartPicture.js');
                    // The public option type omits the API supplied on a custom click.
                    await saveChartPicture(chartForToolbox(api!));
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    window.alert(`${getLocale(getCurrentLocale()).dataTable.saveFailed}\n${message}`);
                }
            },
        },
    };
    // ECharts 6.1's native `restore` action recreates the toolbox model but
    // leaves the previous dataZoom brush controller active. The next rectangle
    // is then handled twice: once against the full axes and immediately again
    // against the first result. Every later restore accumulates another stale
    // controller and collapses the range farther.
    //
    // Reset the zoom models directly instead. This leaves the toolbox instance
    // intact and explicitly exits rectangle mode. Most plots use the full
    // 0–100 dataZoom range. A plot whose opening view is a viewport inside a
    // larger raw domain can supply `resetView`; the same shared action then
    // restores its axes and viewport together rather than inventing a private
    // reset path.
    if (restore) feature.myZoomRestore = {
        show: true,
        title: locale.resetZoom,
        icon: 'path://M3.8,33.4 M47,18.9h9.8V8.7 M56.3,20.1 C52.1,9,40.5,0.6,26.8,2.1C12.6,3.7,1.6,16.2,2.1,30.6 M13,41.1H3.1v10.2 M3.7,39.9c4.2,11.1,15.8,19.5,29.5,18 c14.2-1.6,25.2-14.1,24.7-28.5',
        onclick: (_model, api) => {
            const chartApi = api!;
            chartApi.dispatchAction({
                type: 'takeGlobalCursor',
                key: 'dataZoomSelect',
                dataZoomSelectActive: false,
            });
            if (resetView) {
                resetToolboxViewport(chartApi, resetView);
                return;
            }
            chartApi.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
        },
    };
    // The rectangle tool covers both axes, so dragging a box zooms to that box.
    //
    // `filterMode: 'none'` is what makes that safe. ECharts' default for this
    // tool is 'filter', which drops every point outside the window: on a Y axis
    // that discards the whole curve the moment the box does not span it, and
    // the plot comes back empty. With 'none' the data is left alone and the
    // grid clips it, which is also how the wheel zoom behaves.
    //
    // ECharts pairs the tool with a second icon that steps back through its own
    // zoom history. That history is written only by the rectangle tool, so after
    // a wheel zoom the icon has nothing to undo and does nothing at all. It is
    // drawn as an empty path to keep it off the strip, leaving Reset zoom and a
    // double-click inside the plot as the ways back to the full range.
    if (dataZoom) feature.dataZoom = {
        filterMode: 'none',
        // Declare zoom before the empty back path. ECharts merges defaults into
        // this object without changing existing key order; declaring only back
        // put the zero-width icon first and left a visible blank slot before
        // zoom. The unavoidable zero-width entry now sits after the last icon.
        icon: { zoom: RECTANGLE_ZOOM_ICON, back: 'path://' },
    };
    return {
        show: true,
        zlevel: CHART_CONTROLS_LAYER,
        right: 8,
        top: 6,
        itemSize: 11,
        itemGap: 7,
        padding: [3, 5],
        backgroundColor: palette.paper,
        borderColor: palette.grid,
        borderWidth: 1,
        borderRadius: 4,
        iconStyle: { borderColor: palette.text, borderWidth: 1.25 },
        emphasis: { iconStyle: { borderColor: palette.accent, borderWidth: 1.75 } },
        feature,
    };
}

// Where a tooltip's element is put. It has to leave the chart container or the
// container clips it, but "the body" resolved from the global is the main
// window's: a tool torn off into its own window would have its readout appear
// back in the main window, behind the window that drew it.
export const tooltipContainer = (chartContainer: HTMLElement) => chartContainer?.ownerDocument?.body;

function themedTooltip(tooltip: TooltipComponentOption | undefined, colors?: Palette): TooltipComponentOption | undefined {
    if (!tooltip) return tooltip;
    const palette = chartColors(colors);
    const axisPointer = tooltip.axisPointer ? {
        ...tooltip.axisPointer,
        lineStyle: {
            opacity: 0.5, width: 1,
            ...(tooltip.axisPointer.lineStyle || {}),
            color: palette.text,
        },
        crossStyle: {
            opacity: 0.5, width: 1,
            ...(tooltip.axisPointer.crossStyle || {}),
            color: palette.text,
        },
        label: {
            ...(tooltip.axisPointer.label || {}),
            color: palette.text,
            backgroundColor: palette.paper,
            borderColor: palette.grid,
            borderWidth: 1,
            padding: [2, 4],
        },
    } : undefined;
    return {
        ...tooltip,
        backgroundColor: palette.paper,
        borderColor: palette.grid,
        borderWidth: tooltip.borderWidth ?? 1,
        textStyle: { ...(tooltip.textStyle || {}), color: palette.text },
        ...(axisPointer ? { axisPointer } : {}),
        extraCssText: tooltip.extraCssText
            ?? 'border-radius:4px;box-shadow:0 3px 10px rgba(0,0,0,.18);',
    };
}

function themedToolbox(toolbox: ToolboxComponentOption | undefined, colors?: Palette): ToolboxComponentOption | undefined {
    if (!toolbox) return toolbox;
    const palette = chartColors(colors);
    return {
        ...toolbox,
        backgroundColor: palette.paper,
        borderColor: palette.grid,
        borderWidth: 1,
        borderRadius: 4,
        iconStyle: { ...(toolbox.iconStyle || {}), borderColor: palette.text, borderWidth: 1.25 },
        emphasis: {
            ...(toolbox.emphasis || {}),
            iconStyle: {
                ...(toolbox.emphasis?.iconStyle || {}),
                borderColor: palette.accent,
                borderWidth: 1.75,
            },
        },
    };
}

/**
 * Reproduce the native axis-tooltip layout for a chosen subset of the series.
 *
 * A chart that draws a large family of context curves, one per layer of a
 * stack, would otherwise list every one of them: sixty rows that run off the
 * window and name curves nobody can pick out of the plot anyway.
 */
function axisRows(params: TooltipRows, include: (row: TooltipRow) => boolean, formatValue: Readout, valueSuffix: string, formatX: Readout) {
    const rows = (Array.isArray(params) ? params : [params]).filter(include);
    if (!rows.length) return '';
    return [
        `<div style="margin-bottom:3px">${formatX(rows[0]!.axisValue)}</div>`,
        ...rows.map(row => [
            '<div style="display:flex;gap:14px;align-items:baseline">',
            `<span style="flex:1">${row.marker}${escapeHtml(row.seriesName)}</span>`,
            `<span style="font-weight:600">${formatValue(
                (Array.isArray(row.value) ? row.value[1] : row.value) as number)}${valueSuffix}</span>`,
            '</div>',
        ].join('')),
    ].join('');
}

// A data point's [x, y], whether the point is a bare pair or an object carrying
// extra fields (a target line tags its points with the operand they came from).
function pointValue(point: unknown): unknown {
    return Array.isArray(point) ? point : (point as { value?: unknown } | null | undefined)?.value;
}

const pointXY = (point: unknown) => pointValue(point) as number[] | undefined;

/**
 * The reading of one series closest to `x`, or null if there is none to give.
 *
 * A series is only read inside the span it covers: a curve measured from 400 to
 * 800 nm must report nothing at 900, rather than repeating its last point across
 * the rest of the plot. Data is ascending in x on every chart that uses this, so
 * the search is a bisection.
 */
function readingAt(series: ReadSeries, x: number) {
    const data = series?.data;
    if (!Array.isArray(data) || data.length === 0) return null;
    const first = pointXY(data[0]);
    const last = pointXY(data[data.length - 1]);
    if (!first || !last || x < first[0]! || x > last[0]!) return null;

    let low = 0, high = data.length - 1;
    while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (pointXY(data[mid])![0]! <= x) low = mid; else high = mid;
    }
    const a = pointXY(data[low]), b = pointXY(data[high]);
    const nearest = Math.abs(a![0]! - x) <= Math.abs(b![0]! - x) ? a! : b!;
    return Number.isFinite(nearest[1]) ? nearest : null;
}

const swatch = (color: unknown) =>
    `<span style="display:inline-block;margin-right:4px;border-radius:10px;width:10px;height:10px;background-color:${escapeHtml(color)}"></span>`;

const seriesColor = (series: ReadSeries) =>
    series?.itemStyle?.color || series?.lineStyle?.color || 'transparent';

function seriesPoint(entry: ReadSeries, hit: TooltipRow | undefined, x: number) {
    if (!hit) return readingAt(entry, x);
    const [position, value] = Array.isArray(hit.value) ? hit.value : [x, hit.value];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return [typeof position === 'number' ? position : x, value];
}

// Keep the usual short labels unless two distinct wavelengths would look identical.
function sampleDigits(x: number, at: number, format: AxisReadout) {
    let digits = 5;
    while (digits < 13 && format(x, digits) === format(at, digits)) digits++;
    return digits;
}

/**
 * Every named series read at the pointer, not only the ones ECharts matched.
 *
 * On a value axis ECharts lists a series only where it has a data point exactly
 * at the axis pointer. A measured curve is sampled on the instrument's own
 * wavelength grid, so between the design's samples the readout showed the
 * measurement alone, and on them the design alone. Anything ECharts did match is
 * used as it comes; the rest are read from their own data.
 *
 * Unnamed series are skipped: those are the target lines, markers and band
 * decoration, which are annotations on the plot rather than readings.
 */
function allSeriesRows(params: TooltipRows, series: ReadSeries[], format: { x: AxisReadout; y: Readout; unit: string }) {
    const matched = Array.isArray(params) ? params : [params];
    if (!matched.length) return '';
    const x = matched[0]!.axisValue;
    const byIndex = new Map(matched.map(entry => [entry.seriesIndex, entry]));

    const rows: string[] = [];
    let digits = 5;
    series.forEach((entry, index) => {
        if (!entry?.name) return;
        const hit = byIndex.get(index);
        const point = seriesPoint(entry, hit, x);
        if (!point) return;
        let sample = '';
        if (format.unit && point[0] !== x) {
            const precision = sampleDigits(x, point[0]!, format.x);
            digits = Math.max(digits, precision);
            sample = format.x(point[0]!, precision) + format.unit;
        }
        rows.push([
            '<div style="display:flex;gap:14px;align-items:baseline">',
            `<span style="flex:1">${hit ? hit.marker : swatch(seriesColor(entry))}${escapeHtml(entry.name)}</span>`,
            sample && `<span style="opacity:0.8">${sample}</span>`,
            `<span style="font-weight:600">${format.y(point[1]!)}</span>`,
            '</div>',
        ].join(''));
    });
    if (!rows.length) return '';
    return [`<div style="margin-bottom:3px">${format.x(x, digits)}${format.unit}</div>`, ...rows].join('');
}

/**
 * Tooltip that reads every series at the wavelength under the pointer.
 *
 *   include  optional predicate over the tooltip's own params; only the series
 *            it accepts are listed. Use it where the plot carries more curves
 *            than a tooltip can show.
 *   series   the chart's own series array. Pass it where curves sit on
 *            different x grids, and every one of them is read at the pointer
 *            instead of only those ECharts happened to match.
 *   formatX  writes the x value under the pointer, in the readout's first line
 *            and on the axis label. A chart whose axis is labelled in another
 *            unit than its data passes the conversion.
 *   spectralUnit  label the nearest sample when its wavelength differs from the pointer.
 */
export function axisTooltip({
    cross = true, colors, valueSuffix = '', formatValue = formatChartReadout, formatX = formatChartReadout,
    include, series, spectralUnit,
}: { cross?: boolean; colors?: Palette; valueSuffix?: string; formatValue?: Readout; formatX?: AxisReadout;
    include?: (row: TooltipRow) => boolean; series?: ReadSeries[]; spectralUnit?: string } = {}): TooltipComponentOption {
    const units: Record<string, string> = getLocale(getCurrentLocale()).units;
    const unit = spectralUnit && units[spectralUnit];
    const format = { x: formatX, y: (value: number) => formatValue(value) + valueSuffix, unit: unit ? ' ' + unit : '' };
    const formatter = series
        ? (params: TooltipComponentFormatterCallbackParams) => allSeriesRows(params as TooltipRows, series, format)
        : include
            ? (params: TooltipComponentFormatterCallbackParams) => axisRows(params as TooltipRows, include, formatValue, valueSuffix, formatX)
            : null;
    return themedTooltip({
        trigger: 'axis',
        ...(formatter ? { formatter } : {}),
        appendTo: tooltipContainer,
        confine: true,
        transitionDuration: 0,
        enterable: false,
        padding: [5, 7],
        textStyle: { fontSize: 11, fontWeight: 'normal', lineHeight: 16 },
        axisPointer: {
            type: cross ? 'cross' : 'line', snap: false, animation: false,
            label: {
                fontSize: 10,
                fontWeight: 'normal',
                formatter: params => `${params.axisDimension === 'y'
                    ? formatValue(params.value as number)
                    : formatX(params.value as number)}${
                    params.axisDimension === 'y' ? valueSuffix : ''}`,
            },
        },
        valueFormatter: value => `${formatValue(value as number)}${valueSuffix}`,
        order: 'seriesAsc',
    }, colors)!;
}

export function itemTooltip(colors?: Palette): TooltipComponentOption {
    return themedTooltip({
        trigger: 'item', appendTo: tooltipContainer, confine: true,
        transitionDuration: 0, enterable: false, padding: [5, 7],
        textStyle: { fontSize: 11, fontWeight: 'normal', lineHeight: 16 },
        valueFormatter: value => formatChartReadout(value as number),
    }, colors)!;
}


// A tick on an axis spanning a few parts in 10⁵ of its value, as the index of
// air does, needs seven significant figures to tell its neighbours apart; a
// value that needs more than eight is not a tick.
const TICK_FIGURES = 8;

/**
 * Compact axis-tick formatting, including distinct labels for small decades.
 *
 * A tick is a multiple of a round step, so its value is short and is printed
 * whole. Rounding every tick to a fixed number of decimals made the ticks of a
 * narrow axis read alike, 1.505 and 1.51 both as 1.51. A longer value, such as
 * an axis end a zoom left between ticks, is rounded by its size.
 */
export function formatChartNumber(value: unknown) {
    const number = Number(value);
    if (!Number.isFinite(number)) return String(value ?? '');
    const magnitude = Math.abs(number);
    if (magnitude > 0 && (magnitude < 1e-3 || magnitude >= 1e6)) {
        return toCompactExponential(number, 3);
    }
    const short = Number(number.toPrecision(TICK_FIGURES));
    if (short === Number(number.toPrecision(15))) return String(short);
    const decimals = magnitude >= 100 ? 1 : magnitude >= 1 ? 2 : 4;
    return number.toFixed(decimals).replace(/\.0+$|(\.\d*?[1-9])0+$/, '$1');
}

/** Higher-precision scientific readout used by tooltips and crosshair labels. */
export function formatChartReadout(value: number, significantDigits = 5) {
    return toSignificantFigures(value, significantDigits) ?? String(value ?? '');
}

/** Percentage readout with a stable, plot-wide number of decimal places. */
export function formatPercentReadout(value: unknown, decimals = 3) {
    const number = Number(value);
    if (!Number.isFinite(number)) return String(value ?? '');
    const digits = Math.max(0, Math.floor(decimals));
    return number.toFixed(digits);
}

function cleanTickValue(value: number) {
    return Number(Number(value).toPrecision(12));
}

/** Select a readable 1/2/2.5/5 decade interval for a numeric span. */
export function niceTickInterval(span: number, { targetTicks = 10, min = 0 }: { targetTicks?: number; min?: number } = {}) {
    if (!(Number.isFinite(span) && span > 0)) return Math.max(min, 1);
    const rough = span / Math.max(1, targetTicks);
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const normalized = rough / magnitude;
    const step = [1, 2, 2.5, 5, 10].find(value => value >= normalized) || 10;
    return cleanTickValue(Math.max(min, step * magnitude));
}

/** Round data bounds outward onto the same readable tick grid. */
export function niceAxisBounds(low: number, high: number, options: { minInterval?: number; targetTicks?: number; includeZero?: boolean } = {}) {
    if (!(Number.isFinite(low) && Number.isFinite(high))) return null;
    if (low === high) {
        const pad = Math.max(Math.abs(low) * 0.05, options.minInterval || 1);
        low -= pad;
        high += pad;
    }
    if (low > high) [low, high] = [high, low];
    const interval = niceTickInterval(high - low, {
        targetTicks: options.targetTicks,
        min: options.minInterval,
    });
    let min = Math.floor(low / interval) * interval;
    let max = Math.ceil(high / interval) * interval;
    if (options.includeZero) {
        min = Math.min(0, min);
        max = Math.max(0, max);
    }
    return {
        min: cleanTickValue(min),
        max: cleanTickValue(max),
        interval,
    };
}

export function chartGrid(margin: Grid = {}) {
    const { l, r, t, b, left, right, top, bottom, ...rest } = margin;
    const explicitBottom = bottom ?? b;
    return {
        ...rest,
        left: left ?? l ?? 58,
        right: right ?? r ?? 18,
        top: top ?? t ?? 38,
        ...(explicitBottom != null || margin.height == null
            ? { bottom: explicitBottom ?? 52 }
            : {}),
        containLabel: false,
    };
}

/**
 * Pixel grid of a fixed shape inside a resizable host, centred, as large as
 * fits. `aspect` is its width over its height, 1 for a square; a plot whose
 * axes span different ranges in the same units passes the ratio of the spans,
 * so a unit is as long on one axis as on the other.
 */
export function squareGrid(element: HTMLElement | null | undefined, margin: Grid = {}, aspect = 1) {
    const base = chartGrid(margin);
    if (!element || !Number.isFinite(element.clientWidth) || !Number.isFinite(element.clientHeight)) return base;
    const availableWidth = Math.max(0, element.clientWidth - base.left - base.right);
    const availableHeight = Math.max(0, element.clientHeight - base.top - base.bottom!);
    const height = Math.min(availableHeight, availableWidth / aspect);
    const width = height * aspect;
    const { right: _right, bottom: _bottom, ...fixed } = base;
    return {
        ...fixed,
        left: base.left + Math.max(0, (availableWidth - width) / 2),
        top: base.top + Math.max(0, (availableHeight - height) / 2),
        width,
        height,
    };
}

/** Accept either raw theme tokens or an already-normalized chart palette. */
export function chartColors(colors: Palette = {}) {
    return {
        background: colors.background ?? colors.bg ?? colors.bgColor ?? '#1e1e1e',
        paper: colors.paper ?? colors.panel ?? colors.paperColor ?? '#252526',
        grid: colors.grid ?? colors.border ?? colors.gridColor ?? '#3a3a3a',
        text: colors.text ?? colors.textColor ?? '#cccccc',
        accent: colors.accent ?? colors.accentColor ?? '#007acc',
    };
}

function drawableGrid(grid: Grid | undefined, background: string) {
    const normalized = chartGrid(grid);
    return { ...normalized, show: true, backgroundColor: background, borderWidth: 0 };
}

// A wavelength axis reads best on round 50 nm ticks, which is what an optical
// spectrum sits on.
const WAVELENGTH_INTERVAL_NM = 50;

// Below two ticks there is no axis left to read, and past this many the labels
// collide, ECharts hides all of them, and the split lines go with them. Both
// ends are reached in practice: a wavelength axis re-read as micrometres spans
// hundreds of thousands and asks for ten thousand ticks, the same axis as
// photon energy spans a few units and gets none, and an infrared spectrum out
// to 25 µm asks for five hundred. The span decides the interval in those cases.
const MIN_TICKS = 2;
const MAX_TICKS = 40;

// The coordinate a data point carries along `dim`. A point is an [x, y] pair,
// an object holding the pair in `value` (target lines tag their points with the
// operand they came from), or a bare number, which is a value on its own.
function pointCoordinate(point: unknown, dim: number) {
    const pair = pointValue(point);
    if (Array.isArray(pair)) return pair[dim];
    return dim === 1 ? Number(pair ?? point) : NaN;
}

/**
 * Lowest and highest coordinate drawn across every series along one dimension
 * (0 for x, 1 for y), or null if nothing is drawn there.
 */
export function seriesExtent(series: ReadSeries[] | undefined, dim: number): [number, number] | null {
    let low = Infinity;
    let high = -Infinity;
    for (const item of series || []) {
        // Chart builders pass arrays or typed arrays, including for custom series.
        for (const point of (item?.data || []) as Iterable<unknown>) {
            const value = pointCoordinate(point, dim);
            if (typeof value !== 'number' || !Number.isFinite(value)) continue;
            if (value < low) low = value;
            if (value > high) high = value;
        }
    }
    return high >= low ? [low, high] : null;
}

/** The x extent across every series, or null while it has no width. */
function seriesXExtent(series: ReadSeries[]) {
    const extent = seriesExtent(series, 0);
    return extent && extent[1] > extent[0] ? extent : null;
}

function wavelengthInterval(span: number | null) {
    if (span == null) return WAVELENGTH_INTERVAL_NM;
    const ticks = span / WAVELENGTH_INTERVAL_NM;
    return ticks >= MIN_TICKS && ticks <= MAX_TICKS
        ? WAVELENGTH_INTERVAL_NM
        : niceTickInterval(span);
}

// ECharts labels both ends of an axis with fixed bounds, wherever its ticks
// fall. An end off the step's grid is labelled only when it is half a step or
// more from the round tick beside it, so 380 is not printed against 400.
const ON_GRID = 1e-6;
const endLabelled = (gap: number) => gap < ON_GRID || gap >= 0.5;

function endLabels(min: number | undefined, max: number | undefined, step: number | null) {
    if (!(Number.isFinite(min) && Number.isFinite(max) && step != null && step > 0)) return {};
    return {
        showMinLabel: endLabelled((Math.ceil(min! / step - ON_GRID) * step - min!) / step),
        showMaxLabel: endLabelled((max! - Math.floor(max! / step + ON_GRID) * step) / step),
    };
}

/**
 * The ruling of a wavelength axis drawn over [min, max] nm: a 1, 2, 2.5 or 5
 * step for about `targetTicks` ticks, given as the least and greatest interval
 * so the ticks fall on its multiples, and which ends are labelled. Null for a
 * range with no width.
 */
export function wavelengthRuling(min: number, max: number, targetTicks = 8) {
    if (!(Number.isFinite(min) && Number.isFinite(max) && max > min)) return null;
    const step = niceTickInterval(max - min, { targetTicks });
    return { minInterval: step, maxInterval: step, axisLabel: endLabels(min, max, step) };
}

// A wavelength axis spans the range the window computed over. Left to itself
// ECharts rounds the ends out to its automatic tick step before the fixed 50 nm
// interval is applied, so a range from 399 nm would draw from 300. An axis that
// declares its own bounds keeps them.
//
// The step goes to ECharts as both minInterval and maxInterval, not as
// interval. ECharts starts a fixed interval at the axis minimum, so data from
// 191.6 nm would be ticked 191.6, 241.6, 291.6; a bounded interval is ticked on
// its multiples inside the range, 200, 250, 300. An axis that brings its own
// ruling keeps it.
const bringsOwnRuling = (axis: Extract<Axis, { type?: 'value' }>) => [axis.interval, axis.splitNumber, axis.minInterval].some(value => value != null);

function dataBoundXAxis(axis: Axis, extent: [number, number] | null): Axis;
function dataBoundXAxis(axis: Axis | Axis[] | undefined, extent: [number, number] | null): Axis | Axis[] | undefined;
function dataBoundXAxis(axis: Axis | Axis[] | undefined, extent: [number, number] | null): Axis | Axis[] | undefined {
    if (Array.isArray(axis)) return axis.map(item => dataBoundXAxis(item, extent));
    if (axis?.type !== 'value') return axis;
    const { wavelength, ...plain } = axis;
    const span = extent ? extent[1] - extent[0] : null;
    const unbounded = axis.min == null && axis.max == null;
    const pinTicks = wavelength && !bringsOwnRuling(axis);
    const pinRange = wavelength && unbounded && extent;
    const step = pinTicks ? wavelengthInterval(span) : null;
    const low = Number.isFinite(axis.min) ? axis.min as number : extent?.[0];
    const high = Number.isFinite(axis.max) ? axis.max as number : extent?.[1];
    return {
        ...plain,
        type: 'value',
        scale: true,
        ...(pinTicks ? {
            minInterval: step!, maxInterval: step!,
            axisLabel: { ...plain.axisLabel, ...endLabels(low, high, step) },
        } : {}),
        ...(pinRange ? { min: extent[0], max: extent[1] } : {}),
    };
}

function standardYAxis(axis: YAxisComponentOption): YAxisComponentOption;
function standardYAxis(axis: YAxisComponentOption | YAxisComponentOption[] | undefined): YAxisComponentOption | YAxisComponentOption[] | undefined;
function standardYAxis(axis: YAxisComponentOption | YAxisComponentOption[] | undefined): YAxisComponentOption | YAxisComponentOption[] | undefined {
    if (Array.isArray(axis)) return axis.map(item => standardYAxis(item));
    return axis?.type === 'value' && axis.interval == null && axis.splitNumber == null
        && axis.min === 0 && axis.max === 100
        ? { ...axis, interval: 10 }
        : axis;
}

function normalizedLegend(legend: LegendComponentOption | undefined, series: ReadSeries[]): LegendComponentOption | undefined {
    if (!legend?.show) return legend;
    const named = series.filter((item): item is ReadSeries & { name: string | number } => !!item?.name);
    const byName = new Map(named.map(item => [item.name, item]));
    const source = legend.data || [...byName.keys()];
    const data = source.map(item => {
        if (typeof item === 'number') return item;
        const name = typeof item === 'string' ? item : item.name;
        if (name === undefined || byName.get(name)?.type !== 'line') return item;
        const entry = typeof item === 'string' ? {} : item;
        // ECharts draws a center marker even for symbol-less lines. Hide just the
        // marker so its native legend stroke keeps the curve's color and dash.
        return {
            ...entry, name, icon: 'inherit',
            itemStyle: { ...entry.itemStyle, opacity: 0 },
            lineStyle: { width: 2, ...entry.lineStyle },
        };
    });
    return {
        ...legend,
        itemWidth: legend.itemWidth ?? 24,
        itemHeight: legend.itemHeight ?? 8,
        // The public legend type omits numeric series names.
        data: data as LegendComponentOption['data'],
    };
}

/**
 * Compose the furniture common to native cartesian ECharts options.
 * Window models provide only their axes, series and meaningful exceptions.
 */
export function cartesianOption({
    colors, grid, xAxis, yAxis, series = [], legend = { show: false },
    tooltip = axisTooltip(), fileName, toolbox, title, dataZoom, visualMap,
    graphic, extra = {},
}: { colors?: Palette; grid?: Grid | Grid[]; xAxis?: Axis | Axis[]; yAxis?: YAxisComponentOption | YAxisComponentOption[];
    series?: SeriesOption[]; legend?: LegendComponentOption; tooltip?: TooltipComponentOption; fileName?: string;
    toolbox?: ToolboxComponentOption; title?: EChartsOption['title']; dataZoom?: EChartsOption['dataZoom'];
    visualMap?: EChartsOption['visualMap']; graphic?: EChartsOption['graphic']; extra?: Partial<EChartsOption> } = {}) {
    const palette = chartColors(colors);
    const grids = Array.isArray(grid)
        ? grid.map(item => drawableGrid(item, palette.background))
        : drawableGrid(grid, palette.background);
    // Keep the crosshair on its own canvas. Highlighting even an invisible
    // symbol makes ECharts repaint all the curves on every pointer move.
    const plainLines = tooltip.trigger === 'axis' && series.length > 0
        && series.every(curve => curve.type === 'line' && curve.symbol === 'none');
    return {
        backgroundColor: palette.paper,
        ...(plainLines && { axisPointer: { zlevel: CHART_CONTROLS_LAYER, triggerEmphasis: false } }),
        textStyle: { color: palette.text, fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 11 },
        grid: grids,
        // Scientific X axes represent the computed domain. ECharts otherwise
        // expands positive-only value axes back toward zero.
        xAxis: dataBoundXAxis(xAxis, seriesXExtent(series)),
        yAxis: standardYAxis(yAxis),
        series,
        legend: normalizedLegend(legend, series),
        tooltip: themedTooltip(tooltip, palette),
        toolbox: themedToolbox(
            toolbox ?? (fileName ? chartToolbox(fileName, { colors: palette }) : undefined),
            palette,
        ),
        title,
        dataZoom,
        visualMap,
        graphic,
        animation: false,
        ...extra,
    };
}

export function horizontalLegend({ color = '#cccccc', top = 4, right = 104 }: { color?: string; top?: number; right?: number } = {}): LegendComponentOption {
    return {
        show: true, type: 'scroll', orient: 'horizontal', left: 0, right, top,
        pageIconSize: 9, pageTextStyle: { color, fontSize: 9 },
        textStyle: { color, fontSize: 10 },
    };
}
