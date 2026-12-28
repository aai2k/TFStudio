/**
 * The Plot Engine's surface and the pointer readout for its raster heatmap.
 */

import { disposeChart, drawChart, useChartCleanup } from '../../../../ui/plotSurface.js';
import { chartColors, tooltipContainer } from '../../../../ui/chartOptions.js';
import { rasteriseHeatmap } from '../heatmapImage.js';
import { useVisibleMemo } from '../../useVisibleRequest.js';
import { colorScale } from './colorScales.js';
import { observeSurface } from './surfaceResize.js';
import { heatmapEdges, heatmapSample } from './heatmapAxes.js';
import {
    buildSurfaceOption, heatmapExtent, heatmapScale,
    readoutLines, surfaceErrorText, surfacePlotAxisLabel, surfaceZTitle,
} from './surfaceOption.js';
import type { EChartsType } from 'echarts';
import type { MouseEvent } from 'react';
import type { Palette } from '../../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../../utils/io/newDesign.js';
import type en from '../../../../../constants/locales/en.js';
import type { SurfaceViewSpec as SurfaceSpec, SurfaceResult } from '../surfaceRunner.js';
declare const React: typeof import('react');
declare const ReactDOM: typeof import('react-dom');
type DivRef = { current: HTMLDivElement | null };
type ChartRef = { current: EChartsType | null };
type Readout = { clientX: number; clientY: number; lines: string[] };
type Props = {
    result: SurfaceResult | null; spec: SurfaceSpec; design: SavedDesign;
    c: Palette; t: typeof en; prompt?: string;
};

const { createElement: h, useMemo, useEffect, useRef, useState } = React;

function surfacePrompt(message: string, c: Palette, delayed: boolean) {
    return h('div', { className: delayed ? 'tf-delayed-show' : undefined, style: {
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
    // The preview may be scaled for a moment after a native window resize.
    const left = (event.clientX - box.left) * chart.getWidth() / box.width;
    const top = (event.clientY - box.top) * chart.getHeight() / box.height;
    const point = gridPointAt(chart, left, top);
    if (!point) return null;
    const column = heatmapSample(edges.x, point[0]!);
    const row = heatmapSample(edges.y, point[1]!);
    const value = result.z[row]?.[column];
    if (!Number.isFinite(value)) return null;
    return { left, top, clientX: event.clientX, clientY: event.clientY, column, row, value: value! };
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
                || 'Configure the axes and quantity, then press Compute.', c, !!prompt);
    }
    if (!result.ok) return surfaceError(surfaceErrorText(result, labels)!, c);
    return null;
}

function useHeatmapImage(result: SurfaceResult | null, spec: SurfaceSpec, range: [number, number] | null) {
    // Keep an unchanged raster across tab switches. A grid that finishes
    // in the background only needs pixels if it is still current on reveal.
    return useVisibleMemo(() => {
        if (!result?.ok || spec.render !== 'heatmap') return null;
        return rasteriseHeatmap(result, colorScale(spec.colorscale),
            heatmapExtent(result, spec), heatmapScale(spec), range);
    }, [result, spec.render, spec.colorscale, spec.z, range]);
}

function useSurfaceChart({ result, spec, design, c, t }: Props) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    // The band selected on the colour bar. Null is the whole range.
    const [range, setRange] = useState<[number, number] | null>(null);
    const visible = useChartCleanup(divRef, chartRef);
    const image = useHeatmapImage(result, spec, range);
    const scene = useMemo(() => ({ result, spec, design, c, image, range, t }),
        [result, spec, design, c, image, range, t]);
    const previous = useRef<typeof scene | null>(null);
    const moved = useRef(false);
    // A new grid, or a different quantity, spans a different set of values, so
    // a band chosen against the old one would mean nothing against this one.
    useEffect(() => setRange(null), [result, spec.z, spec.render]);
    React.useLayoutEffect(() => {
        const element = divRef.current;
        if (!element || !visible) return;
        const { result, spec, design, c, image, range, t } = scene;
        if (!result?.ok) return disposeChart(element, chartRef);
        const camera = spec.render === 'surface' ? { depth: spec.xVar === 'depth', moved } : null;
        return observeSurface(element, size => {
            if (previous.current === scene && chartRef.current) return chartRef.current;
            const option = buildSurfaceOption(result, spec, design, c, { ...size, image, range, t });
            if (!option) return null;
            const chart = drawChart(element, chartRef, option);
            previous.current = chart ? scene : null;
            moved.current = false;
            return chart;
        }, { camera, raster: !!image, onRange: setRange });
    }, [scene, visible]);
    return { divRef, chartRef, tracking: visible && !!image };
}

// `prompt` replaces the stand-in shown before a grid exists, for a window that
// sweeps on its own instead of waiting for a Compute press.
export function SurfaceChart(props: Props) {
    const { result, spec, design, c, t, prompt } = props;
    const { divRef, chartRef, tracking } = useSurfaceChart(props);
    const { readout, handlers } = useHeatmapReadout(divRef, chartRef,
        { result, spec, design, tracking, t });
    const overlay = surfaceOverlay(result, prompt, t.plotEngine, c);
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
