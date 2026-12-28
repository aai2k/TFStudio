import type { EChartsOption, EChartsType } from 'echarts';
import { CHART_CONTROLS_LAYER } from './chartOptions.js';
import { observeMapResize, scaleChart } from './mapResize.js';

const inactivePlots = new WeakSet<HTMLElement>();
const pendingDraws = new WeakMap<HTMLElement, () => void>();

function numericInset(value: unknown): number {
    return Number.isFinite(value) ? value as number : 0;
}

/** Whether the element leaves any chart area once the grid insets come out. */
export function hasRoomToDraw(element: HTMLElement | null | undefined, option: EChartsOption) {
    if (!element) return false;
    if (!Number.isFinite(element.clientWidth) || !Number.isFinite(element.clientHeight)) return true;
    const grid = Array.isArray(option?.grid) ? option.grid[0] || {} : option?.grid || {};
    const width = element.clientWidth - numericInset(grid.left) - numericInset(grid.right);
    const height = element.clientHeight - numericInset(grid.top) - numericInset(grid.bottom);
    return width > 10 && height > 10;
}

/** Whether the element is currently displayed by the docking layout. */
export function isDisplayed(element: HTMLElement | null | undefined) {
    if (!element) return false;
    if (!Number.isFinite(element.offsetWidth) && !Number.isFinite(element.offsetHeight)) return true;
    return !!(element.offsetWidth || element.offsetHeight);
}

/** A splitter can restore a plot's width without a React render. Keep only the newest draw. */
export function deferPlotDraw(element: HTMLElement, option: EChartsOption, draw: () => void) {
    if (inactivePlots.has(element) || !hasRoomToDraw(element, option)) {
        pendingDraws.set(element, draw);
        return true;
    }
    pendingDraws.delete(element);
    return false;
}

export function cancelPlotDraw(element: HTMLElement) {
    pendingDraws.delete(element);
}

/** Size-dependent plots rebuild their option for the new box. Others can replay the last draw. */
export function fitPlot(element: HTMLElement, chart: EChartsType | null, onResize?: (chart: EChartsType | null) => void) {
    if (inactivePlots.has(element) || !isDisplayed(element)) return;
    const pending = pendingDraws.get(element);
    if (!chart && !pending) return;
    if (chart && !chart.isDisposed?.()) {
        if (chart.getWidth() !== element.clientWidth || chart.getHeight() !== element.clientHeight) chart.resize();
        else if (!pending) return;
    }
    if (onResize) onResize(chart);
    else pending?.();
}

/** A hidden tab keeps its layout size. Reconnect on reveal so the first
 * ResizeObserver notification fits the retained chart before paint. */
export function observePlotResize(element: HTMLElement, visible: boolean, sync: () => void,
    chart: { current: EChartsType | null }, live: boolean) {
    if (!visible) {
        inactivePlots.add(element);
        return () => { inactivePlots.delete(element); };
    }
    inactivePlots.delete(element);
    return observeMapResize(element, sync, () => {
        // Editing handles and measurement bands use live pixel coordinates.
        // A newly drawable surface must also replay its latest result now.
        if (live || pendingDraws.has(element) || !chart.current) return false;
        return scaleChart(chart.current, element, CHART_CONTROLS_LAYER);
    });
}
