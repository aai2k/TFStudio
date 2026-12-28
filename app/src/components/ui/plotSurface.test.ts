import { render } from '@testing-library/react';
import type { EChartsType } from 'echarts';
import { createElement as h, useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { WindowVisibilityProvider } from '../windows/windowVisibility.js';
import { cartesianOption, lineSeries } from './chartOptions.js';
import { drawChart, useChartTeardown } from './plotSurface.js';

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
