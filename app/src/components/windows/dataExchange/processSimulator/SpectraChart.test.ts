import { act, cleanup, render } from '@testing-library/react';
import { createElement as h } from 'react';
import * as echarts from 'echarts';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import ru from '../../../../constants/locales/ru.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import * as figure from './figure.js';
import { SpectraChart } from './SpectraChart.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function spectra() {
    vi.useFakeTimers();
    let width = 720;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400);
    const init = vi.fn((host: HTMLElement) => echarts.init(host, null, { renderer: 'svg' }));
    vi.stubGlobal('echarts', { ...echarts, init });
    const sync = vi.spyOn(figure, 'syncContextImage').mockImplementation(() => {});
    let measure: () => void;
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) { measure = callback; }
        observe() {}
        disconnect() {}
    });
    const c = getPalette('Light');
    const t = { ...en, spectralAxis: ru.spectralAxis };
    const original = {
        focusStep: null, stepPoints: [[[400, 40], [800, 50]]], showAll: true,
        baselinePoints: [[400, 5], [800, 5]],
        lambdas: [400, 800], range: [400, 800], liveCurve: [.1, .2],
    };
    const next = { ...original, liveCurve: [.6, .7] };
    const show = (visible: boolean, data = original) => h(WindowVisibilityProvider, { visible },
        h(SpectraChart, { c, data, t }));
    const view = render(show(true));
    const chart = init.mock.results[0]!.value as echarts.EChartsType;
    const resize = (size: number) => { width = size; measure(); };
    return { chart, sync, resize, next, update: (visible: boolean, data = original) => view.rerender(show(visible, data)) };
}

it.each(['hidden', 'narrow'])('keeps the translated wavelength label and zoom after a live update in a %s pane', state => {
    const { chart, resize, next, update } = spectra();
    const left = () => chart.convertFromPixel({ xAxisIndex: 0 }, 100);
    const initial = left();
    chart.dispatchAction({ type: 'dataZoom', start: 20, end: 70 });
    const zoomed = left();
    expect(zoomed).not.toEqual(initial);
    if (state === 'hidden') {
        update(false);
        update(false, next);
        update(true, next);
    } else {
        resize(65);
        update(true, next);
    }
    resize(720);
    expect(chart.getOption().series).toMatchObject([{}, { data: [[400, 60], [800, 70]] }]);
    expect(chart.getOption().xAxis).toMatchObject([{ name: ru.spectralAxis.nm }]);
    expect(left()).toEqual(zoomed);
});

it('defers a pending resize bitmap until the plot is visible again', () => {
    const { sync, resize, update } = spectra();
    sync.mockClear();
    resize(800);
    update(false);
    act(() => vi.advanceTimersByTime(200));
    expect(sync).not.toHaveBeenCalled();
    update(true);
    resize(800);
    expect(sync).toHaveBeenCalledOnce();
});
