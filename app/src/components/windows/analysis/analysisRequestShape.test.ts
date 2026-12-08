import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createElement as h, type ContextType, type ReactNode } from 'react';
import { DesignContext, makeDefaultDesign } from '../../../state/DesignContext.js';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { csvFromRows } from '../../ui/ResultsSection.js';
import { chartColors } from '../../ui/chartOptions.js';
import { useColorReports } from './colorEvaluation/useColorReports.js';
import { buildEllipsometryOption } from './ellipsometryEvaluation/EllipsometryChart.js';
import { buildEllipsometryTable } from './ellipsometryEvaluation/EllipsometryResults.js';
import { useEllipsometryEvaluation } from './ellipsometryEvaluation/useEllipsometryEvaluation.js';
import { exportRows as integralExportRows } from './integralValues/exportModel.js';
import { useIntegralValues } from './integralValues/useIntegralValues.js';
import { OpticalEvaluation } from './opticalEvaluation/OpticalEvaluation.js';
import { useOpticalEvaluation } from './opticalEvaluation/useOpticalEvaluation.js';
import { useRoughnessScattering } from './roughnessScattering/useRoughnessScattering.js';

vi.mock('./opticalEvaluation/SpectrumChart.js', () => ({ SpectrumChart: () => null }));

type TestEnvironment = { id: string; name?: string; incidentMedium?: string; enabled?: boolean };
const designWithEnvironments = (): ReturnType<typeof makeDefaultDesign> & { environments: TestEnvironment[] } => ({
    ...makeDefaultDesign(),
    frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
    environments: [{ id: 'base' }, { id: 'wet', name: 'Wet', incidentMedium: 'builtin:H2O' }],
});

const ellipsometry = { x: [500, 600], psi: [42, 43], delta: [5, 6] };
const optical = { lambda: [500, 600], series: [{ R: [.2, .3], T: [.8, .7] }] };
const labels = { aoi: 'Angle', lambda: 'Wavelength' };

function deferredBackend(actions = {}) {
    const answers: Array<{ operation: string; payload: unknown; resolve: (value: unknown) => void }> = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: (operation: string, payload: unknown) => new Promise(resolve => answers.push({ operation, payload, resolve })),
        ...actions,
    });
    return answers;
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('shows the backend reason when Optical Evaluation cannot read a design', async () => {
    const design = { ...designWithEnvironments(), cone: { enabled: false } };
    const reason = 'This design is not in the .tfs format: invalid layer data';
    deferredBackend({ analysisEvaluate: vi.fn().mockRejectedValue(reason) });
    render(h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(OpticalEvaluation, { c: getPalette('Light'), t: en })));
    expect(await screen.findByText(reason)).toBeTruthy();
});

it('blocks Optical Evaluation CSV until the selected environments have been calculated', async () => {
    const design = designWithEnvironments();
    const spectrumSaveFile = vi.fn().mockResolvedValue({ success: false });
    const answers = deferredBackend({ spectrumSaveFile });
    const wrapper = ({ children }: { children: ReactNode }) => h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, children);
    const { result } = renderHook(() => useOpticalEvaluation(), { wrapper });
    await act(async () => answers[0]!.resolve([optical]));
    expect(result.current.exportData).toBeTruthy();

    act(() => result.current.environment.setChoice('all'));
    expect(result.current).toMatchObject({ data: null, exportData: null, busy: true });
    await act(() => result.current.saveCSV());
    expect(spectrumSaveFile).not.toHaveBeenCalled();

    await act(async () => answers[1]!.resolve([optical, optical]));
    await act(() => result.current.saveCSV());
    expect(spectrumSaveFile).toHaveBeenCalledWith(expect.stringContaining('Wet'), expect.any(String));
});

it('measures the plot that is still displayed while a changed stack is being calculated', async () => {
    vi.stubGlobal('ResizeObserver', class {
        observe() {}
        disconnect() {}
    });
    const original = designWithEnvironments();
    const edited = { ...original, frontLayers: [{ ...original.frontLayers[0]!, thickness: 120 }] };
    const answers = deferredBackend();
    const plot = (design: typeof original) => h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(OpticalEvaluation, { c: getPalette('Light'), t: en }));
    const { rerender } = render(plot(original));
    const spectrum = { ...optical, series: [{ ...optical.series[0], theta: 0 }] };
    const requests = (operation: string) => answers.filter(answer => answer.operation === operation);
    await act(async () => requests('opticalSpectra')[0]!.resolve([spectrum]));
    fireEvent.click(screen.getByRole('button', { name: en.opticalEval.measurement.measure }));
    const measurements = () => requests('bandMeasurements').map(answer => answer.payload);
    expect(measurements()).toMatchObject([{ design: { frontLayers: [{ thickness: 100 }] } }]);

    rerender(plot(edited));
    expect(measurements()).toHaveLength(1);
    await act(async () => requests('opticalSpectra')[1]!.resolve([spectrum]));
    expect(measurements()).toMatchObject([
        { design: { frontLayers: [{ thickness: 100 }] } },
        { design: { frontLayers: [{ thickness: 120 }] } },
    ]);
    await act(async () => requests('bandMeasurements')[1]!.resolve({ sampleLimit: 1_000_000 }));
    expect(screen.getByText(en.opticalEval.measurement.scanTooLarge)).toBeTruthy();
});

it('keeps the displayed band readings while waiting for the latest range', async () => {
    vi.stubGlobal('ResizeObserver', class {
        observe() {}
        disconnect() {}
    });
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const words = en.opticalEval.measurement;
    render(h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(OpticalEvaluation, { c: getPalette('Light'), t: en })));
    await act(async () => answers[0]!.resolve([optical]));
    fireEvent.click(screen.getByRole('button', { name: words.measure }));
    const first = {
        peak: 80, peakAt: 550, center: 550, mean: 40, minimum: 1, minimumAt: 400,
        levels: [{ level: 0.5, value: 0.4, left: 525, right: 575, width: 50 }],
    };
    const scans = () => answers.filter(answer => answer.operation === 'bandMeasurements');
    await act(async () => scans()[0]!.resolve(first));
    const table = screen.getByRole('table', { name: words.crossings });
    const cells = table.textContent;
    const edit = (name: string, value: string) => {
        const field = screen.getByRole('textbox', { name });
        fireEvent.change(field, { target: { value } });
        fireEvent.keyDown(field, { key: 'Enter' });
    };
    edit(words.start, '500');
    edit(words.end, '600');
    expect(scans()).toHaveLength(3);
    expect(table.textContent).toBe(cells);
    expect(screen.getByText('80 %')).toBeTruthy();
    expect(within(table).getByRole('button', { name: '0.5' })).toHaveProperty('disabled', true);
    await act(async () => scans()[1]!.resolve({ ...first, peak: 85 }));
    expect(table.textContent).toBe(cells);
    expect(screen.getByText('80 %')).toBeTruthy();

    await act(async () => scans()[2]!.resolve({
        ...first, peak: 90, levels: [{ level: 0.5, value: 0.45, left: 530, right: 570, width: 40 }],
    }));
    expect(screen.getByRole('table', { name: words.crossings })).toBe(table);
    expect(within(table).getByRole('cell', { name: '40' })).toBeTruthy();
    expect(within(table).getByRole('button', { name: '0.5' })).toHaveProperty('disabled', false);
});

it('waits for the matching Ellipsometry sweeps when changing environment and axis', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const { result } = renderHook(() => useEllipsometryEvaluation(design));
    await act(async () => answers[0]!.resolve([ellipsometry]));
    expect(result.current.data?.x).toEqual([500, 600]);

    act(() => result.current.environment.setChoice('all'));
    expect(result.current).toMatchObject({ data: null, sets: null, busy: true });
    await act(async () => answers[1]!.resolve([ellipsometry, ellipsometry]));
    expect(result.current.sets).toHaveLength(2);

    act(() => result.current.setMode('angular'));
    expect(result.current).toMatchObject({ data: null, sets: null, busy: true });
    const angular = { ...ellipsometry, x: [40, 50] };
    await act(async () => answers[2]!.resolve([angular, angular]));
    expect(result.current.data?.x).toEqual([40, 50]);
});

it('keeps zero Psi and gaps in undefined ellipsometric values', () => {
    const sweep = { x: [500, 600, 700], psi: [42, 0, null], delta: [5, null, null] };
    const colors = chartColors(getPalette('Light'));
    const plot = buildEllipsometryOption(sweep, colors, labels.lambda, {});
    expect(plot.series).toMatchObject([
        { data: [[500, 42], [600, 0], [700, null]] },
        { data: [[500, 5], [600, null], [700, null]] },
    ]);
    const table = buildEllipsometryTable('spectral', sweep, labels);
    expect(table.columns[1]!.fmt!(0, table.rows[1]!)).toBe('0.0000');
    expect(table.columns[2]!.fmt!(null, table.rows[1]!)).toBe('');
    expect(csvFromRows(table.columns, table.rows).split('\n').slice(1)).toEqual(['500,42,5', '600,0,', '700,,']);
});

it('associates Integral Values with the spectrum set that produced them', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const { result } = renderHook(() => useIntegralValues(design));
    await act(async () => answers[0]!.resolve([optical]));
    await act(async () => answers[1]!.resolve([{}]));
    expect(result.current.results).toEqual({});

    act(() => result.current.environment.setChoice('all'));
    expect(result.current).toMatchObject({ spectrum: null, sets: null, results: null });
    await act(async () => answers[2]!.resolve([optical, optical]));
    expect(result.current.sets?.map(set => set.results)).toEqual([null, null]);
    expect(integralExportRows(result.current.integrals, result.current.sets, en.units)).toEqual([]);
    await act(async () => answers[3]!.resolve([{}, {}]));
    expect(result.current.sets?.map(set => set.results)).toEqual([{}, {}]);
    expect(integralExportRows(result.current.integrals, result.current.sets, en.units))
        .toHaveLength(2 * result.current.integrals.length);
});

it('waits for the fine spectrum when changing to short-range roughness', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const wrapper = ({ children }: { children: ReactNode }) => h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, children);
    const { result } = renderHook(() => useRoughnessScattering(en.roughnessScattering), { wrapper });
    await act(async () => answers[0]!.resolve([optical, optical]));
    expect(result.current.calc?.loss).toEqual([0, 0]);

    act(() => result.current.setUniformRange('short'));
    expect(result.current.calc).toBeNull();
    await act(async () => answers[1]!.resolve([optical, optical, optical]));
    expect(result.current.calc?.loss).toHaveLength(2);
    result.current.calc?.loss.forEach(value => expect(value).toBeCloseTo(0, 12));
});

it('drops Color Evaluation reports when an environment in the overlay is disabled', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const options = { characteristic: 'T', pol: 'avg', thetas: [0], observer: '2deg', illuminant: 'D65', step: 5 };
    const { result, rerender } = renderHook(({ selected }) => useColorReports(selected, options), {
        initialProps: { selected: design },
    });
    act(() => result.current.environment.setChoice('all'));
    const entry = { theta: 0, report: {} };
    await act(async () => answers[1]!.resolve([[entry], [entry]]));
    expect(result.current.reports).toHaveLength(2);

    rerender({ selected: { ...design, environments: [design.environments[0]!, { ...design.environments[1]!, enabled: false }] } });
    expect(result.current).toMatchObject({ reports: null, busy: true });
    await act(async () => answers[2]!.resolve([[entry]]));
    expect(result.current.reports).toHaveLength(1);
});
