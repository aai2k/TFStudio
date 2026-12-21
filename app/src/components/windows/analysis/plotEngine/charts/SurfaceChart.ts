/**
 * The Plot Engine's surface, and everything about drawing it that needs the
 * live chart: the colour bar sized to the pane, the band selected on that bar,
 * and the readout the flat map draws for itself.
 */

import { disposeChart, drawChart, useChartTeardown } from '../../../../ui/plotSurface.js';
import { chartColors, tooltipContainer } from '../../../../ui/chartOptions.js';
import { useWindowVisible } from '../../../windowVisibility.js';
import { plotMargin } from '../../chrome/plot.js';
import { rasteriseHeatmap } from '../heatmapImage.js';
import { colorScale } from './colorScales.js';
import { surfaceLayout, surfaceView } from './surfaceView.js';
import { trackSurfaceHover } from './surfaceHover.js';
import { heatmapEdges, heatmapSample } from './heatmapAxes.js';
import {
    buildSurfaceOption, DEFAULT_BAR_HEIGHT, heatmapExtent, heatmapScale,
    readoutLines, surfaceErrorText, surfacePlotAxisLabel, surfaceZTitle,
} from './surfaceOption.js';
import type { EChartsOption, EChartsType } from 'echarts';
import type { MouseEvent } from 'react';
import type { Palette } from '../../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../../utils/io/newDesign.js';
import type en from '../../../../../constants/locales/en.js';
import type { SurfaceViewSpec as SurfaceSpec, SurfaceResult } from '../surfaceRunner.js';
declare const React: typeof import('react');
declare const ReactDOM: typeof import('react-dom');
type DivRef = { current: HTMLDivElement | null };
type ChartRef = { current: EChartsType | null };
type PlotSize = { width: number; height: number; barHeight: number };
type Readout = { clientX: number; clientY: number; lines: string[] };

const { createElement: h, useMemo, useEffect, useRef, useState } = React;

function surfacePrompt(message: string, c: Palette) {
    return h('div', { style: {
        width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: c.textDim, fontSize: 13, fontStyle: 'italic', textAlign: 'center', padding: 20,
    } }, message);
}

function surfaceError(message: string, c: Palette & { danger?: string }) {
    return h('div', { style: {
        width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: c.danger || '#ef5350', fontSize: 13, textAlign: 'center', padding: 20,
    } }, message);
}

// What the bar cannot have: the grid's own top and bottom margins, plus the
// caption above the bar and the readout under it.
const BAR_INSET = plotMargin().top + plotMargin().bottom + 32;
// Quantised, so a size that settles a few pixels from where it was does not
// count as a change. Rounded down, so a bar never grows past its own plot.
const BAR_STEP = 40;
// How long the size has to hold still before the bar is resized to match.
//
// The bar is the one part of the option that depends on how big the chart is,
// and an option that changes is an option that gets applied: a chart redrawn
// mid-drag is discarded and rebuilt, which is the flicker the whole option
// comparison in plotSurface.js exists to avoid. Waiting for the drag to stop
// keeps the option identical for every frame of it, so the drag redraws
// nothing and the bar is resized once, at the end.
const BAR_SETTLE_MS = 200;

function barHeightFor(element: HTMLElement | null) {
    const available = (element?.clientHeight || 0) - BAR_INSET;
    if (available <= 0) return DEFAULT_BAR_HEIGHT;
    return Math.max(80, Math.floor(available / BAR_STEP) * BAR_STEP);
}

// How far the readout sits from the pointer.
const READOUT_GAP = 14;

/**
 * The value under the pointer.
 *
 * The flat map is one image, so there is no per-cell element for ECharts to
 * hover. The chart converts the pointer to the two axis values, and the
 * readout looks up which cell contains them.
 *
 * Drawn into the same container the charts give their own tooltips, for the
 * same reason: the plot pane clips what leaves it, and a readout near its edge
 * would lose the values it is there to show.
 */
function HeatmapReadout({ at, c, container }: { at: Readout; c: Palette; container: HTMLElement | null | undefined }) {
    if (!container) return null;
    const palette = chartColors(c);
    return ReactDOM.createPortal(h('div', {
        style: {
            position: 'fixed',
            left: at.clientX + READOUT_GAP, top: at.clientY + READOUT_GAP,
            pointerEvents: 'none', zIndex: 9999999, whiteSpace: 'nowrap',
            padding: '5px 7px', borderRadius: 4,
            backgroundColor: palette.paper, color: palette.text,
            border: `1px solid ${palette.grid}`,
            boxShadow: '0 3px 10px rgba(0,0,0,.18)',
            fontSize: 11, lineHeight: '16px',
            fontFamily: 'system-ui, -apple-system, sans-serif',
        },
    }, at.lines.map((line, index) => h('div', { key: index }, line))), container);
}

/**
 * The axis values under a pixel of the plot, or null when it is outside one.
 *
 * The conversion throws while the chart is between options, which is a pointer
 * that has landed nowhere rather than a failure worth reporting.
 */
function gridPointAt(chart: EChartsType, left: number, top: number) {
    try {
        if (!chart.containPixel({ gridIndex: 0 }, [left, top])) return null;
        return chart.convertFromPixel({ gridIndex: 0 }, [left, top]);
    } catch (_) {
        return null;
    }
}

/** Pixel inside the plot to the grid cell under it, or null when outside. */
function cellAt(chart: EChartsType | null, result: SurfaceResult | null, edges: { x: number[]; y: number[] } | null, event: MouseEvent<HTMLDivElement>, element: HTMLDivElement | null) {
    if (!chart || !result?.ok || !edges || !element) return null;
    const box = element.getBoundingClientRect();
    const left = event.clientX - box.left;
    const top = event.clientY - box.top;
    const point = gridPointAt(chart, left, top);
    if (!point) return null;
    const column = heatmapSample(edges.x, point[0]!);
    const row = heatmapSample(edges.y, point[1]!);
    const value = result.z[row]?.[column];
    if (!Number.isFinite(value)) return null;
    return { left, top, clientX: event.clientX, clientY: event.clientY, column, row, value: value! };
}

/**
 * The colour bar's height, measured from the pane and held still during a drag.
 *
 * The observer reports the first size as soon as it starts. That one is taken
 * straight away, so the bar is right on the first paint rather than opening at
 * the fallback and jumping; every size after it is a resize in progress and
 * waits for the drag to stop.
 */
function usePlotSize(divRef: DivRef, chartRef: ChartRef) {
    const [size, setSize] = useState({ barHeight: DEFAULT_BAR_HEIGHT, width: 0, height: 0 });
    const measure = () => {
        const el = divRef.current;
        const barHeight = barHeightFor(el);
        // A heatmap can switch to 3D without another resize notification.
        const width = el?.clientWidth ?? 0;
        const height = el?.clientHeight ?? 0;
        setSize(old => old.barHeight === barHeight && old.width === width && old.height === height
            ? old : { barHeight, width, height });
    };
    const barTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const measuredRef = useRef(false);
    useChartTeardown(divRef, chartRef, () => {
        clearTimeout(barTimerRef.current!);
        if (!measuredRef.current) {
            measuredRef.current = true;
            measure();
            return;
        }
        barTimerRef.current = setTimeout(measure, BAR_SETTLE_MS);
    });
    useEffect(() => () => clearTimeout(barTimerRef.current!), []);
    return size;
}

/** The readout the flat map draws for itself, as the pointer moves over it. */
function useHeatmapReadout(divRef: DivRef, chartRef: ChartRef, { result, spec, design, tracking, t }: { result: SurfaceResult | null; spec: SurfaceSpec; design: SavedDesign; tracking: boolean; t: typeof en }) {
    const [readout, setReadout] = useState<Readout | null>(null);
    useEffect(() => {
        if (!tracking) setReadout(null);
    }, [tracking]);
    const edges = useMemo(() => (result?.ok && tracking ? { x: heatmapEdges(result.x), y: heatmapEdges(result.y) } : null),
        [result, tracking]);
    const clear = () => setReadout(null);
    const onPointer = (event: MouseEvent<HTMLDivElement>) => {
        const cell = cellAt(chartRef.current, result, edges, event, divRef.current);
        setReadout(cell && {
            ...cell,
            lines: readoutLines([
                [spec.titles?.x ?? surfacePlotAxisLabel(spec.xVar, design, t.plotEngine, t.units), result!.x[cell.column]!],
                [spec.titles?.y ?? surfacePlotAxisLabel(spec.yVar, design, t.plotEngine, t.units), result!.y[cell.row]!],
                [spec.titles?.z ?? surfaceZTitle(result, t), cell.value * heatmapScale(spec)],
            ]),
        });
    };
    return {
        readout: tracking ? readout : null,
        handlers: tracking ? { onMouseMove: onPointer, onMouseLeave: clear } : {},
    };
}

/** The stand-in shown instead of the chart when there is no grid to draw. */
function surfaceOverlay(result: SurfaceResult | null, prompt: string | undefined, labels: typeof en.plotEngine, c: Palette) {
    if (!result) {
        return surfacePrompt(
            prompt || labels.surfacePrompt
                || 'Configure the axes and quantity, then press Compute.', c);
    }
    if (!result.ok) return surfaceError(surfaceErrorText(result, labels)!, c);
    return null;
}

// ECharts filters a 3D mesh in place. Replacing the whole option on each
// drag would also replace the camera with its starting pose. Only a raster
// heatmap needs a new image for a changed colour range.
export function trackHeatmapRange(chart: EChartsType | null, raster: boolean, update: (next: [number, number] | null) => void) {
    if (!raster || !chart || chart.isDisposed?.()) return undefined;
    const onSelect = (event: unknown) => {
        const picked = (event as { selected?: number[] } | null | undefined)?.selected;
        update(Array.isArray(picked) ? [picked[0]!, picked[1]!] : null);
    };
    chart.on('datarangeselected', onSelect);
    return () => { if (!chart.isDisposed?.()) chart.off('datarangeselected', onSelect); };
}

// Merge only the layout on resize. The live chart owns the selected range
// and, once the user has moved it, the camera. Restore fits the current pane.
export function resizeSurface(chart: EChartsType, size: PlotSize, depth: boolean, moved: boolean) {
    const { grid3D, ...axes } = surfaceLayout(size, depth);
    const { viewControl: _camera, ...box } = grid3D;
    chart.setOption({
        ...axes, grid3D: moved ? box : grid3D, visualMap: { itemHeight: size.barHeight },
    } as EChartsOption);
}

export function trackCamera(chart: EChartsType, moved: { current: boolean }, size: PlotSize, depth: boolean) {
    const home = surfaceView(size, depth).viewControl;
    // GL also emits camera changes after a resize or Restore. Only user
    // changes away from the fitted view should prevent subsequent refits.
    const change = (event: unknown) => {
        const { alpha, beta, center, distance } = event as typeof home;
        moved.current = alpha !== home.alpha || beta !== home.beta || distance !== home.distance
            || home.center.some((value, i) => value !== center[i]);
    };
    const restore = () => {
        moved.current = false;
        resizeSurface(chart, size, depth, false);
    };
    chart.on('grid3dcamerachanged', change);
    chart.on('restore', restore);
    return () => {
        if (chart.isDisposed()) return;
        chart.off('grid3dcamerachanged', change);
        chart.off('restore', restore);
    };
}

// `prompt` replaces the stand-in shown before a grid exists, for a window that
// sweeps on its own instead of waiting for a Compute press.
export function SurfaceChart({ result, spec, design, c, t, prompt }: { result: SurfaceResult | null; spec: SurfaceSpec; design: SavedDesign; c: Palette; t: typeof en; prompt?: string }) {
    const labels = t.plotEngine;
    const visible = useWindowVisible();
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    // The band selected on the colour bar. Null is the whole range.
    const [range, setRange] = useState<[number, number] | null>(null);
    const measured = usePlotSize(divRef, chartRef);
    const { barHeight } = measured;
    const flat = useMemo(() => ({ barHeight, width: 0, height: 0 }), [barHeight]);
    const size = spec.render === 'heatmap' ? flat : measured;
    // Rasterised when the grid or its colours change, not when the chart is
    // merely redrawn, which is what makes a resize cheap.
    const image = useMemo(
        () => (result?.ok && spec.render === 'heatmap'
            ? rasteriseHeatmap(result, colorScale(spec.colorscale),
                heatmapExtent(result, spec), heatmapScale(spec), range)
            : null),
        [result, spec.render, spec.colorscale, spec.z, range]);
    const scene = useMemo(() => ({ result, spec, design, c, image, range, t }),
        [result, spec, design, c, image, range, t]);
    const previous = useRef<typeof scene | null>(null);
    const moved = useRef(false);
    // A new grid, or a different quantity, spans a different set of values, so
    // a band chosen against the old one would mean nothing against this one.
    useEffect(() => setRange(null), [result, spec.z, spec.render]);
    useEffect(() => {
        const { result, spec, design, c, image, range, t } = scene;
        const mesh = spec.render === 'surface';
        const depth = spec.xVar === 'depth';
        let chart = chartRef.current;
        if (mesh && chart && previous.current === scene) {
            resizeSurface(chart, size, depth, moved.current);
        } else {
            const option = buildSurfaceOption(result, spec, design, c, { ...size, image, range, t });
            if (!option) return disposeChart(divRef.current, chartRef);
            chart = drawChart(divRef.current, chartRef, option);
            previous.current = scene;
            moved.current = false;
        }
        if (mesh && chart) {
            const stopCamera = trackCamera(chart, moved, size, depth);
            const stopHover = trackSurfaceHover(chart);
            return () => { stopCamera(); stopHover(); };
        }
        return trackHeatmapRange(chart, !!image, setRange);
    }, [scene, size]);
    // Only the image map reads itself out; the 3D surface keeps the tooltip
    // ECharts gives its own mesh.
    const { readout, handlers } = useHeatmapReadout(divRef, chartRef,
        { result, spec, design, tracking: visible && !!image, t });
    const overlay = surfaceOverlay(result, prompt, labels, c);
    return h('div', {
        style: { width: '100%', height: '100%', position: 'relative', overflow: 'hidden' },
        ...handlers,
    },
        h('div', { ref: divRef, style: { width: '100%', height: '100%', visibility: overlay ? 'hidden' : 'visible' } }),
        !overlay && readout && h(HeatmapReadout, {
            at: readout, c, container: tooltipContainer(divRef.current!),
        }),
        overlay && h('div', { style: { position: 'absolute', inset: 0 } }, overlay));
}
