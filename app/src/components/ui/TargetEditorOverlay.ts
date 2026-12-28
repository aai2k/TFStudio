/**
 * Reusable SVG target editor.
 *
 * The editor knows nothing about ECharts options or optical operands. Its only
 * renderer contract is an instance that converts between data and pixel space,
 * so every plot that edits targets on its curve shares it: spectral targets on
 * Optical Evaluation, GD/GDD targets, colour targets on Color Evaluation's
 * diagram, and the points of a curve in the curve editor. What it draws and
 * what a drag does are in targetEditorGeometry.js.
 *
 *   tool  'draw'    handles drag, and a drag on empty plot area draws a target
 *         'move'    handles drag and nothing is drawn; the plot under the
 *                   overlay keeps its own pointer, for zoom and readout
 *         'delete'  handles drag, and a click on a target removes it; the
 *                   plot keeps its pointer, as under 'move'
 *
 *   drawShape  'line'   a drawing is a line from the press to the release
 *              'point'  a drawing is a point where the pointer is released
 */

import { useWindowVisible } from '../windows/windowVisibility.js';
import { observeResize } from './observeResize.js';
import { RetainedViewContext } from './RetainedView.js';
import {
    clampToPlot, dataPoint, drawnItem, dropOutcome, finitePoint, hasPointerTravelled, isPointItem, itemAxes,
    moveGeometry, nearestPoint, projectGeometry, projectItem,
} from './targetEditorGeometry.js';
import type { PointerEvent, KeyboardEvent, RefObject } from 'react';
import type { EChartsType } from 'echarts';
import type { Chart, Drag, Item, Point, Projected } from './targetEditorGeometry.js';
declare const React: typeof import('react');
type ChartRef = RefObject<EChartsType | null>;
type SvgRef = RefObject<SVGSVGElement | null>;
type Pointer = PointerEvent<SVGElement>;
type ActiveDrag = Drag & { pointerId: number; captureTarget: SVGElement };
type Props = { chartRef: ChartRef; geometry?: Item[]; enabled?: boolean; tool?: string; drawShape?: string; drawColor?: string; handleFill?: string; createOnClick?: boolean; onCreate?: (item: Item) => void; onEdit?: (source: { opId: Item['opId']; kind: Item['kind']; type: Item['type'] }, item: Item) => void; onDelete?: (id: NonNullable<Item['opId']>) => void };
type Context = Props & { chartRef: ChartRef; svgRef: SvgRef; dragRef: RefObject<ActiveDrag | null>; previewRef: RefObject<Item | null>; showPreview: (value: Item | null) => void };
const asChart = (chart: EChartsType | null) => chart as unknown as Chart;

const { createElement: h, useEffect, useRef, useState } = React;
const EMPTY_GEOMETRY: Item[] = [];

function eventPixel(event: Pointer, svg: SVGSVGElement | null): Point {
    const rect = svg!.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
}

// A narrow plot creates its chart on resize. Check after both the plot
// and overlay have received their resize notifications.
function observeTargetPlot(chartRef: ChartRef, svgRef: SvgRef, project: (chart: EChartsType, element: SVGSVGElement) => void) {
    let chart: EChartsType | null = null;
    let frame: number | null = null;
    let cancelled = false;
    function scheduleRefresh() {
        if (!cancelled && frame === null) frame = requestAnimationFrame(refresh);
    }
    function detach() {
        if (chart && !chart.isDisposed?.()) {
            chart.off('datazoom', scheduleRefresh);
            chart.off('finished', scheduleRefresh);
        }
    }
    function refresh() {
        frame = null;
        const next = chartRef.current;
        const element = svgRef.current;
        if (!next || next.isDisposed?.() || !element) return;
        if (next !== chart) {
            detach();
            chart = next;
            chart.on('datazoom', scheduleRefresh);
            chart.on('finished', scheduleRefresh);
        }
        project(next, element);
    }
    const observer = observeResize(svgRef.current, scheduleRefresh);
    scheduleRefresh();
    return () => {
        cancelled = true;
        if (frame !== null) cancelAnimationFrame(frame);
        observer?.disconnect();
        detach();
    };
}

/** Project the items after each redraw, zoom or resize. */
function useProjectedItems(chartRef: ChartRef, svgRef: SvgRef, geometry: Item[]) {
    const [view, setView] = useState<{ width: number; height: number; items: Projected[] }>({ width: 1, height: 1, items: [] });
    useEffect(() => {
        return observeTargetPlot(chartRef, svgRef, (chart, element) => {
            const rect = element.getBoundingClientRect();
            const items = projectGeometry(asChart(chart), geometry, rect.width);
            setView({ width: Math.max(1, rect.width), height: Math.max(1, rect.height), items });
        });
    }, [chartRef, svgRef, geometry]);
    return view;
}

function beginCapture(event: Pointer, drag: Drag, dragRef: RefObject<ActiveDrag | null>) {
    dragRef.current = { ...drag, pointerId: event.pointerId, captureTarget: event.currentTarget };
    event.currentTarget.setPointerCapture?.(event.pointerId);
}

// The preview an in-progress drag shows, from the pointer's current pixel. A
// pointer past the plot's edge holds the dragged end at the edge.
function dragPreview(chart: EChartsType | null, drag: ActiveDrag, pixel: Point, drawColor: string) {
    const current = dataPoint(asChart(chart), clampToPlot(asChart(chart), pixel), drag.mode === 'edit' ? drag.axes : undefined);
    if (!current) return null;
    if (drag.mode === 'create') return drawnItem(drag.shape, drag.startData, current, drawColor);
    const shift = [pixel[0] - drag.startPixel[0], pixel[1] - drag.startPixel[1]];
    return moveGeometry(asChart(chart), drag.source, drag.part, current, shift as Point);
}

// The pointer handlers below take the overlay's drag state as `ctx`: its
// props, the chart and svg refs, the drag in progress and its preview.

// A press on a target starts a drag in every tool. Under 'delete' a release
// where it was pressed removes the target instead, so a target can still be
// moved there; it is removed on release, not on the press.
function startHandleDrag(ctx: Context, event: Pointer, item: Item, part: string) {
    event.preventDefault();
    event.stopPropagation();
    const pixel = eventPixel(event, ctx.svgRef.current);
    const axes = itemAxes(item);
    if (!dataPoint(asChart(ctx.chartRef.current), clampToPlot(asChart(ctx.chartRef.current), pixel), axes)) return;
    const drag: Drag = { mode: 'edit', source: item, part, startPixel: pixel, axes, removes: ctx.tool === 'delete' };
    beginCapture(event, drag, ctx.dragRef);
    ctx.showPreview(item);
}

function startDrawing(ctx: Context, event: Pointer) {
    if (!ctx.enabled || ctx.tool !== 'draw' || event.target !== ctx.svgRef.current) return;
    event.preventDefault();
    const pixel = eventPixel(event, ctx.svgRef.current);
    const point = dataPoint(asChart(ctx.chartRef.current), pixel);
    if (!point) return;
    beginCapture(event, { mode: 'create', shape: ctx.drawShape!, startData: point, startPixel: pixel }, ctx.dragRef);
    ctx.showPreview(drawnItem(ctx.drawShape!, point, point, ctx.drawColor!));
}

function updateDrag(ctx: Context, event: Pointer) {
    const drag = ctx.dragRef.current;
    const pixel = drag && eventPixel(event, ctx.svgRef.current);
    const next = drag && dragPreview(ctx.chartRef.current, drag, pixel!, ctx.drawColor!);
    if (next) ctx.showPreview(next);
}

function endDrag(ctx: Context) {
    const drag = ctx.dragRef.current;
    ctx.dragRef.current = null;
    ctx.showPreview(null);
    drag?.captureTarget?.releasePointerCapture?.(drag.pointerId);
    return drag;
}

function finishDrag(ctx: Context, event: Pointer) {
    if (!ctx.dragRef.current) return;
    const result = ctx.previewRef.current;
    const drag = endDrag(ctx)!;
    const travelled = hasPointerTravelled(drag.startPixel, eventPixel(event, ctx.svgRef.current));
    const outcome = dropOutcome(drag, result, travelled, ctx.createOnClick);
    if (outcome?.create) ctx.onCreate?.(outcome.create);
    else if (outcome?.edit) {
        if (drag.mode === 'edit') ctx.onEdit?.({ opId: drag.source.opId, kind: drag.source.kind, type: drag.source.type }, outcome.edit);
    } else if (outcome?.remove) ctx.onDelete?.(outcome.remove);
}

/**
 * The pointer handlers of the overlay, and the preview of the drag in
 * progress. `props` are the overlay's; `chartRef` holds the chart and `svgRef`
 * the overlay's svg, which pointer positions are read against.
 */
export function useTargetDrag(props: Props, chartRef: ChartRef, svgRef: SvgRef) {
    const dragRef = useRef<ActiveDrag | null>(null);
    const previewRef = useRef<Item | null>(null);
    const [preview, setPreview] = useState<Item | null>(null);
    const showPreview = (value: Item | null) => { previewRef.current = value; setPreview(value); };
    const ctx = { ...props, chartRef, svgRef, dragRef, previewRef, showPreview };
    return {
        preview,
        startHandleDrag: (event: Pointer, item: Item, part: string) => startHandleDrag(ctx, event, item, part),
        startDrawing: (event: Pointer) => startDrawing(ctx, event),
        updateDrag: (event: Pointer) => updateDrag(ctx, event),
        finishDrag: (event: Pointer) => finishDrag(ctx, event),
        cancelDrag: () => endDrag(ctx),
    };
}

const dashArray = (dash?: string) => (dash === 'dotted' ? '2 4' : dash === 'dashed' ? '8 5' : undefined);

type DrawingContext = { enabled: boolean; tool: string; handleFill: string; focused: Item['opId']; setFocused: (id: Item['opId']) => void; onDelete?: Props['onDelete']; startHandleDrag: (event: Pointer, item: Item, part: string) => void; pressPoint: (event: Pointer, item: Projected) => void };
function lineElements(item: Projected, context: DrawingContext) {
    const { enabled, tool, handleFill, focused, setFocused, onDelete, startHandleDrag } = context;
    const key = item.opId;
    const active = focused === key;
    const common = { x1: item.start[0], y1: item.start[1], x2: item.end![0], y2: item.end![1] };
    const handles = ([['start', item.start], ['end', item.end!]] as [string, Point][]).map(([part, point]) => h('circle', {
        key: `${key}-${part}`, cx: point[0], cy: point[1], r: active ? 6 : 5,
        fill: handleFill, stroke: item.color, strokeWidth: 2,
        pointerEvents: enabled ? 'all' : 'none',
        style: { cursor: tool === 'delete' ? 'pointer' : 'crosshair' },
        onPointerDown: (event: Pointer) => startHandleDrag(event, item, part),
    }));
    return [
        h('line', {
            key: `${key}-visible`, ...common,
            stroke: item.color, strokeWidth: active ? 4 : 3, strokeDasharray: dashArray(item.dash),
            opacity: 0.95, pointerEvents: 'none',
        }),
        h('line', {
            key: `${key}-hit`, ...common,
            stroke: 'transparent', strokeWidth: 16, pointerEvents: enabled ? 'stroke' : 'none',
            tabIndex: 0, role: 'button', 'aria-label': `${item.type} target`,
            style: { cursor: tool === 'delete' ? 'pointer' : 'move', outline: 'none' },
            onFocus: () => setFocused(key), onBlur: () => setFocused(null),
            onKeyDown: (event: KeyboardEvent<SVGLineElement>) => {
                if (['Delete', 'Backspace', 'Enter'].includes(event.key) && tool === 'delete') onDelete?.(item.opId!);
            },
            onPointerDown: (event: Pointer) => startHandleDrag(event, item, 'move'),
        }),
        ...handles,
    ];
}

// The radius a point answers a press within, in pixels: the drawn circle is
// 4 px, too small to catch reliably by hand.
const POINT_HIT_RADIUS = 9;

// A point dragged up and down says so; a free point goes anywhere.
function pointCursor(tool: string, item: Item) {
    if (tool === 'delete') return 'pointer';
    return item.free ? 'move' : 'ns-resize';
}

function pointElements(item: Projected, context: DrawingContext) {
    const { enabled, tool, handleFill, pressPoint } = context;
    const center = { cx: item.start[0], cy: item.start[1] };
    return [
        h('circle', {
            key: `${item.opId}-point`, ...center, r: 4,
            fill: handleFill, stroke: item.color, strokeWidth: 1.5, pointerEvents: 'none',
        }),
        h('circle', {
            key: `${item.opId}-hit`, ...center, r: POINT_HIT_RADIUS, fill: 'transparent',
            pointerEvents: enabled ? 'all' : 'none',
            style: { cursor: pointCursor(tool, item) },
            onPointerDown: (event: Pointer) => pressPoint(event, item),
        }),
    ];
}

// The drag in progress, drawn over everything else.
function previewElement(chart: EChartsType | null, preview: Item | null, drawColor: string) {
    if (!preview || !chart) return null;
    const projected = projectItem(asChart(chart), preview);
    if (!projected) return null;
    const color = preview.color || drawColor;
    if (isPointItem(projected)) {
        return h('circle', {
            cx: projected.start[0], cy: projected.start[1], r: 5,
            fill: color, stroke: color, pointerEvents: 'none',
        });
    }
    return finitePoint(projected.end) && h('line', {
        x1: projected.start[0], y1: projected.start[1], x2: projected.end[0], y2: projected.end[1],
        stroke: color, strokeWidth: 3, strokeDasharray: '6 4', pointerEvents: 'none',
    });
}

function ActiveTargetEditorOverlay(props: Props) {
    const {
        chartRef, geometry = EMPTY_GEOMETRY, enabled = false, tool = 'draw', drawColor = '#ef5350', handleFill = '#1e1e1e',
    } = props;
    const svgRef = useRef<SVGSVGElement>(null);
    const [focused, setFocused] = useState<Item['opId']>(null);
    const view = useProjectedItems(chartRef, svgRef, geometry);
    const drag = useTargetDrag({ ...props, enabled, tool, drawColor }, chartRef, svgRef);
    const pressPoint = (event: Pointer, item: Projected) => {
        const nearest = nearestPoint(view.items, eventPixel(event, svgRef.current));
        drag.startHandleDrag(event, nearest || item, 'point');
    };
    const context = {
        enabled, tool, handleFill, focused, setFocused, onDelete: props.onDelete,
        startHandleDrag: drag.startHandleDrag, pressPoint,
    };
    const drawing = enabled && tool === 'draw';
    const elementsOf = (item: Projected) => (isPointItem(item) ? pointElements(item, context) : lineElements(item, context));
    return h('svg', {
        ref: svgRef,
        viewBox: `0 0 ${view.width} ${view.height}`,
        preserveAspectRatio: 'none',
        onPointerDown: drag.startDrawing,
        onPointerMove: drag.updateDrag,
        onPointerUp: drag.finishDrag,
        onPointerCancel: drag.cancelDrag,
        style: {
            position: 'absolute', inset: 0, width: '100%', height: '100%',
            zIndex: 4, pointerEvents: drawing ? 'auto' : 'none',
            touchAction: drawing ? 'none' : 'auto',
            cursor: drawing ? 'crosshair' : 'default',
        },
    },
        ...view.items.flatMap(elementsOf),
        previewElement(chartRef.current, drag.preview, drawColor),
    );
}

/**
 * Keep the editor completely out of the chart while editing is off.
 *
 * Besides avoiding a transparent SVG over a read-only plot, this is important
 * for large spectra: the active editor listens for `datazoom` so its handles
 * follow the axes. A disabled editor used to listen too, update React state on
 * the first brush event, and make the large-data chart rebuild in the middle of
 * the brush. ECharts then interpreted the remainder against the new range and
 * applied a second, much smaller zoom.
 */
export function TargetEditorOverlay(props: Props) {
    // Drop any captured pointer along with the design that owned the drag.
    const retained = React.useContext(RetainedViewContext);
    const visible = useWindowVisible();
    return props.enabled && visible && !retained ? h(ActiveTargetEditorOverlay, props) : null;
}
