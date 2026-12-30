import { cleanup, render } from '@testing-library/react';
import type { EChartsType } from 'echarts';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { observeMapResize } from '../../ui/mapResize.js';
import { drawChart } from '../../ui/plotSurface.js';
import { SpectrumPlot } from '../optimization/variator/SpectrumPlot.js';
import { plotMargin } from './chrome/plot.js';
import { SweepHeatmap } from './systematicDeviations/SweepHeatmap.js';

vi.mock('../../ui/plotSurface.js', () => ({
    drawChart: vi.fn(), useChartCleanup: () => true, useChartTeardown: vi.fn(),
}));
vi.mock('../../ui/mapResize.js', () => ({
    observeMapResize: vi.fn((_host, paint) => { paint(); }),
}));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.mocked(drawChart).mockReset();
});

it('keeps the Variator 100% line below Save and zoom', () => {
    vi.stubGlobal('echarts', {});
    render(<SpectrumPlot data={{ lambda: [500, 550], T: [1, 1] }} c={getPalette()} t={en}
        showTargets={false} xLabel={en.spectralAxis.lambdaShort} />);
    const option = vi.mocked(drawChart).mock.lastCall![2];
    expect(option.toolbox).toMatchObject({ show: true });
    expect(option.grid).toMatchObject({ top: plotMargin().top });
});

it.each(['T', 'all'] as const)('fits the %s deviation maps below the toolbox in a short pane', channel => {
    const height = 278;
    const paneHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(650);
    const setOption = vi.fn(), resize = vi.fn();
    vi.mocked(drawChart).mockReturnValue({
        getHeight: () => height, getWidth: () => 650, setOption, resize,
    } as unknown as EChartsType);
    const sweepData = {
        lambda: [550], paramValues: [-1, 1], T2D: [[1], [0]], R2D: [[0], [1]], A2D: [[0], [0]],
    };
    render(<SweepHeatmap sweepData={sweepData} channel={channel} c={getPalette()}
        paramName="Thickness" lambdaAxis={en.spectralAxis.lambdaShort} units={en.units} />);
    const option = vi.mocked(drawChart).mock.lastCall![2];
    expect(option.toolbox).toMatchObject({ show: true });
    const grids = [option.grid!].flat();
    const bars = [option.visualMap!].flat();
    expect(grids).toHaveLength(channel === 'all' ? 3 : 1);
    let nextTop = plotMargin().top;
    for (const [index, grid] of grids.entries()) {
        expect(grid.top).toBeGreaterThanOrEqual(nextTop);
        expect(grid.height).toBeGreaterThan(0);
        expect(bars[index]?.top).toBe(grid.top);
        expect(bars[index]?.itemHeight).toBeLessThan(Number(grid.height));
        nextTop = Number(grid.top) + Number(grid.height);
    }
    expect(nextTop).toBeCloseTo(height - plotMargin().bottom);

    paneHeight.mockReturnValue(614);
    const paint = vi.mocked(observeMapResize).mock.lastCall![1];
    paint();
    expect(drawChart).toHaveBeenCalledOnce();
    expect(setOption).toHaveBeenCalledExactlyOnceWith({
        grid: expect.any(Array), visualMap: expect.any(Array),
    }, { lazyUpdate: true });
    expect(setOption.mock.calls[0]![0].grid[0].height).toBeGreaterThan(Number(grids[0]!.height));
    expect(resize).toHaveBeenCalledOnce();
});
