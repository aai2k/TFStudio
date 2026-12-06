import type { EChartsType, LineSeriesOption } from 'echarts';
import type { PointerEvent, RefObject } from 'react';
import { plotMargin } from '../chrome/plot.js';
import type { BandMark, WavelengthBand } from './bandMeasurements.js';
import { plotPercent } from './yScale.js';
import { setChartPictureAnnotation } from '../../../ui/chartPicture.js';

declare const React: typeof import('react');
type Props = { chartRef: RefObject<EChartsType | null>; range?: { min: number; max: number };
    band?: WavelengthBand | null; marked?: BandMark | null; yScale?: string;
    color: string; onBand: (band: WavelengthBand) => void };
const { createElement: h, useEffect, useLayoutEffect, useState } = React;
const margin = plotMargin();

function bandAnnotations(band: Props['band'], marked: Props['marked'], yScale: Props['yScale']) {
    const vertical = marked && 'nm' in marked ? marked.nm : null;
    if (!marked || !('crossing' in marked)) return { band, vertical, edges: [], level: null };
    const { crossing, quantity } = marked;
    const level = plotPercent(yScale, quantity)(crossing.value);
    const edges = [crossing.left, crossing.right].flatMap(nm => nm == null ? [] : [nm]);
    return { band, vertical, edges, level };
}

type BandAnnotations = ReturnType<typeof bandAnnotations>;

// Measure annotations sit above the canvas so changing a band does not redraw the spectrum.
function projectBand(chart: EChartsType, { band, vertical, edges, level }: BandAnnotations) {
    const x = (nm: number) => chart.convertToPixel({ xAxisIndex: 0 }, nm) - margin.left;
    return {
        shade: band ? [x(band[0]), x(band[1])] as const : null,
        vertical: vertical == null ? null : x(vertical),
        edges: edges.map(x),
        y: level == null ? null : chart.convertToPixel({ yAxisIndex: 0 }, level) - margin.top,
    };
}

function pictureAnnotation({ band, vertical, edges, level }: BandAnnotations, color: string): LineSeriesOption | undefined {
    const points = level == null ? [] : edges.map(nm => ({ name: String(nm), coord: [nm, level] }));
    if (!band && vertical == null && !points.length) return;
    const lines: NonNullable<LineSeriesOption['markLine']>['data'] = vertical != null ? [{ xAxis: vertical }]
        : points.length === 2 ? [[points[0]!, points[1]!]] : [];
    return {
        type: 'line', data: [], silent: true, tooltip: { show: false },
        markArea: band ? { silent: true, itemStyle: { color, opacity: 0.1 },
            data: [[{ xAxis: band[0] }, { xAxis: band[1] }]] } : undefined,
        markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color }, data: lines },
        markPoint: { silent: true, symbol: 'circle', symbolSize: 6, label: { show: false },
            itemStyle: { color }, data: points },
    };
}

function useBandPixels({ chartRef, band, marked, yScale, color }: Props) {
    const [pixels, setPixels] = useState<ReturnType<typeof projectBand> | null>(null);
    useLayoutEffect(() => {
        const chart = chartRef.current;
        if (!chart || chart.isDisposed()) return;
        const annotations = bandAnnotations(band, marked, yScale);
        const refresh = () => setPixels(projectBand(chart, annotations));
        setChartPictureAnnotation(chart, pictureAnnotation(annotations, color));
        refresh();
        chart.on('finished', refresh);
        return () => {
            setChartPictureAnnotation(chart);
            if (!chart.isDisposed()) chart.off('finished', refresh);
        };
    }, [chartRef, band, marked, yScale, color]);
    return pixels;
}

function shade(span: readonly [number, number], color: string, preview: boolean) {
    return h('div', { className: 'oe-band-shade', 'data-preview': preview, style: {
        position: 'absolute', top: 0, bottom: 0, left: Math.min(...span), width: Math.abs(span[1] - span[0]),
        background: color, opacity: preview ? 0.18 : 0.1, pointerEvents: 'none',
    } });
}

function bandMarkers(pixels: ReturnType<typeof projectBand>, color: string) {
    const { vertical, edges, y } = pixels;
    if (vertical != null) return h('div', { style: {
        position: 'absolute', top: 0, bottom: 0, left: vertical, borderLeft: `1px dashed ${color}`,
    } });
    if (y == null) return null;
    return h(React.Fragment, null,
        edges.length === 2 && h('div', { style: {
            position: 'absolute', left: Math.min(...edges), top: y, width: Math.abs(edges[1]! - edges[0]!),
            borderTop: `1px dashed ${color}`,
        } }),
        ...edges.map((x, index) => h('div', { key: index, style: {
            position: 'absolute', top: y - 3, left: x - 3, width: 6, height: 6, borderRadius: '50%', background: color,
        } })));
}

export function BandDrag(props: Props) {
    const { chartRef, range, color, onBand } = props;
    const [drag, setDrag] = useState<[number, number] | null>(null);
    const [nativeMenu, setNativeMenu] = useState(false);
    const pixels = useBandPixels(props);
    useEffect(() => {
        const shift = (e: KeyboardEvent) => setNativeMenu(e.shiftKey);
        const reset = () => setNativeMenu(false);
        window.addEventListener('keydown', shift);
        window.addEventListener('keyup', shift);
        window.addEventListener('blur', reset);
        return () => {
            window.removeEventListener('keydown', shift);
            window.removeEventListener('keyup', shift);
            window.removeEventListener('blur', reset);
        };
    }, []);
    const offset = (event: PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        return Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    };
    function finish(event: PointerEvent<HTMLDivElement>) {
        if (!drag) return;
        const x = offset(event);
        setDrag(null);
        if (Math.abs(x - drag[0]) < 2) return;
        const wavelength = (pixel: number) => chartRef.current?.convertFromPixel(
            { xAxisIndex: 0, yAxisIndex: 0 }, [margin.left + pixel, margin.top + 1])?.[0] ?? NaN;
        const a = wavelength(drag[0]), b = wavelength(x);
        const low = Math.max(range?.min ?? 0, Math.min(a, b));
        const high = Math.min(range?.max ?? Infinity, Math.max(a, b));
        if (low > 0 && high > low) onBand([low, high]);
    }
    const span = drag ?? pixels?.shade;
    return h('div', {
        className: 'oe-band-drag',
        style: { position: 'absolute', ...margin, overflow: 'hidden', cursor: 'crosshair', touchAction: 'none', pointerEvents: nativeMenu ? 'none' : 'auto' },
        onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const x = offset(event);
            setDrag([x, x]);
        },
        onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
            if (drag && event.isPrimary) setDrag([drag[0], offset(event)]);
        },
        onPointerUp: finish, onPointerCancel: () => setDrag(null), onLostPointerCapture: () => setDrag(null),
    }, span && shade(span, color, drag !== null),
        !drag && pixels && h('div', { className: 'oe-band-markers', style: { pointerEvents: 'none' } }, bandMarkers(pixels, color)));
}
