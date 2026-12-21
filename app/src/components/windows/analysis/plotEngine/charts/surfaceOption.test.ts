import { expect, it, vi } from 'vitest';
import type { CustomSeriesOption, CustomSeriesRenderItemAPI, CustomSeriesRenderItemParams } from 'echarts';
import en from '../../../../../constants/locales/en.js';
import { getPalette } from '../../../../../constants/colorPalettes.js';
import { makeDefaultDesign } from '../../../../../utils/io/newDesign.js';
import { axisSteps } from '../../wavelengthAngleMap/mapSpec.js';
import { heatmapEdges, heatmapSample } from './heatmapAxes.js';
import { buildSurfaceOption } from './surfaceOption.js';
import { trackHeatmapRange } from './SurfaceChart.js';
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
        visualMap: { hoverLink: false, textStyle: { color: palette.text, backgroundColor: palette.panel } },
    });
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
