import { render } from '@testing-library/react';
import type { EChartsType } from 'echarts';
import { createElement as h, useLayoutEffect, useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { WindowVisibilityProvider } from '../windows/windowVisibility.js';
import { cartesianOption, lineSeries } from './chartOptions.js';
import { drawChart, useChartTeardown } from './plotSurface.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function resizeFixture(initialWidth: number, initiallyVisible = true) {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    let width = initialWidth;
    const observers = new Set<() => void>();
    vi.stubGlobal('ResizeObserver', class {
        notify: () => void;
        constructor(notify: () => void) { this.notify = notify; }
        observe() { observers.add(this.notify); }
        disconnect() { observers.delete(this.notify); }
    });
    const chart = { current: null as EChartsType | null };
    const drawn = vi.fn();
    function Plot({ value }: { value: number }) {
        const element = useRef<HTMLDivElement>(null);
        useLayoutEffect(() => {
            Object.defineProperties(element.current!, {
                clientWidth: { get: () => width }, clientHeight: { value: 300 },
                offsetWidth: { get: () => width }, offsetHeight: { value: 300 },
            });
        }, []);
        useChartTeardown(element, chart);
        useLayoutEffect(() => {
            drawChart(element.current, chart, cartesianOption({
                grid: { left: 60, right: 24 },
                dataZoom: [{ type: 'inside', xAxisIndex: 0 }],
                xAxis: { type: 'value' }, yAxis: { type: 'value' },
                series: [lineSeries({ data: [[0, 0], [1, value]] })],
            }), { renderer: 'svg', mergeSeriesOnly: true, onDraw: current => drawn(current, value) });
        }, [value]);
        return h('div', { ref: element });
    }
    const pane = (value: number, visible = true) => h(WindowVisibilityProvider, { visible }, h(Plot, { value }));
    const view = render(pane(1, initiallyVisible));
    const resize = (next: number) => { width = next; observers.forEach(callback => callback()); };
    return { chart, drawn, resize, observers, update: (value: number, visible?: boolean) => view.rerender(pane(value, visible)), unmount: view.unmount };
}

it('waits for the first reveal when a background calculation mounts its chart', () => {
    const { chart, drawn, resize, update, unmount } = resizeFixture(420, false);
    expect(chart.current).toBeNull();
    update(2, false);
    update(2);
    resize(420);
    expect(drawn).toHaveBeenCalledExactlyOnceWith(chart.current, 2);
    unmount();
});

it('draws the latest result when a narrow pane first has room and when it expands again', () => {
    const { chart, drawn, resize, update, unmount } = resizeFixture(80);
    expect(chart.current).toBeNull();
    update(2);
    resize(420);
    const instance = chart.current!;
    expect(instance?.getOption().series).toMatchObject([{ data: [[0, 0], [1, 2]] }]);
    instance.dispatchAction({ type: 'dataZoom', start: 20, end: 70 });
    const draw = vi.spyOn(instance, 'setOption');
    resize(80);
    update(3);
    update(4);
    expect(draw).not.toHaveBeenCalled();
    resize(450);
    resize(460);
    expect(draw).toHaveBeenCalledOnce();
    expect(drawn.mock.calls).toEqual([[instance, 2], [instance, 4]]);
    expect(instance.getOption().series).toMatchObject([{ data: [[0, 0], [1, 4]] }]);
    expect(instance.getOption().dataZoom).toMatchObject([expect.objectContaining({ start: 20, end: 70 })]);
    unmount();
});

it('keeps zoom and catches up once after a hidden tab changes size and data', () => {
    const { chart, resize, observers, update, unmount } = resizeFixture(420);
    const instance = chart.current!;
    instance.dispatchAction({ type: 'dataZoom', start: 20, end: 70 });
    const resized = vi.spyOn(instance, 'resize');
    const draw = vi.spyOn(instance, 'setOption');
    const [queued] = observers;
    update(2, false);
    resize(450);
    resize(470);
    update(3, false);
    queued!();
    expect(resized).not.toHaveBeenCalled();
    expect(draw).not.toHaveBeenCalled();
    update(3);
    resize(470);
    expect(chart.current).toBe(instance);
    expect(resized).toHaveBeenCalledOnce();
    expect(draw).toHaveBeenCalledOnce();
    expect(instance.getWidth()).toBe(470);
    expect(instance.getOption().series).toMatchObject([{ data: [[0, 0], [1, 3]] }]);
    expect(instance.getOption().dataZoom).toMatchObject([expect.objectContaining({ start: 20, end: 70 })]);
    unmount();
    expect(observers.size).toBe(0);
    expect(instance.isDisposed()).toBe(true);
});

it('updates the curves and their tooltip without resending unchanged axes', () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const host = document.createElement('div');
    Object.defineProperties(host, { clientWidth: { value: 400 }, clientHeight: { value: 300 } });
    const ref = { current: null as EChartsType | null };
    const draw = (y: number, max = 10) => drawChart(host, ref, cartesianOption({
        xAxis: { type: 'value', max }, yAxis: { type: 'value' },
        tooltip: { formatter: () => String(y) },
        series: [lineSeries({ data: [[0, 0], [1, y]] })],
    }), { renderer: 'svg', width: 400, height: 300, mergeSeriesOnly: true })!;
    try {
        const chart = draw(1);
        const update = vi.spyOn(chart, 'setOption');
        expect(draw(2)).toBe(chart);
        expect(Object.keys(update.mock.calls[0]![0]).sort()).toEqual(['series', 'tooltip']);
        expect(chart.getOption().series).toMatchObject([{ data: [[0, 0], [1, 2]] }]);
        const tooltip = chart.getOption().tooltip as { formatter: () => string }[];
        expect(tooltip[0]!.formatter()).toBe('2');
        draw(3, 20);
        expect(chart.getOption().xAxis).toMatchObject([{ max: 20 }]);
    } finally {
        ref.current?.dispose();
        context.mockRestore();
    }
});

it.each(['linux', 'win32'])('paints plain crosshairs in the pointer event on Linux (%s)', platform => {
    vi.stubGlobal('electronAPI', { platform });
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const host = document.createElement('div');
    Object.defineProperties(host, { clientWidth: { value: 400 }, clientHeight: { value: 300 } });
    const ref = { current: null as EChartsType | null };
    const draw = (symbol: 'none' | 'circle') => drawChart(host, ref, cartesianOption({
        xAxis: { type: 'value' }, yAxis: { type: 'value' },
        series: [lineSeries({ symbol, data: [[0, 0], [1, 1]] })],
    }), { renderer: 'svg', width: 400, height: 300 })!;
    try {
        const chart = draw('none');
        const flush = vi.spyOn(chart.getZr(), 'flush');
        const move = () => chart.dispatchAction({ type: 'updateAxisPointer', x: 150, y: 120 });
        move();
        expect(flush).toHaveBeenCalledTimes(platform === 'linux' ? 1 : 0);

        draw('circle');
        flush.mockClear();
        move();
        expect(flush).not.toHaveBeenCalled();
    } finally {
        ref.current?.dispose();
        context.mockRestore();
        vi.unstubAllGlobals();
    }
});

it('dismisses the tooltip when a retained chart is hidden', () => {
    const dispatchAction = vi.fn(), dispose = vi.fn();
    const chart = { dispatchAction, dispose } as unknown as EChartsType;
    function Plot() {
        const element = useRef<HTMLDivElement>(null);
        const chartRef = useRef(chart);
        useChartTeardown(element, chartRef);
        return h('div', { ref: element });
    }
    const pane = (visible: boolean) => h(WindowVisibilityProvider, { visible }, h(Plot));
    const { rerender, unmount } = render(pane(true));
    expect(dispatchAction).not.toHaveBeenCalled();

    rerender(pane(false));
    expect(dispatchAction).toHaveBeenCalledWith({ type: 'hideTip' });
    expect(dispose).not.toHaveBeenCalled();

    unmount();
    expect(dispose).toHaveBeenCalledTimes(1);
});

it('previews a continuous resize and fits once before the next interaction', () => {
    const { chart, resize, unmount } = resizeFixture(420);
    const instance = chart.current!;
    const resized = vi.spyOn(instance, 'resize');
    const host = instance.getDom();
    resize(420);
    for (let w = 425; w <= 540; w += 5) resize(w);
    expect(resized).not.toHaveBeenCalled();
    host.dispatchEvent(new Event('pointerdown'));
    expect(resized).toHaveBeenCalledOnce();
    expect(instance.getWidth()).toBe(540);
    resize(450);
    host.ownerDocument.dispatchEvent(new Event('pointerup'));
    expect(instance.getWidth()).toBe(450);
    expect(resized).toHaveBeenCalledTimes(2);
    unmount();
});
