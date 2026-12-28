import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { OPTIMIZATION_PREVIEW_MS, useLiveDesign } from '../../../../state/useLiveDesign.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { plottedCurves } from '../eFieldEvaluation/profileViewModel.js';
import { buildSurfaceOption } from '../plotEngine/charts/surfaceOption.js';
import { surfaceView } from '../plotEngine/charts/surfaceView.js';
import type { SurfaceResult } from '../plotEngine/surfaceRunner.js';
import { fieldMapSession, fieldSurface } from './useFieldMap.js';
import { EFieldMap } from './EFieldMap.js';

vi.mock('../../../../state/useLiveDesign.js', async importOriginal => ({
    ...await importOriginal<typeof import('../../../../state/useLiveDesign.js')>(),
    useLiveDesign: vi.fn(),
}));
vi.mock('../plotEngine/charts.js', () => ({
    SurfaceChart: ({ result, prompt }: { result: SurfaceResult | null; prompt: string }) =>
        h('output', null, result ? JSON.stringify(result.z) : prompt),
}));

const grid = {
    x: [0, 20, 40, 100, 160], y: [500, 550], bounds: [0, 40, 160],
    indices: [1, 1.5], rows: [[0, 1, 2, 1, 0], [1, 0, 1, 2, 3]],
};
const c = getPalette('Charcoal');

afterEach(() => {
    cleanup();
    fieldMapSession.reset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('waits for the running map and skips superseded slider positions', async () => {
    vi.useFakeTimers();
    const design = makeDefaultDesign();
    const view = (thickness: number) => {
        const frontLayers = [{ id: 'a', material: 'builtin:SiO2', thickness }];
        vi.mocked(useLiveDesign).mockReturnValue({ design: { ...design, frontLayers }, preview: false });
        return h(EFieldMap, { c, t: en });
    };
    let finish!: () => void;
    const analysisEvaluate = vi.fn(async () => grid)
        .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(grid); }));
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    const { rerender } = render(view(80));
    rerender(view(90));
    await act(() => vi.advanceTimersByTimeAsync(OPTIMIZATION_PREVIEW_MS));
    expect(analysisEvaluate).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    rerender(view(100));
    rerender(view(120));
    expect(screen.getByText(en.wavelengthAngleMap.computingFirst)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(OPTIMIZATION_PREVIEW_MS));
    expect(analysisEvaluate).toHaveBeenCalledTimes(2);
    expect(analysisEvaluate).toHaveBeenLastCalledWith('fieldMap', expect.objectContaining({
        design: expect.objectContaining({ frontLayers: [expect.objectContaining({ thickness: 120 })] }),
    }));
});

it.each([true, false])('drops a queued grid when hidden (first grid finished: %s)', async firstFinished => {
    vi.useFakeTimers();
    const design = makeDefaultDesign();
    const view = (thickness: number, visible = true) => {
        const frontLayers = [{ id: 'a', material: 'builtin:SiO2', thickness }];
        vi.mocked(useLiveDesign).mockReturnValue({ design: { ...design, frontLayers }, preview: false });
        return h(WindowVisibilityProvider, { visible }, h(EFieldMap, { c, t: en }));
    };
    let finish!: () => void;
    const analysisEvaluate = vi.fn(async () => grid)
        .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(grid); }));
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    const { rerender } = render(view(100));
    if (firstFinished) await act(async () => finish());
    rerender(view(110));
    rerender(view(120, false));
    if (!firstFinished) await act(async () => finish());
    await act(() => vi.advanceTimersByTimeAsync(OPTIMIZATION_PREVIEW_MS));
    expect(analysisEvaluate).toHaveBeenCalledTimes(1);
    rerender(view(130));
    const button = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
    expect(button.disabled).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(OPTIMIZATION_PREVIEW_MS));
    expect(analysisEvaluate).toHaveBeenCalledTimes(2);
    expect(analysisEvaluate).toHaveBeenLastCalledWith('fieldMap', expect.objectContaining({
        design: expect.objectContaining({ frontLayers: [expect.objectContaining({ thickness: 130 })] }),
    }));
    expect(button.disabled).toBe(false);
});

it.each(['amplitude', 'fractionSquared', 'absoluteSquared'])('maps each wavelength like Electric Field in %s', quantity => {
    const result = fieldSurface(grid, quantity);
    grid.rows.forEach((values, i) => {
        const [curve] = plottedCurves({
            p: { z: grid.x, e2: [], e2Normal: values, e2Tangential: [], layerBounds: grid.bounds, nLayers: 2 },
            validLayers: [], refLambda: 550, incidentIndex: grid.indices[i]!, side: 'back',
        }, 'p', en.eField, { quantity, component: 'normal', xUnit: 'nm' });
        expect(result.x).toEqual(curve!.z);
        expect(result.z[i]).toEqual(curve!.y);
    });
});

it.each([[220, 480], [600, 100]])('fits a field mesh in a small %i by %i dock', (width, height) => {
    const view = surfaceView({ width: width!, height: height! }, true);
    const pixelsPerUnit = (height! - view.top - view.bottom) / (2 * Math.tan(25 * Math.PI / 180) * view.viewControl.distance);
    expect(view.boxWidth * pixelsPerUnit).toBeGreaterThan(20);
});

it('marks each inner interface at its physical depth in both views', () => {
    const result = fieldSurface(grid, 'fractionSquared');
    const titles = { x: en.eField.xAxisTitle, y: en.eField.wavelength, z: '|E|² (%)' };
    const option = (render: string) => buildSurfaceOption(result, {
        xVar: 'depth', yVar: 'lambda', z: 'E', render, colorscale: 'Turbo', titles,
    }, makeDefaultDesign(), c, { t: en });
    expect(option('surface')).toMatchObject({
        xAxis3D: { name: titles.x }, yAxis3D: { name: titles.y }, zAxis3D: { name: titles.z },
        series: [{ type: 'surface' }, { type: 'line3D', data: [[40, 500, 200], [40, 550, 100]] }],
    });
    expect(option('heatmap')).toMatchObject({
        series: [{ type: 'custom' }, { type: 'line', data: [[40, expect.any(Number)], [40, expect.any(Number)], null] }],
    });
});

it('uses the coated face, shares one grid between views and updates when polarization changes', async () => {
    const design = { ...makeDefaultDesign(), frontLayers: [],
        backLayers: [{ id: 'b', material: 'builtin:SiO2', thickness: 160 }] };
    vi.mocked(useLiveDesign).mockReturnValue({ design, preview: false });
    const analysisEvaluate = vi.fn(async () => grid);
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    fieldMapSession.write(design, { theta: 45, quantity: 'fractionSquared', component: 'normal' });
    render(h(EFieldMap, { c, t: en }));
    await screen.findByText(JSON.stringify(fieldSurface(grid, 'fractionSquared').z));
    expect(analysisEvaluate).toHaveBeenCalledWith('fieldMap', expect.objectContaining({
        options: expect.objectContaining({ theta: 45, side: 'back', pol: 'avg', component: 'normal' }),
    }));
    fireEvent.click(screen.getByText(en.wavelengthAngleMap.renderHeatmap));
    expect(analysisEvaluate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(en.eField.polP));
    await waitFor(() => expect(analysisEvaluate).toHaveBeenLastCalledWith('fieldMap', expect.objectContaining({
        options: expect.objectContaining({ pol: 'p' }),
    })));
});
