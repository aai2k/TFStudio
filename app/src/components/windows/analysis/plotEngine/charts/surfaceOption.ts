/**
 * A computed grid as a chart option, for either way of drawing it.
 *
 * Pure: no React, no chart instance. `render: 'heatmap'` gives a flat cartesian
 * map, anything else the 3D mesh. The flat map is drawn either as one image the
 * caller has already rasterised or as a rectangle per cell, which is the
 * fallback where there is no canvas to rasterise onto.
 */

import { layerSymbol, parseAxisVar, surfaceAxisLabel } from '../../../../../utils/physics/plotQuantities.js';
import {
    cartesianOption, chartToolbox, formatChartNumber, formatChartReadout, itemTooltip,
    niceAxisBounds,
} from '../../../../ui/chartOptions.js';
import { plotMargin } from '../../chrome/plot.js';
import { axisTitle, quantitySymbol, quantityUnit } from '../quantityLabels.js';
import { colorScale } from './colorScales.js';
import { heatmapBands, heatmapEdges } from './heatmapAxes.js';
import type { EChartsOption, CustomSeriesRenderItemParams, CustomSeriesRenderItemAPI, SeriesOption, TooltipComponentOption, XAxisComponentOption, YAxisComponentOption, VisualMapComponentOption } from 'echarts';
import type { Palette } from '../../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../../utils/io/newDesign.js';
import type en from '../../../../../constants/locales/en.js';
import type { SurfaceViewSpec as SurfaceSpec, SurfaceResult } from '../surfaceRunner.js';
import type { HeatmapImage } from '../heatmapImage.js';
import { depthView, interfaceLines } from './depthSurface.js';
type Extent = { min: number; max: number };
type View = { t: typeof en; barHeight?: number; width?: number; height?: number; image?: HeatmapImage | null; range?: [number, number] | null };

const SURFACE_INTERACTION = Object.freeze({
    rotateSensitivity: 2.5,
    zoomSensitivity: 2,
    panSensitivity: 1.5,
});

/** `labels` is t.plotEngine and `units` t.units, which writes a thickness axis's unit. */
export function surfacePlotAxisLabel(token: string, design: SavedDesign, labels: typeof en.plotEngine, units: typeof en.units) {
    const parsed = parseAxisVar(token);
    if (parsed.kind === 'thk') return `${layerSymbol(design, parsed.layer!)} d (${units.nm})`;
    return surfaceAxisLabel(token, design, labels);
}

/**
 * The quantity's full name, for a tooltip, a series or a table heading: T, R,
 * A and MF by the names t.plotEngine gives them, the others by their symbol.
 * The compute returns the quantity as a key.
 */
export function surfaceZLabel(result: { zKey?: string } | null | undefined, t: typeof en) {
    const key = result?.zKey;
    return key ? ((t.plotEngine as unknown as Record<string, string>)[`z${key}`] || quantitySymbol(key, t)) : '';
}

/** The full name with the unit the surface draws the quantity in, as in "Transmittance (%)". */
export function surfaceZTitle(result: { zKey?: string } | null | undefined, t: typeof en) {
    return axisTitle([surfaceZLabel(result, t)], quantityUnit(result?.zKey!, t));
}

/**
 * Why a grid could not be computed. A throw carries its own message and has no
 * key, so it is passed through as it arrived.
 */
export function surfaceErrorText(result: { errorKey?: string; errorArgs?: unknown[]; error?: string } | null | undefined, labels: Partial<typeof en.plotEngine> = {}) {
    const entry = result?.errorKey && (labels as unknown as Record<string, string | ((...args: unknown[]) => string)>)[result.errorKey];
    if (typeof entry === 'function') return entry(...(result!.errorArgs || []));
    return entry || result?.error || labels.errCannotCompute;
}

function surfaceData(result: SurfaceResult, scale = 1, categorical = false) {
    const data = [];
    for (let yIndex = 0; yIndex < result.y.length; yIndex++) {
        for (let xIndex = 0; xIndex < result.x.length; xIndex++) {
            data.push([
                categorical ? xIndex : result.x[xIndex]!,
                categorical ? yIndex : result.y[yIndex]!,
                result.z[yIndex]![xIndex]! * scale,
            ]);
        }
    }
    return data;
}

// T, R and A are fractions of the incident flux and are shown as percentages.
export function isPercentQuantity(spec: SurfaceSpec) { return ['T', 'R', 'A'].includes(spec.z); }
export function heatmapScale(spec: SurfaceSpec) { return isPercentQuantity(spec) ? 100 : 1; }

/** Widen `bounds` to cover one row's evaluated cells. */
function widenToRow(bounds: Extent, row: number[], scale: number) {
    for (const cell of row) {
        const value = cell * scale;
        if (!Number.isFinite(value)) continue;
        if (value < bounds.min) bounds.min = value;
        if (value > bounds.max) bounds.max = value;
    }
}

/**
 * The range of values in the grid.
 *
 * Cells the sweep could not evaluate are skipped. A grid point that cannot be
 * computed comes back as NaN, and taking one of those into the extent carries
 * both ends to NaN, which maps every cell to the bottom of the scale: a map
 * with one hole in it would then misreport every value it does have.
 *
 * Reads the grid itself rather than the [x, y, z] triples a cell series is
 * built from. On a large grid, building hundreds of thousands of triples to
 * find two numbers is the most expensive part of a redraw.
 */
function valueExtent(result: SurfaceResult, scale = 1) {
    const bounds = { min: Infinity, max: -Infinity };
    for (const row of result.z) {
        if (row) widenToRow(bounds, row, scale);
    }
    // A grid with nothing in it still needs a range for the bar to draw on.
    if (!Number.isFinite(bounds.min)) return { min: 0, max: 1 };
    const { min, max } = bounds;
    return { min, max: max > min ? max : min + 1e-12 };
}

// Exactly the range the colour bar spans, so the image and the bar cannot
// disagree about which colour a value is.
export function heatmapExtent(result: SurfaceResult, spec: SurfaceSpec) {
    return valueExtent(result, heatmapScale(spec));
}

function axis3D(name: string, c: Palette, bounds: Extent | null | undefined) {
    return {
        type: 'value', name,
        ...(bounds || {}),
        nameTextStyle: { color: c.text, fontSize: 11 },
        axisLabel: { color: c.text, fontSize: 9, formatter: formatChartNumber },
        axisLine: { lineStyle: { color: c.border } },
        splitLine: { lineStyle: { color: c.border } },
        axisPointer: { lineStyle: { color: c.text } },
    };
}

/**
 * The interval an axis was actually swept over.
 *
 * A 3D value axis is left to work its own range out, and ECharts forces that
 * range to include zero. A 400 to 800 nm sweep was drawn from 0, with every
 * sample crammed into the right-hand half of the box, so the bounds are given
 * to it instead. There is no data outside the sweep, so they are its ends.
 */
function sweptBounds(values: number[]) {
    const first = values[0]!;
    const last = values[values.length - 1]!;
    const min = Math.min(first, last);
    const max = Math.max(first, last);
    // Both ends entered the same leaves an axis with no width to draw on.
    return max > min ? { min, max } : niceAxisBounds(min, max);
}

function heatmapAxis(edges: number[], name: string, c: Palette) {
    const first = edges[0]!;
    const last = edges[edges.length - 1]!;
    return {
        type: 'value', name, min: Math.min(first, last), max: Math.max(first, last),
        inverse: first > last, splitNumber: 8,
        nameLocation: 'middle', nameGap: 28,
        nameTextStyle: { color: c.text, fontSize: 11 },
        axisLine: { show: true, lineStyle: { color: c.text } },
        axisTick: { show: true },
        axisLabel: {
            color: c.text, fontSize: 10, hideOverlap: true,
            formatter: formatChartNumber,
        },
        splitLine: { show: false },
    };
}

// Where the point is, then what it reads, as one `name: value` line each. The
// quantity names its own value rather than heading the readout, so the number
// is never left as a bare figure at the bottom with its name three lines above
// it. Taken as `[name, value]` pairs, because the flat map builds the same
// three lines for the readout it draws itself.
export function readoutLines(pairs: [string, number][]) {
    return pairs.map(([name, value]) => `${name}: ${formatChartReadout(value)}`);
}

function surfaceTooltip(result: SurfaceResult, xName: string, yName: string, zLabel: string, c: Palette) {
    return {
        ...itemTooltip(c),
        formatter: ({ value }: { value: number[] }) => readoutLines([
            [xName, result.x[value[0]!]!],
            [yName, result.y[value[1]!]!],
            [zLabel, value[2]!],
        ]).join('<br/>'),
    };
}

function surface3DTooltip(xName: string, yName: string, zLabel: string, c: Palette) {
    return {
        ...itemTooltip(c),
        formatter: ({ value }: { value: number[] }) => readoutLines([
            [xName, value[0]!],
            [yName, value[1]!],
            [zLabel, value[2]!],
        ]).join('<br/>'),
    };
}

// ECharts gives a continuous visual map a fixed 140 px bar whatever the chart
// is, which reads as a stub in a full-height window. `barHeight` is what the
// chart measured for its own box; the fallback is the height a half-pane plot
// works out to, so a caller that cannot measure still gets a usable bar.
export const DEFAULT_BAR_HEIGHT = 160;

/**
 * The bar's end labels, at the precision the bar itself can resolve.
 *
 * A number is worth only as many places as the range it sits in. A
 * transmittance floor of 5.24e-24 on a bar running to 99.5 is zero, and
 * spelling it out in full runs the label off the bar and over the plot, since
 * the labels are drawn in the margin beside it. Ends are therefore rounded to
 * the span rather than formatted on their own.
 */
function barTickFormat(extent: Extent) {
    const span = Math.abs(extent.max - extent.min);
    if (!(span > 0)) return formatChartNumber;
    // Two places past the span's leading digit: enough to tell the ends and the
    // middle of the bar apart, and no more digits than it has room for.
    const decimals = Math.max(0, Math.min(100, 2 - Math.floor(Math.log10(span))));
    return (value: number) => {
        const number = Number(value);
        if (!Number.isFinite(number)) return String(value ?? '');
        const rounded = Number(number.toFixed(decimals));
        return rounded === 0 ? '0' : formatChartNumber(rounded);
    };
}

function colorBar({ label, colors, extent, barHeight, c, legendOnly = false, range = null }: { label: string; colors: string[]; extent: Extent; barHeight: number; c: Palette; legendOnly?: boolean; range?: [number, number] | null }) {
    return {
        type: 'continuous', min: extent.min, max: extent.max, dimension: 2,
        right: 10, top: 'middle', itemWidth: 16, itemHeight: barHeight,
        formatter: barTickFormat(extent),
        // Hover linking fades both handle labels to 10% opacity.
        hoverLink: false,
        text: [label, ''], textStyle: { color: c.text, fontSize: 11, fontWeight: 600, backgroundColor: c.panel },
        inRange: { color: colors }, calculable: true,
        // An image already carries the colours, so the bar maps no series. Its
        // handles still narrow the band, which the window applies by clearing
        // the cells outside it when it rasterises. The band travels in the
        // option so a redraw leaves the handles where the user put them.
        ...(legendOnly ? { seriesIndex: [], ...(range ? { range } : {}) } : { seriesIndex: 0 }),
    };
}

function heatmapRect(api: CustomSeriesRenderItemAPI, xFrom: number, xTo: number, yFrom: number, yTo: number) {
    const [x0, y0] = api.coord([xFrom, yFrom]) as [number, number];
    const [x1, y1] = api.coord([xTo, yTo]) as [number, number];
    return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
}

/** Reuse the same raster on resize, blitting unequal edge cells at their own widths. */
function heatmapImageSeries(zLabel: string, image: HeatmapImage, xEdges: number[], yEdges: number[]) {
    const xBands = heatmapBands(xEdges, image.stride[0]);
    const yBands = heatmapBands(yEdges, image.stride[1]);
    return {
        name: zLabel, type: 'custom', coordinateSystem: 'cartesian2d',
        data: [0], animation: false, silent: true,
        // The canvas reaches the chart only through the closure below, and the
        // option comparison in plotSurface.js reads every function as equal, so
        // a freshly rasterised grid would look like no change at all and the
        // chart would go on drawing the previous one. Its id is what that
        // comparison sees instead. ECharts ignores the field.
        imageId: image.imageId,
        renderItem: (params: CustomSeriesRenderItemParams, api: CustomSeriesRenderItemAPI) => ({
            type: 'group',
            clipPath: { type: 'rect', shape: params.coordSys },
            children: yBands.flatMap(y => xBands.map(x => ({
                type: 'image',
                style: {
                    ...heatmapRect(api, x.from, x.to, y.from, y.to),
                    image, sx: x.start, sy: image.height - y.end,
                    sWidth: x.end - x.start, sHeight: y.end - y.start,
                },
            }))),
        }),
    };
}

// One rectangle per cell, each of them hit-testable. Kept for a caller with no
// canvas to rasterise onto, such as a server render.
function heatmapCellSeries(zLabel: string, heatmap: number[][], xEdges: number[], yEdges: number[], c: Palette) {
    return {
        name: zLabel, type: 'custom', coordinateSystem: 'cartesian2d', data: heatmap,
        progressive: 5000, animation: false, encode: { x: [], y: [], tooltip: [0, 1, 2] },
        renderItem: (_params: CustomSeriesRenderItemParams, api: CustomSeriesRenderItemAPI) => {
            if (!Number.isFinite(api.value(2))) return;
            const x = Number(api.value(0)), y = Number(api.value(1));
            return {
                type: 'rect',
                shape: heatmapRect(api, xEdges[x]!, xEdges[x + 1]!, yEdges[y]!, yEdges[y + 1]!),
                style: { fill: api.visual('color') },
                emphasis: { style: { stroke: c.text, lineWidth: 1 } },
            };
        },
    };
}

/**
 * The chart option for a computed grid.
 *
 * `view` is how the grid is being shown rather than what is in it:
 * `barHeight` the colour bar's measured height, `image` the grid already
 * rasterised, and `range` the band selected on the bar. `t` is the locale.
 */
export function buildSurfaceOption(result: SurfaceResult | null, spec: SurfaceSpec, design: SavedDesign, c: Palette, view: View = {} as View): EChartsOption | null {
    const { t, barHeight = DEFAULT_BAR_HEIGHT, image = null, range = null } = view;
    if (!result?.ok) return null;
    const xName = spec.titles?.x ?? surfacePlotAxisLabel(spec.xVar, design, t.plotEngine, t.units);
    const yName = spec.titles?.y ?? surfacePlotAxisLabel(spec.yVar, design, t.plotEngine, t.units);
    const colors = colorScale(spec.colorscale);
    const percent = isPercentQuantity(spec);
    const scale = heatmapScale(spec);
    const zLabel = spec.titles?.z ?? surfaceZTitle(result, t);
    // The tooltip and the series name carry the quantity's full name. The
    // captions on the chart itself take the symbol instead: a colour bar sits in
    // a margin about as wide as it is, and "Transmittance (%)" centred over it
    // runs off the edge of a narrow split-pane window.
    const barLabel = spec.titles?.z ?? axisTitle([quantitySymbol(spec.z, t)], quantityUnit(spec.z, t));
    const zAxisLabel = percent ? '%' : zLabel;
    const extent = valueExtent(result, scale);
    const zBounds = niceAxisBounds(extent.min, extent.max, {
        targetTicks: 6, minInterval: percent ? 1 : 0,
    });
    if (spec.render === 'heatmap') {
        const xEdges = heatmapEdges(result.x);
        const yEdges = heatmapEdges(result.y);
        return cartesianOption({
            colors: c,
            grid: { ...plotMargin(), right: 84 },
            fileName: 'surface',
            // An image has one element, so there is nothing per cell to hover,
            // and the window reads the grid out under the pointer itself. Said
            // rather than left out: the shared option falls back to an axis
            // tooltip for a missing key, which would put a second crosshair and
            // readout on top of the window's own.
            tooltip: image
                ? { show: false }
                : surfaceTooltip(result, xName, yName, zLabel, c) as unknown as TooltipComponentOption,
            xAxis: heatmapAxis(xEdges, xName, c) as XAxisComponentOption,
            yAxis: heatmapAxis(yEdges, yName, c) as YAxisComponentOption,
            visualMap: colorBar({
                label: barLabel, colors, extent, barHeight, c,
                legendOnly: !!image, range,
            }) as VisualMapComponentOption,
            series: [image
                ? heatmapImageSeries(zLabel, image, xEdges, yEdges)
                : heatmapCellSeries(zLabel, surfaceData(result, scale, true), xEdges, yEdges, c),
                ...interfaceLines(result, yEdges)] as unknown as SeriesOption[],
        });
    }
    const depth = spec.xVar === 'depth' ? depthView(view) : null;
    return {
        backgroundColor: c.panel || '#252526',
        textStyle: { color: c.text, fontFamily: 'system-ui, -apple-system, sans-serif' },
        tooltip: surface3DTooltip(xName, yName, zLabel, c),
        toolbox: chartToolbox('surface', { dataZoom: false, colors: c }),
        visualMap: colorBar({ label: barLabel, colors, extent, barHeight, c }),
        grid3D: {
            show: true,
            left: 8, right: 66, top: 28, bottom: 18,
            boxWidth: 110, boxDepth: 110, boxHeight: 76,
            ...depth,
            environment: c.panel,
            axisPointer: { show: true },
            viewControl: {
                // Leave room for both tick labels at the near corner of the box.
                projection: 'perspective', alpha: 24, beta: -42, distance: 242,
                ...depth?.viewControl,
                ...SURFACE_INTERACTION,
            },
            light: { main: { intensity: 1.15, shadow: false }, ambient: { intensity: 0.55 } },
        },
        xAxis3D: axis3D(xName, c, sweptBounds(result.x)),
        yAxis3D: axis3D(yName, c, sweptBounds(result.y)),
        zAxis3D: axis3D(zAxisLabel, c, zBounds),
        series: [{
            // The mesh is the one series that wants the grid as points; the
            // flat map draws an image or its own cells and never reads this.
            type: 'surface', name: zLabel, data: surfaceData(result, scale),
            dataShape: [result.y.length, result.x.length],
            shading: 'lambert', wireframe: { show: false },
            itemStyle: { opacity: 1 }, silent: false,
        }, ...interfaceLines(result)],
        animation: false,
    } as unknown as EChartsOption;
}
