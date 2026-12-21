import { expect, it, vi } from 'vitest';
import type { CustomSeriesOption, CustomSeriesRenderItemAPI, CustomSeriesRenderItemParams } from 'echarts';
import en from '../../../../../constants/locales/en.js';
import { getPalette } from '../../../../../constants/colorPalettes.js';
import { makeDefaultDesign } from '../../../../../utils/io/newDesign.js';
import { axisSteps } from '../../wavelengthAngleMap/mapSpec.js';
import { heatmapEdges, heatmapSample } from './heatmapAxes.js';
import { buildSurfaceOption } from './surfaceOption.js';
import { surfaceView } from './surfaceView.js';
import { resizeSurface, trackCamera, trackHeatmapRange } from './surfaceResize.js';
import type { HeatmapImage } from '../heatmapImage.js';

const result = { ok: true, x: [400, 412, 424, 425], y: [5, 0], z: [[.1, .2, .3, .4], [.5, .6, .7, .8]], zKey: 'T' };
const spec = {
    z: 'T', polarization: 'avg', surfaceMode: 'front', fixedLambda_nm: 500, fixedAOI_deg: 0,
    xVar: 'wavelength', xFrom: 400, xTo: 425, xSteps: 4,
    yVar: 'aoi', yFrom: 5, yTo: 0, ySteps: 2,
};

it('counts irregular or oversized axes before allocating them', () => {
    expect(axisSteps(400, 425, 12)).toBe(4);
    expect(axisSteps(425, 400, 12)).toBe(4);
    expect(axisSteps(400, 800, 1e-8)).toBeGreaterThan(1_000_000);
});

it('blits cells in physical coordinates and reads them using the same boundaries', () => {
    const image = Object.assign(document.createElement('canvas'), {
        height: 2, width: 4, imageId: 1, stride: [1, 1],
    }) as HeatmapImage;
    const options = buildSurfaceOption(result, { ...spec, render: 'heatmap' }, makeDefaultDesign(), getPalette('Light'), { t: en, image });
    expect(options?.xAxis).toMatchObject({ type: 'value', min: 400, max: 425, inverse: false });
    expect(options?.yAxis).toMatchObject({ type: 'value', min: 0, max: 5, inverse: true });

    const [series] = options!.series as CustomSeriesOption[];
    const api = { coord: ([x, y]: number[]) => [(x! - 400) * 10, y! * 10] } as CustomSeriesRenderItemAPI;
    const group = series!.renderItem!({} as CustomSeriesRenderItemParams, api);
    expect(group).toMatchObject({ children: [
        { style: { x: 0, width: 60, sx: 0, sy: 0 } },
        { style: { x: 60, width: 120, sx: 1, sy: 0 } },
        { style: { x: 180, width: 65, sx: 2, sy: 0 } },
        { style: { x: 245, width: 5, sx: 3, sy: 0 } },
    ] });
    const x = heatmapEdges(result.x), y = heatmapEdges(result.y);
    expect(heatmapSample(x, 424)).toBe(2);
    expect(heatmapSample(x, 425)).toBe(3);
    expect(heatmapSample(y, 4)).toBe(0);
    expect(heatmapSample(y, 1)).toBe(1);
});

it('lets the 3D chart handle range changes without redrawing the camera, and still updates a raster', () => {
    const on = vi.fn(), off = vi.fn(), update = vi.fn();
    const chart = { on, off } as unknown as Parameters<typeof trackHeatmapRange>[0];
    trackHeatmapRange(chart, false, update);
    expect(on).not.toHaveBeenCalled();
    const stop = trackHeatmapRange(chart, true, update);
    const [event, select] = on.mock.calls[0]!;
    expect(event).toBe('datarangeselected');
    select({ selected: [12, 72] });
    expect(update).toHaveBeenCalledWith([12, 72]);
    stop!();
    expect(off).toHaveBeenCalledWith(event, select);
});

it.each(['Light', 'Charcoal'])('uses the %s panel colour and keeps both colour limits readable on hover', theme => {
    const palette = getPalette(theme);
    const options = buildSurfaceOption(result, { ...spec, render: 'surface' }, makeDefaultDesign(), palette, { t: en });
    expect(options).toMatchObject({
        backgroundColor: palette.panel,
        grid3D: { environment: palette.panel },
        visualMap: { hoverLink: true, indicatorIcon: 'circle', textStyle: { color: palette.text, backgroundColor: palette.panel } },
    });
});

it.each([
    ['wavelength', 1158, 611], ['wavelength', 460, 580],
    ['depth', 1158, 632], ['depth', 460, 580],
    ['wavelength', 160, 680], ['depth', 160, 680],
] as const)('centers the projected %s grid in a %i by %i pane', (xVar, width, height) => {
    const option = buildSurfaceOption(result, { ...spec, xVar, render: 'surface' }, makeDefaultDesign(),
        getPalette('Light'), { t: en, width, height }) as { grid3D: ReturnType<typeof surfaceView> };
    const grid = option.grid3D;
    expect(grid).toMatchObject({ width: 'auto', height: 'auto' });
    const { alpha, beta, center, distance, maxDistance } = grid.viewControl;
    expect(maxDistance).toBeGreaterThan(distance);
    const a = alpha * Math.PI / 180, b = beta * Math.PI / 180;
    const h = height - grid.top - grid.bottom, w = width - grid.left - grid.right;
    const focal = h / (2 * Math.tan(25 * Math.PI / 180));
    const rows = [];
    for (const x of [-grid.boxWidth / 2, grid.boxWidth / 2]) {
        for (const z of [-grid.boxDepth / 2, grid.boxDepth / 2]) {
            const forward = x * Math.sin(b) + z * Math.cos(b);
            for (const y of [-grid.boxHeight / 2, grid.boxHeight / 2]) {
                const dy = y - center[1]!;
                const towards = forward * Math.cos(a) + dy * Math.sin(a);
                expect(maxDistance - towards).toBeLessThan(2000);
                const scale = focal / (distance - towards);
                expect(Math.abs(scale * (x * Math.cos(b) - z * Math.sin(b)))).toBeLessThan(w / 2);
                rows.push(grid.top + h / 2 - scale * (dy * Math.cos(a) - forward * Math.sin(a)));
            }
        }
    }
    const top = Math.min(...rows), bottom = height - Math.max(...rows);
    expect(Math.abs(top - bottom)).toBeLessThanOrEqual(17);
    expect(Math.min(top, bottom)).toBeGreaterThan(20);
});

it('keeps exact 3D sweep endpoints legible next to regular ticks', () => {
    const option = buildSurfaceOption({ ...result, y: [47.1, 141.3] }, { ...spec, render: 'surface' },
        makeDefaultDesign(), getPalette('Light'), { t: en }) as { yAxis3D: { axisLabel: { formatter: (v: number) => string } } };
    const label = option.yAxis3D.axisLabel.formatter;
    expect([47.1, 60, 120, 140, 141.3].map(label)).toEqual(['47.1', '60', '120', '', '141.3']);
});

it('distinguishes GL refits from rotating, zooming and panning', () => {
    const on = vi.fn(), off = vi.fn();
    const chart = { on, off, isDisposed: () => false } as unknown as Parameters<typeof trackCamera>[0];
    const size = { width: 460, height: 580, barHeight: 420 };
    const home = surfaceView(size, false).viewControl;
    const moved = { current: false };
    const stop = trackCamera(chart, moved, size, false);
    const [event, change] = on.mock.calls[0]!;
    expect(event).toBe('grid3dcamerachanged');
    for (const edit of [{ beta: 40 }, { distance: 300 }, { center: [2, 0, 0] }]) {
        change({ ...home, ...edit });
        expect(moved.current).toBe(true);
        change({ ...home, center: [...home.center] });
        expect(moved.current).toBe(false);
    }
    stop();
    expect(off).toHaveBeenCalledWith(event, change);
});

it('keeps the live color limits and only refits a camera the user has not moved', () => {
    const setOption = vi.fn(), resize = vi.fn();
    const chart = { setOption, resize, getWidth: () => 480, getHeight: () => 580 } as unknown as Parameters<typeof resizeSurface>[0];
    const size = { width: 500, height: 580, barHeight: 420 };
    resizeSurface(chart, size, { depth: false, moved: { current: true } });
    const [update] = setOption.mock.calls[0]!;
    expect(update.visualMap).toEqual({ itemHeight: 420 });
    expect(update.grid3D).not.toHaveProperty('viewControl');
    expect(update).not.toHaveProperty('series');
    expect(setOption.mock.calls[0]![1]).toEqual({ lazyUpdate: true });
    expect(resize).toHaveBeenCalledOnce();
    expect(setOption.mock.invocationCallOrder[0]).toBeLessThan(resize.mock.invocationCallOrder[0]!);
    resizeSurface(chart, size, { depth: false, moved: { current: false } });
    expect(setOption.mock.calls[1]![0].grid3D.viewControl.distance).toBeGreaterThan(0);
});

it('resizes a heatmap with just the scale height and skips an unchanged viewport', () => {
    const setOption = vi.fn(), resize = vi.fn();
    const chart = { setOption, resize, getWidth: () => 640, getHeight: () => 480 } as unknown as Parameters<typeof resizeSurface>[0];
    const size = { width: 640, height: 480, barHeight: 340 };
    resizeSurface(chart, size, null);
    expect(resize).not.toHaveBeenCalled();
    resizeSurface(chart, { ...size, height: 420, barHeight: 280 }, null);
    expect(setOption).toHaveBeenCalledWith({ visualMap: { itemHeight: 280 } }, { lazyUpdate: true });
    expect(resize).toHaveBeenCalledOnce();
});

it('registers the ECharts grid and surface used by the 3D views', () => {
    const runtime = window.echarts as typeof window.echarts & {
        ComponentModel: { getClass: (kind: string) => unknown };
        SeriesModel: { getClass: (kind: string, type: string) => unknown };
    };
    expect(runtime.ComponentModel.getClass('grid3D')).toBeTruthy();
    expect(runtime.SeriesModel.getClass('series', 'surface')).toBeTruthy();
    expect(runtime.SeriesModel.getClass('series', 'line3D')).toBeTruthy();
    const options = buildSurfaceOption(result, { ...spec, render: 'surface' }, makeDefaultDesign(), getPalette('Light'), { t: en });
    expect(options).toMatchObject({
        grid3D: { viewControl: { rotateSensitivity: 2.5 } },
        series: [{ type: 'surface' }],
    });
});
