import { act, cleanup, render } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EChartsType } from 'echarts';
import { getPalette } from '../../../../../constants/colorPalettes.js';
import en from '../../../../../constants/locales/en.js';
import { makeDefaultDesign } from '../../../../../utils/io/newDesign.js';
import { drawChart } from '../../../../ui/plotSurface.js';
import { WindowVisibilityProvider } from '../../../windowVisibility.js';
import { rasteriseHeatmap } from '../heatmapImage.js';
import { SurfaceChart } from './SurfaceChart.js';

vi.mock('../heatmapImage.js', () => ({ rasteriseHeatmap: vi.fn() }));
vi.mock('../../../../ui/plotSurface.js', async original => ({
    ...await original<typeof import('../../../../ui/plotSurface.js')>(), drawChart: vi.fn(),
}));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('paints only the latest hidden grid and keeps the same plot on a second reveal', () => {
    vi.useFakeTimers();
    let width = 650;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(450);
    const observers = new Set<() => void>();
    vi.stubGlobal('ResizeObserver', class {
        notify: () => void;
        constructor(notify: () => void) { this.notify = notify; }
        observe() { observers.add(this.notify); }
        disconnect() { observers.delete(this.notify); }
    });
    const resize = vi.fn(), setOption = vi.fn();
    const viewport = document.createElement('div');
    const chart = {
        getWidth: () => 650, getHeight: () => 450, resize, setOption,
        getZr: () => ({ painter: { getViewportRoot: () => viewport } }),
        on: vi.fn(), off: vi.fn(), dispatchAction: vi.fn(), dispose: vi.fn(),
    } as unknown as EChartsType;
    vi.mocked(drawChart).mockImplementation((_, ref) => ref.current = chart);
    vi.mocked(rasteriseHeatmap).mockReturnValue(Object.assign(document.createElement('canvas'), {
        width: 2, height: 2, imageId: 1, stride: [1, 1] as [number, number],
    }));
    const c = getPalette('Light'), design = makeDefaultDesign();
    const spec = { z: 'R', xVar: 'wavelength', yVar: 'aoi', render: 'heatmap', colorscale: 'Viridis' };
    const grid = (value: number) => ({ ok: true, x: [500, 550], y: [0, 45], z: [[value, .2], [.3, .4]], zKey: 'R' });
    const pane = (visible: boolean, result: ReturnType<typeof grid> | null) =>
        h(WindowVisibilityProvider, { visible }, h(SurfaceChart, { result, spec, design, c, t: en }));
    const { rerender } = render(pane(true, null));
    const latest = grid(.7);
    rerender(pane(false, grid(.1)));
    rerender(pane(false, latest));
    expect(rasteriseHeatmap).not.toHaveBeenCalled();
    rerender(pane(true, latest));
    expect(rasteriseHeatmap).toHaveBeenCalledOnce();
    expect(vi.mocked(rasteriseHeatmap).mock.calls[0]![0]).toBe(latest);
    expect(drawChart).toHaveBeenCalledOnce();
    const [queued] = observers;
    rerender(pane(false, latest));
    width = 720;
    queued!();
    act(() => vi.runAllTimers());
    expect(resize).not.toHaveBeenCalled();
    rerender(pane(true, latest));
    expect(resize).toHaveBeenCalledOnce();
    expect(setOption).toHaveBeenCalledExactlyOnceWith({ visualMap: expect.any(Object) }, { lazyUpdate: true });
    expect(drawChart).toHaveBeenCalledOnce();
    expect(rasteriseHeatmap).toHaveBeenCalledOnce();
});
