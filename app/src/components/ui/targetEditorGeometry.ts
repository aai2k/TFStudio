/**
 * The geometry the target editor overlay (TargetEditorOverlay.js) works in, and
 * what a drag on it amounts to. Pure: the only renderer contract is a chart
 * instance that converts between data and pixel space.
 *
 * An item is one of two shapes:
 *   a line   { opId, x0, y0, x1, y1, color, dash }, a target held by its two
 *            ends and dragged by either end or by its body
 *   a point  { opId, shape: 'point', x0, y0, color }, one reading, which keeps
 *            its wavelength and is dragged up and down; with `free: true` a
 *            target in two coordinates, dragged anywhere on the plot
 * An item may carry `yAxisIndex` when it belongs to a second value axis.
 */

export type Point = [number, number];
export type Item = { x0: number; y0: number; x1?: number; y1?: number; opId?: string | number | null; shape?: string; free?: boolean; color?: string; dash?: string; yAxisIndex?: number; kind?: string; type?: string };
export type Projected = Item & { start: Point; end?: Point };
type Axes = { xAxisIndex: number; yAxisIndex: number };
export type Chart = { getModel?: () => { getComponent?: (name: string, index: number) => { coordinateSystem?: { getRect?: () => { x: number; y: number; width: number; height: number } } } | undefined } | undefined; containPixel?: (finder: object, point: number[]) => boolean; convertFromPixel: (finder: object, point: number[]) => unknown; convertToPixel: (finder: object, point: (number | undefined)[]) => unknown };
export type Drag = { mode: 'create'; shape: string; startData: Point; startPixel: Point } | { mode: 'edit'; source: Item; part: string; startPixel: Point; axes: Axes; removes: boolean };
const AXES = { xAxisIndex: 0, yAxisIndex: 0 };
const PLOT = { gridIndex: 0 };

export function finitePoint(point: unknown): point is Point {
    return Array.isArray(point) && point.length >= 2 && point.every(Number.isFinite);
}

/** The axes an item's data coordinates are read on. */
export function itemAxes(item: Item | null | undefined) {
    return item?.yAxisIndex ? { xAxisIndex: 0, yAxisIndex: item.yAxisIndex } : AXES;
}

export function isPointItem(item: Item | null | undefined) {
    return item?.shape === 'point';
}

// The plot area's rectangle in pixels, or null where the chart does not give it.
function plotRect(chart: Chart | null | undefined) {
    return chart?.getModel?.()?.getComponent?.('grid', 0)?.coordinateSystem?.getRect?.() || null;
}

/**
 * A pixel moved onto the nearest edge of the plot area when it lies outside.
 * A handle at an axis limit, a T of 100 % on the top edge, is half outside the
 * plot, and a press on that half or a drag past the edge reads the value at the
 * edge instead of nothing. Unchanged where the chart gives no rectangle.
 */
export function clampToPlot(chart: Chart | null | undefined, pixel: Point): Point {
    const rect = plotRect(chart);
    if (!rect) return pixel;
    return [
        Math.min(Math.max(pixel[0], rect.x), rect.x + rect.width),
        Math.min(Math.max(pixel[1], rect.y), rect.y + rect.height),
    ];
}

export function dataPoint(chart: Chart | null | undefined, pixel: Point, axes: Axes = AXES) {
    // Axis models convert coordinates, but in ECharts 6 they do not own a
    // coordinate system and therefore can never contain a pixel. The grid owns
    // the Cartesian coordinate system, so containment and conversion need
    // different finders.
    if (chart?.containPixel && !chart.containPixel(PLOT, pixel)) return null;
    const point = chart?.convertFromPixel(axes, pixel);
    return finitePoint(point) ? point : null;
}

/** `point` carried by a fixed pixel offset, converted through the chart's axes. */
function shiftedPoint(chart: Chart, point: (number | undefined)[], shift: Point) {
    const pixel = chart?.convertToPixel(AXES, point);
    if (!finitePoint(pixel)) return null;
    const moved = chart.convertFromPixel(AXES, [pixel[0] + shift[0], pixel[1] + shift[1]]);
    return finitePoint(moved) ? moved : null;
}

// A handle drag places that end at the pointer. A drag on the line body moves
// the whole line by the pointer's pixel travel, each end converted through the
// axes on its own: on a logarithmic axis a constant pixel step is a constant
// ratio, and adding one data-space difference to both ends would bend the line
// and push its lower end below zero. A point keeps its wavelength; a free
// point goes where the pointer is.
export function moveGeometry(chart: Chart, source: Item, part: string, current: Point, shift: Point) {
    if (part === 'point') return { ...source, ...(source.free ? { x0: current[0] } : {}), y0: current[1] };
    if (part === 'start') return { ...source, x0: current[0], y0: current[1] };
    if (part === 'end') return { ...source, x1: current[0], y1: current[1] };
    const start = shiftedPoint(chart, [source.x0, source.y0], shift);
    const end = shiftedPoint(chart, [source.x1, source.y1], shift);
    return start && end
        ? { ...source, x0: start[0], y0: start[1], x1: end[0], y1: end[1] }
        : source;
}

export function hasPointerTravelled(start: unknown, end: unknown, minimum = 3) {
    return finitePoint(start) && finitePoint(end)
        && Math.hypot(end[0] - start[0], end[1] - start[1]) >= minimum;
}

// A point has no far end, and two missing ends are the same end.
export function targetGeometryChanged(source: Item | null | undefined, result: Item | null | undefined) {
    return (['x0', 'y0', 'x1', 'y1'] as const).some(key => !Object.is(Number(source?.[key]), Number(result?.[key])));
}

/**
 * What a drawing shows while the pointer is held, in data, from where it was
 * pressed (`start`) to where it is now (`current`): a line between the two, or
 * on a plot whose targets are points (`shape` 'point') a point where the
 * pointer is.
 */
export function drawnItem(shape: string, start: Point, current: Point, color: string): Item {
    return shape === 'point'
        ? { shape: 'point', x0: current[0], y0: current[1], color }
        : { x0: start[0], y0: start[1], x1: current[0], y1: current[1], color };
}

// A line drawn by a click has no length: the preview may have wandered a pixel
// or two before release, so its far end is folded back onto the start. A point
// has no far end.
const clickedItem = (item: Item) => (isPointItem(item) ? item : { ...item, x1: item.x0, y1: item.y0 });

/**
 * What a released pointer amounts to: `{ create }`, `{ edit }`, `{ remove }`
 * (the opId of the target to remove) or null.
 *
 * A pointer that never travelled is a click. A click on empty plot area is
 * ignored unless the host asked for `createOnClick`, in which case it creates
 * a target where it was pressed: a line of zero length, or a point. A click on
 * a target removes it when the drag was started by the delete tool
 * (`drag.removes`), and is nothing otherwise.
 */
export function dropOutcome(drag: Drag, result: Item | null, travelled: boolean, createOnClick = false) {
    if (!result) return null;
    if (drag.mode === 'create') {
        if (travelled) return { create: result };
        return createOnClick ? { create: clickedItem(result) } : null;
    }
    if (!travelled) return drag.removes ? { remove: drag.source.opId } : null;
    return targetGeometryChanged(drag.source, result) ? { edit: result } : null;
}

// The wavelengths the overlay spans, read off the x axis at its two edges, or
// null when the chart cannot place them.
function spannedX(chart: Chart, width: number): Point | null {
    const left = chart.convertFromPixel(AXES, [0, 0]);
    const right = chart.convertFromPixel(AXES, [width, 0]);
    if (!finitePoint(left) || !finitePoint(right)) return null;
    return [Math.min(left[0], right[0]), Math.max(left[0], right[0])];
}

/**
 * The point among drawn `items` (in pixels) nearest `pixel`, or null. Points
 * closer together than their press radius overlap, and a press goes to the one
 * under it, not to whichever was drawn last.
 */
export function nearestPoint(items: Projected[], pixel: Point) {
    let best: Projected | null = null;
    let bestDistance = Infinity;
    for (const item of items) {
        if (!isPointItem(item)) continue;
        const distance = Math.hypot(item.start[0] - pixel[0], item.start[1] - pixel[1]);
        if (distance < bestDistance) {
            best = item;
            bestDistance = distance;
        }
    }
    return best;
}

/**
 * Every item that is drawn, in pixels. Points are drawn only where the plot
 * shows them, and only while there are no more of them in view than the
 * overlay is pixels wide: past that the handles overlap beyond telling apart,
 * and a scan of thousands of points would put thousands of them in the page.
 * A zoom spreads them out.
 */
export function projectGeometry(chart: Chart, geometry: Item[], width: number) {
    const lines = geometry.filter(item => !isPointItem(item));
    const span = spannedX(chart, width);
    const points = geometry.filter(item => isPointItem(item) && (!span || (item.x0 >= span[0] && item.x0 <= span[1])));
    const shown = points.length <= width ? points : [];
    return [...lines, ...shown].map(item => projectItem(chart, item)).filter((item): item is Projected => Boolean(item));
}

/**
 * An item in pixels: `start` and, for a line, `end`. Null when it cannot be
 * placed, and for a point outside the plot, which a zoom has left off it.
 */
export function projectItem(chart: Chart, item: Item): Projected | null {
    const axes = itemAxes(item);
    const start = chart.convertToPixel(axes, [item.x0, item.y0]);
    if (!finitePoint(start)) return null;
    if (isPointItem(item)) {
        return !chart.containPixel || chart.containPixel(PLOT, start) ? { ...item, start } : null;
    }
    const end = chart.convertToPixel(axes, [item.x1, item.y1]);
    return finitePoint(end) ? { ...item, start, end } : null;
}
