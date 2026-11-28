import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { squareGrid } from '../../../ui/chartOptions.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { plotMargin } from '../chrome/plot.js';
import { ADMITTANCE_ZOOM_IDS, buildAdmittanceOption } from './chartFigure.js';
import { bindRecut, rememberDrawing } from './recutArcs.js';

import type { EChartsType } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.ts';
import type { PlotLocus } from './chartFigure.js';
declare const React: typeof import('react');
type Zoom = { id?: string; start: number; end: number };
type ZoomPatch = { dataZoomId: string; start: number; end: number };
type Axis = { min?: number; max?: number };
type Option = { xAxis?: Axis | Axis[]; yAxis?: Axis | Axis[] };
type Pointer = { offsetX: number; offsetY: number; wheelDelta?: number; event?: { deltaY?: number; button?: number; preventDefault?: () => void } };
type Rect = { x: number; y: number; width: number; height: number };
type NavigationChart = { getModel: () => { findComponents: (query: { mainType: string }) => { id: string; option: Zoom }[];
    getComponent?: (type: string, index: number) => { coordinateSystem?: { getRect?: () => Rect } } | undefined };
    getOption: () => Option; setOption: (option: object, settings: object) => void;
    dispatchAction: (action: object) => void; containPixel?: (finder: string, point: number[]) => boolean;
    on: (event: string, callback: (event: { key?: string; dataZoomSelectActive?: boolean }) => void) => void;
    getZr: () => { on: (event: string, callback: (event: Pointer) => void) => void; setCursorStyle?: (cursor: string) => void } };
type Pan = { startX: number; startY: number; x: number; y: number; rect: Rect; zooms: Zoom[] };
const { createElement: h, useEffect, useRef } = React;
const progressivelyZoomable = new WeakSet<NavigationChart>();
const DOMAIN_GROWTH = 2;
const AFTER_GROW_START = 22.5;
const AFTER_GROW_END = 77.5;
const MIN_ZOOM_SPAN = 0.01;
const WHEEL_ZOOM_FACTOR = 1.18;

function first<T>(component: T | T[] | undefined) {
    return Array.isArray(component) ? component[0] : component;
}

function expandedAxis(axis: Axis | undefined) {
    const min = Number(axis?.min), max = Number(axis?.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) return null;
    const center = (min + max) / 2;
    const half = (max - min) * DOMAIN_GROWTH / 2;
    if (!Number.isFinite(center - half) || !Number.isFinite(center + half)) return null;
    return { min: center - half, max: center + half };
}

function boundedWindow(center: number, span: number) {
    const width = Math.min(100, Math.max(MIN_ZOOM_SPAN, span));
    let start = center - width / 2;
    let end = center + width / 2;
    if (start < 0) { end -= start; start = 0; }
    if (end > 100) { start -= end - 100; end = 100; }
    return { start: Math.max(0, start), end: Math.min(100, end) };
}

function axisZooms(zooms: Zoom[] | Zoom | null | undefined) {
    const source = Array.isArray(zooms) ? zooms : zooms ? [zooms] : [];
    const byId = new Map(source.map(zoom => [zoom?.id, zoom]));
    const x = byId.get(ADMITTANCE_ZOOM_IDS.x);
    const y = byId.get(ADMITTANCE_ZOOM_IDS.y);
    if (!x || !y) return null;
    return { x, y };
}

function zoomSpan(zoom: Zoom) {
    return Math.max(MIN_ZOOM_SPAN, Number(zoom.end) - Number(zoom.start));
}

function zoomPatch(id: string, range: { start: number; end: number }) {
    return { dataZoomId: id, start: range.start, end: range.end };
}

/** Lock Re(Y) and Im(Y) to the same visible span, containing a box selection. */
export function lockAdmittanceZoom(zooms: Zoom[] | Zoom | null | undefined): [ZoomPatch, ZoomPatch] | null {
    const axes = axisZooms(zooms);
    if (!axes) return null;
    const span = Math.max(zoomSpan(axes.x), zoomSpan(axes.y));
    return [
        zoomPatch(ADMITTANCE_ZOOM_IDS.x,
            boundedWindow((Number(axes.x.start) + Number(axes.x.end)) / 2, span)),
        zoomPatch(ADMITTANCE_ZOOM_IDS.y,
            boundedWindow((Number(axes.y.start) + Number(axes.y.end)) / 2, span)),
    ];
}

export function panAdmittanceZoom(zooms: Zoom[] | Zoom | null | undefined, dxFraction: number, dyFraction: number) {
    const locked = lockAdmittanceZoom(zooms);
    if (!locked) return null;
    const span = zoomSpan(locked[0]);
    const xCenter = (locked[0].start + locked[0].end) / 2 - dxFraction * span;
    const yCenter = (locked[1].start + locked[1].end) / 2 + dyFraction * span;
    return [
        zoomPatch(ADMITTANCE_ZOOM_IDS.x, boundedWindow(xCenter, span)),
        zoomPatch(ADMITTANCE_ZOOM_IDS.y, boundedWindow(yCenter, span)),
    ];
}

export function zoomAdmittanceAt(zooms: Zoom[] | Zoom | null | undefined, xFraction: number, yFraction: number, factor: number) {
    const locked = lockAdmittanceZoom(zooms);
    if (!locked) return null;
    const oldSpan = zoomSpan(locked[0]);
    const newSpan = Math.min(100, Math.max(MIN_ZOOM_SPAN, oldSpan * factor));
    const anchorX = locked[0].start + xFraction * oldSpan;
    const anchorY = locked[1].start + yFraction * oldSpan;
    return [
        zoomPatch(ADMITTANCE_ZOOM_IDS.x,
            boundedWindow(anchorX + (0.5 - xFraction) * newSpan, newSpan)),
        zoomPatch(ADMITTANCE_ZOOM_IDS.y,
            boundedWindow(anchorY + (0.5 - yFraction) * newSpan, newSpan)),
    ];
}

/** Grow the Re(Y)/Im(Y) navigation domain without changing its square shape. */
export function expandAdmittanceNavigation(option: Option | null | undefined) {
    const xAxis = expandedAxis(first(option?.xAxis));
    const yAxis = expandedAxis(first(option?.yAxis));
    if (!xAxis || !yAxis) return null;
    return {
        xAxis: [xAxis], yAxis: [yAxis],
        // Show a little more immediately, but leave room on both sides for the
        // next ordinary wheel gestures before another expansion is needed.
        dataZoom: [
            { id: ADMITTANCE_ZOOM_IDS.x, start: AFTER_GROW_START, end: AFTER_GROW_END },
            { id: ADMITTANCE_ZOOM_IDS.y, start: AFTER_GROW_START, end: AFTER_GROW_END },
        ],
    };
}

function isOutwardWheel(event: Pointer) {
    // `deltaY` has consistent physical direction across platforms; fall back
    // to zrender's normalized delta for legacy mousewheel events.
    const deltaY = Number(event?.event?.deltaY);
    return Number.isFinite(deltaY) && deltaY !== 0 ? deltaY > 0 : event?.wheelDelta! < 0;
}

// Read from the zoom models: getOption() deep-copies every series' data, and
// this runs on every pan frame.
function currentZooms(chart: NavigationChart) {
    return chart.getModel().findComponents({ mainType: 'dataZoom' })
        .map(model => ({ id: model.id, start: model.option.start, end: model.option.end }));
}

function gridRect(chart: NavigationChart) {
    return chart.getModel?.().getComponent?.('grid', 0)?.coordinateSystem?.getRect?.() || null;
}

function dispatchZoom(chart: NavigationChart, batch: ZoomPatch[] | null) {
    if (!batch?.length) return;
    chart.dispatchAction({
        type: 'dataZoom',
        animation: { duration: 0 },
        batch,
    });
}

function sameZoomSpan(zooms: Zoom[]) {
    const axes = axisZooms(zooms);
    return !!axes && Math.abs(zoomSpan(axes.x) - zoomSpan(axes.y)) < 1e-7;
}

function insideGrid(chart: NavigationChart, event: Pointer) {
    return !chart.containPixel || chart.containPixel('grid', [event.offsetX, event.offsetY]);
}

/** Re(Y) and Im(Y) keep one span: a zoom that leaves them unequal is squared. */
function bindAspectLock(chart: NavigationChart) {
    let correctingAspect = false;
    chart.on('datazoom', () => {
        if (correctingAspect) { correctingAspect = false; return; }
        const zooms = currentZooms(chart);
        if (sameZoomSpan(zooms)) return;
        const locked = lockAdmittanceZoom(zooms);
        if (!locked) return;
        correctingAspect = true;
        dispatchZoom(chart, locked);
    });
}

function wheelZoom(chart: NavigationChart, event: Pointer) {
    if (!insideGrid(chart, event)) return;
    const outward = isOutwardWheel(event);
    const zooms = currentZooms(chart);
    // ECharts dataZoom is bounded to 0–100. Reaching that boundary grows
    // the underlying domain, then recentres the old domain inside it. The
    // next outward gesture can therefore continue instead of hitting a
    // fixed Re(Y)/Im(Y) limit.
    const atBoundary = zooms.length && zooms.every(zoom => (
        Number(zoom?.start) <= 1e-7 && Number(zoom?.end) >= 100 - 1e-7
    ));
    if (outward && atBoundary) {
        const expanded = expandAdmittanceNavigation(chart.getOption());
        if (expanded) chart.setOption(expanded, { notMerge: false, lazyUpdate: false });
        return;
    }
    const rect = gridRect(chart);
    if (!rect?.width || !rect?.height) return;
    const xFraction = Math.min(1, Math.max(0, (event.offsetX - rect.x) / rect.width));
    const yFraction = Math.min(1, Math.max(0, 1 - (event.offsetY - rect.y) / rect.height));
    dispatchZoom(chart, zoomAdmittanceAt(
        zooms, xFraction, yFraction,
        outward ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR,
    ));
    event.event?.preventDefault?.();
}

// The pan a press starts, or null for another button, an armed rectangle tool
// or a press outside the plot.
function panStart(chart: NavigationChart, event: Pointer, rectangleActive: boolean) {
    const button = Number(event?.event?.button);
    if (rectangleActive || (Number.isFinite(button) && button !== 0)) return null;
    if (!insideGrid(chart, event)) return null;
    const rect = gridRect(chart);
    if (!rect?.width || !rect?.height) return null;
    return {
        startX: event.offsetX, startY: event.offsetY,
        x: event.offsetX, y: event.offsetY,
        rect, zooms: currentZooms(chart),
    };
}

function bindDragPan(chart: NavigationChart) {
    let rectangleActive = false;
    let pan: Pan | null = null;
    let panFrame = 0;
    chart.on('globalcursortaken', event => {
        if (event?.key === 'dataZoomSelect') rectangleActive = !!event.dataZoomSelectActive;
    });

    const zr = chart.getZr();
    const applyPan = () => {
        panFrame = 0;
        if (!pan) return;
        dispatchZoom(chart, panAdmittanceZoom(
            pan.zooms,
            (pan.x - pan.startX) / pan.rect.width,
            (pan.y - pan.startY) / pan.rect.height,
        ));
    };
    zr.on('mousedown', event => {
        const started = panStart(chart, event, rectangleActive);
        if (!started) return;
        pan = started;
        zr.setCursorStyle?.('grabbing');
    });
    zr.on('mousemove', event => {
        if (!pan) return;
        pan.x = event.offsetX; pan.y = event.offsetY;
        if (!panFrame) panFrame = requestAnimationFrame(applyPan);
    });
    const finishPan = (event: Pointer) => {
        if (!pan) return;
        if (Number.isFinite(event?.offsetX)) { pan.x = event.offsetX; pan.y = event.offsetY; }
        if (panFrame) cancelAnimationFrame(panFrame);
        applyPan();
        pan = null;
        zr.setCursorStyle?.('default');
    };
    zr.on('mouseup', finishPan);
    zr.on('globalout', finishPan);
}

function bindProgressiveZoom(chart: NavigationChart | null) {
    if (!chart || progressivelyZoomable.has(chart)) return;
    progressivelyZoomable.add(chart);
    bindAspectLock(chart);
    chart.getZr().on('mousewheel', event => wheelZoom(chart, event));
    bindDragPan(chart);
    bindRecut(chart as unknown as Parameters<typeof bindRecut>[0]);
}

export function AdmittanceChart({ series, matColorMap, matName, c }: { series: PlotLocus[] | null; matColorMap: Record<string, string | undefined>; matName: Record<string, string>; c: Palette }) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const colors = {
        bg: c.bg || '#1e1e1e', panel: c.panel || '#252526',
        border: c.border || '#3a3a3a', text: c.text || '#cccccc',
    };
    const marks = useAnalysisColors('admittanceDiagram') as Parameters<typeof rememberDrawing>[1]['marks'];
    useEffect(() => {
        const chart = drawChart(divRef.current, chartRef,
            buildAdmittanceOption(series, matColorMap, matName, colors,
                { marks, grid: squareGrid(divRef.current, plotMargin()) }));
        rememberDrawing(chart as unknown as Parameters<typeof rememberDrawing>[0], { series: series!, matColorMap: matColorMap as Record<string, string>, matName, marks: marks as Parameters<typeof rememberDrawing>[1]['marks'] });
        bindProgressiveZoom(chart as unknown as NavigationChart | null);
    });
    useChartTeardown(divRef, chartRef, () => {
        drawChart(divRef.current, chartRef,
            buildAdmittanceOption(series, matColorMap, matName, colors,
                { marks, grid: squareGrid(divRef.current, plotMargin()) }));
    });
    return h('div', { ref: divRef, style: { width: '100%', height: '100%', minHeight: 200 } });
}
