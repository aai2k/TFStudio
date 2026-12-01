import { render } from '@testing-library/react';
import type { EChartsType } from 'echarts';
import { createElement as h, useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { WindowVisibilityProvider } from '../windows/windowVisibility.js';
import { useChartTeardown } from './plotSurface.js';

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
