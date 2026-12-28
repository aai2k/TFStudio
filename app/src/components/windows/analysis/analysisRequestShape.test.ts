import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createElement as h, type ContextType, type ReactNode } from 'react';
import { DesignContext, makeDefaultDesign } from '../../../state/DesignContext.js';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { makeMeasuredCurve } from '../../../utils/io/spectrumTable.js';
import { csvFromRows } from '../../ui/ResultsSection.js';
import { chartColors } from '../../ui/chartOptions.js';
import { WindowCopyProvider } from '../windowSession.js';
import { ResultsViews } from './colorEvaluation/ResultsViews.js';
import { useColorReports } from './colorEvaluation/useColorReports.js';
import { buildEllipsometryOption } from './ellipsometryEvaluation/EllipsometryChart.js';
import { buildEllipsometryTable } from './ellipsometryEvaluation/EllipsometryResults.js';
import { useEllipsometryEvaluation } from './ellipsometryEvaluation/useEllipsometryEvaluation.js';
import { exportRows as integralExportRows } from './integralValues/exportModel.js';
import { useIntegralValues } from './integralValues/useIntegralValues.js';
import { OpticalEvaluation } from './opticalEvaluation/OpticalEvaluation.js';
import { useOpticalEvaluation } from './opticalEvaluation/useOpticalEvaluation.js';
import { useRoughnessScattering } from './roughnessScattering/useRoughnessScattering.js';
import { useSystematicDeviations } from './systematicDeviations/useSystematicDeviations.js';
import { useLayerSensitivity } from './layerSensitivity/useLayerSensitivity.js';
import { PulseAnalysis } from './pulseAnalysis/PulseAnalysis.js';
import { TurningSensitivity } from './turningSensitivity/TurningSensitivity.js';
import { EFieldEvaluation } from './eFieldEvaluation/EFieldEvaluation.js';
import { GDGDDEvaluation } from './gdGddEvaluation/GDGDDEvaluation.js';
import { EllipsometryEvaluation } from './ellipsometryEvaluation/EllipsometryEvaluation.js';

vi.mock('./opticalEvaluation/SpectrumChart.js', () => ({ SpectrumChart: () => null }));

type TestEnvironment = { id: string; name?: string; incidentMedium?: string; enabled?: boolean };
const designWithEnvironments = (): ReturnType<typeof makeDefaultDesign> & { environments: TestEnvironment[] } => ({
    ...makeDefaultDesign(),
    frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
    environments: [{ id: 'base' }, { id: 'wet', name: 'Wet', incidentMedium: 'builtin:H2O' }],
});

const ellipsometry = { x: [500, 600], psi: [42, 43], delta: [5, 6] };
const optical = { lambda: [500, 600], series: [{ theta: 0, R: [.2, .3], T: [.8, .7] }] };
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

it('keeps an expanded results grid steady until the new layer count is known, including zero', async () => {
    const answers = deferredBackend();
    const show = (id: string, isOptimizing = false) => h(DesignContext.Provider, {
        value: { design: { ...designWithEnvironments(), id }, evalMode: 'front', isOptimizing } as unknown as ContextType<typeof DesignContext>,
    }, h(TurningSensitivity, { c: getPalette(), t: en }));
    const row = { layer: 1, material: 'builtin:SiO2', quarterWaves: 1.25, sensitivity: null, status: 'ok' };
    const { rerender } = render(show('a'));
    await act(async () => answers[0]!.resolve([row]));
    const count = screen.getByText(en.dataTable.rowCount(1));
    const table = screen.getByRole('table');
    const exportButton = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
    const ready = exportButton.style.opacity;
    rerender(show('b'));
    expect(count.textContent).toBe(en.dataTable.rowCount(1));
    expect(screen.getByRole('table')).toBe(table);
    expect(table.textContent).toContain('1.25');
    expect(table.closest('[inert]')).toBeTruthy();
    expect(exportButton.style.opacity).toBe(ready);
    expect(exportButton.disabled).toBe(true);
    await act(async () => answers[1]!.resolve([row, { ...row, layer: 2 }]));
    expect(count.textContent).toBe(en.dataTable.rowCount(2));
    expect(table.closest('[inert]')).toBeNull();
    expect(exportButton.disabled).toBe(false);
    rerender(show('c', true));
    expect(exportButton.style.opacity).toBe('0.5');
    expect(exportButton.disabled).toBe(true);
    await act(async () => answers[2]!.resolve([]));
    expect(count.textContent).toBe(en.dataTable.rowCount(0));
    expect(table.textContent).not.toContain('1.25');
});

it.each([
    { Window: GDGDDEvaluation, operation: 'gdGddSpectra', result: { lambda: [500, 600], gd: [1, 2], gdd: [3, 4] } },
    { Window: EFieldEvaluation, operation: 'fieldProfiles', result: {
        incidentIndex: 1, validLayers: [], avg: { z: [0, 100], e2: [1, 2] },
    } },
    { Window: EllipsometryEvaluation, operation: 'ellipsometrySweeps', result: ellipsometry },
])('keeps $operation visible without exporting under the next design name', async ({ Window, operation, result }) => {
    const answers = deferredBackend();
    const show = (id: string) => h(DesignContext.Provider, {
        value: { design: { ...designWithEnvironments(), id, name: id }, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(WindowCopyProvider, { copyId: operation }, h(Window, { c: getPalette(), t: en })));
    const { rerender } = render(show('a'));
    expect(answers[0]!.operation).toBe(operation);
    await act(async () => answers[0]!.resolve([result]));
    const count = screen.getByText(en.dataTable.rowCount(2));
    if (!screen.queryByRole('table')) fireEvent.click(count);
    const table = screen.getByRole('table');
    const values = table.textContent;
    const button = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
    const opacity = button.style.opacity;
    expect(button.disabled).toBe(false);
    rerender(show('b'));
    expect(button.disabled).toBe(true);
    expect(button.style.opacity).toBe(opacity);
    expect(table.closest('[inert]')).toBeTruthy();
    expect(table.textContent).toBe(values);
    await act(async () => answers[1]!.resolve([result]));
    expect(screen.getByRole('table')).toBe(table);
    expect(table.closest('[inert]')).toBeNull();
    expect(button.disabled).toBe(false);
});

it('keeps a pending pulse calculation out of the metrics and leaves Stop available', async () => {
    const answers = deferredBackend();
    const design = designWithEnvironments();
    render(h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(PulseAnalysis, { c: getPalette(), t: en })));
    expect(screen.getByText(en.pulseAnalysis.computing).classList.contains('tf-delayed-show')).toBe(true);
    const stop = screen.getByRole('button', { name: en.pulseAnalysis.stop });
    expect(stop.closest('.tf-delayed-show')).toBeTruthy();
    fireEvent.click(stop);
    expect(screen.getByText(en.pulseAnalysis.stopped)).toBeTruthy();
    expect(screen.queryByRole('button', { name: en.pulseAnalysis.stop })).toBeNull();
    expect(stop.isConnected).toBe(true);
    await act(async () => { for (const answer of answers) answer.resolve(true); });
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

it('lists every plotted angle in Measure and sends only the selected curve and angle', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const oe = en.opticalEval;
    render(h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(WindowCopyProvider, { copyId: 'oe-ruler-angles' },
        h(OpticalEvaluation, { c: getPalette(), t: en }))));
    const spectra = () => answers.filter(answer => answer.operation === 'opticalSpectra');
    const scans = () => answers.filter(answer => answer.operation === 'bandMeasurements');
    const series = (theta: number) => ({ ...optical.series[0], theta, Ts: [.9, .8] });
    fireEvent.click(screen.getByRole('button', { name: en.analysisChrome.settings }));
    fireEvent.click(screen.getByTitle(oe.editAoiTooltip));
    const angle = within(screen.getByText(oe.aoi).parentElement!).getByRole('textbox');
    fireEvent.change(angle, { target: { value: '45' } });
    fireEvent.keyDown(angle, { key: 'Enter' });
    expect(spectra().at(-1)?.payload).toMatchObject({ params: { thetas: [45] } });
    await act(async () => spectra().at(-1)!.resolve([{ ...optical, series: [series(45)] }]));
    fireEvent.click(screen.getByRole('button', { name: oe.measurement.measure }));
    const curve = screen.getByRole<HTMLSelectElement>('combobox', { name: oe.measurement.curve });
    const names = () => Array.from(curve.options, option => option.text);
    expect(scans()[0]?.payload).toMatchObject({ aoi: 45, curve: 'T' });
    expect(names()).toEqual(['T avg @ 45°', 'R avg @ 45°']);
    fireEvent.click(screen.getByTitle(oe.addAoiTooltip(6, 89.9)));
    const add = screen.getByRole('textbox', { name: oe.addAoiTooltip(6, 89.9) });
    fireEvent.change(add, { target: { value: '22.5' } });
    fireEvent.keyDown(add, { key: 'Enter' });
    expect(names()).toHaveLength(2);
    await act(async () => spectra().at(-1)!.resolve([{ ...optical, series: [series(45), series(22.5)] }]));
    fireEvent.click(screen.getByTitle(oe.curveLabels.Ts));
    expect(names()).toEqual(['T avg @ 45°', 'R avg @ 45°', 'T (s) @ 45°',
        'T avg @ 22.5°', 'R avg @ 22.5°', 'T (s) @ 22.5°']);
    fireEvent.change(curve, { target: { value: curve.options[5]!.value } });
    expect(scans().at(-1)?.payload).toMatchObject({ aoi: 22.5, curve: 'Ts' });
});

it('measures each legacy trace separately when their IDs collide and explains conflicting samples', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const answers = deferredBackend();
    const words = en.opticalEval.measurement;
    const first = makeMeasuredCurve({ name: 'Wide', quantity: 'T', x: [500, 550, 600], y: [0, 1, 0] });
    const narrow = { ...first, name: 'Narrow', x: [530, 550, 570] };
    const bad = { ...first, id: '', name: 'Conflict', x: [500, 550, 550, 600], y: [0, 0, 1, 0] };
    const design = { ...designWithEnvironments(), measuredCurves: [first, narrow, bad, { ...bad, name: 'Missing ID' }] };
    render(h(DesignContext.Provider, { value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext> },
        h(WindowCopyProvider, { copyId: 'oe-ruler-legacy' }, h(OpticalEvaluation, { c: getPalette(), t: en }))));
    await act(async () => answers[0]!.resolve([optical]));
    fireEvent.click(screen.getByRole('button', { name: words.measure }));
    const curve = screen.getByRole<HTMLSelectElement>('combobox', { name: words.curve });
    const options = Array.from(curve.options).slice(-4);
    expect(new Set(options.map(option => option.value)).size).toBe(4);
    for (const [i, trace] of [first, narrow, bad].entries()) {
        fireEvent.change(curve, { target: { value: options[i]!.value } });
        const request = answers.at(-1)!;
        expect(request.payload).toMatchObject({ samples: { x: trace.x, y: trace.y } });
        await act(async () => request.resolve(i === 2 ? { conflictingSamples: true }
            : { levels: [{ level: 0.5, value: 0.5, width: i === 0 ? 50 : 20 }] }));
    }
    expect(screen.getByText(words.conflictingSamples)).toBeTruthy();
});

it('measures a checked, trimmed spectrum on its own grid and drops it when hidden', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const words = en.opticalEval.measurement;
    const trace = makeMeasuredCurve({ name: 'Lot 2', quantity: 'T', pol: 'p', aoi: 8,
        x: [450, 500, 555, 600], y: [1, 0, 0.8, 0] });
    const plot = (visible: boolean) => h(DesignContext.Provider, {
        value: { design: { ...design, measuredCurves: [
            { ...trace, visible, trimMin: 500 }, { ...trace, id: 'hidden', name: 'Lot 1', visible: false },
        ] }, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(WindowCopyProvider, { copyId: 'oe-ruler-samples' },
        h(OpticalEvaluation, { c: getPalette(), t: en })));
    const { rerender } = render(plot(true));
    await act(async () => answers[0]!.resolve([optical]));
    fireEvent.click(screen.getByRole('button', { name: words.measure }));
    const curve = screen.getByRole<HTMLSelectElement>('combobox', { name: words.curve });
    expect(curve.options).toHaveLength(3);
    const sample = curve.options[2]!;
    expect(sample.text).toContain('Lot 2');
    expect(sample.text).toContain('T (p)');
    expect(sample.text).toContain('8°');
    fireEvent.change(curve, { target: { value: sample.value } });
    expect(curve.title).toBe(sample.text);
    expect(curve.querySelector('button')!.textContent).toContain('Lot 2');
    const request = answers.at(-1)!;
    expect(request.operation).toBe('bandMeasurements');
    expect(request.payload).toMatchObject({ samples: { x: [500, 555, 600], y: [0, 0.8, 0] } });
    expect(request.payload).not.toHaveProperty('design');
    await act(async () => request.resolve({ levels: [{ level: 0.5, value: 0.4, left: 527.5, right: 577.5, width: 50 }] }));
    expect(screen.getByRole('cell', { name: '50' })).toBeTruthy();
    rerender(plot(false));
    expect(curve.options).toHaveLength(2);
    expect(screen.queryByRole('cell', { name: '50' })).toBeNull();
    expect(answers.filter(answer => answer.operation === 'bandMeasurements').at(-1)?.payload).toMatchObject({ curve: 'T', aoi: 0 });
});

it('measures a visible fit target at peak fractions or absolute stopband levels', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const answers = deferredBackend();
    const words = en.opticalEval.measurement;
    const target = { type: 'MCURVE', enabled: true, id: 'm', quantity: 'T', aoi: 45, pol: 'avg',
        curveName: 'Witness', sampleLambdas: [500, 530, 580, 600], sampleTargets: [0.8, 0.02, 0.04, 0.7] };
    const design = { ...designWithEnvironments(), meritOperands: [
        { ...target, id: 'other', env: 'wet', curveName: 'Wet sample' }, target,
    ] };
    render(h(DesignContext.Provider, { value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext> },
        h(WindowCopyProvider, { copyId: 'oe-ruler-fit' }, h(OpticalEvaluation, { c: getPalette(), t: en }))));
    await act(async () => answers[0]!.resolve([optical]));
    fireEvent.click(screen.getByRole('button', { name: words.measure }));
    const curve = screen.getByRole<HTMLSelectElement>('combobox', { name: words.curve });
    expect(within(curve).queryByRole('option', { name: /Wet sample/ })).toBeNull();
    const option = within(curve).getByRole<HTMLOptionElement>('option', { name: /45°.*MCURVE 2.*Witness/ });
    fireEvent.change(curve, { target: { value: option.value } });
    const request = answers.at(-1)!;
    expect(request.payload).toMatchObject({ curve: 'T', aoi: 45, notch: false, absolute: false,
        samples: { x: target.sampleLambdas, y: target.sampleTargets } });
    expect(request.payload).not.toHaveProperty('design');
    await act(async () => request.resolve({ levels: [{ level: 0.5, value: 0.4, left: null, right: 515, width: null }] }));
    expect(screen.getByRole('columnheader', { name: 'T (%)' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '40' })).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: words.feature }), { target: { value: 'min' } });
    expect(answers.at(-1)?.payload).toMatchObject({ notch: true, absolute: false, levels: [0.5, 0.1] });
    fireEvent.change(screen.getByRole('combobox', { name: words.basis }), { target: { value: 'abs' } });
    expect(answers.at(-1)?.payload).toMatchObject({ notch: true, absolute: true, levels: [50, 10] });
    expect(screen.queryByRole('columnheader', { name: 'T (%)' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en.opticalEval.targets }));
    expect(within(curve).queryByRole('option', { name: /MCURVE/ })).toBeNull();
    expect(answers.at(-1)?.payload).toHaveProperty('design');
});

it('keeps the Optical Evaluation ruler usable on the plotted grid during spectral edits', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const design = designWithEnvironments();
    const answers = deferredBackend();
    render(h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, h(WindowCopyProvider, { copyId: 'oe-ruler-grid' },
        h(OpticalEvaluation, { c: getPalette('Light'), t: en }))));
    const spectra = () => answers.filter(answer => answer.operation === 'opticalSpectra');
    const scans = () => answers.filter(answer => answer.operation === 'bandMeasurements');
    await act(async () => spectra()[0]!.resolve([optical]));
    const ruler = screen.getByRole('button', { name: en.opticalEval.measurement.measure });
    const exportButton = screen.getByRole('button', { name: en.opticalEval.export });
    fireEvent.click(screen.getByRole('button', { name: en.analysisChrome.settings }));
    const stepRow = screen.getByText(en.opticalEval.stepIn(en.units.nm)).parentElement!;
    fireEvent.keyDown(within(stepRow).getByRole('textbox'), { key: 'ArrowUp' });
    expect(spectra()).toHaveLength(2);
    expect(ruler).toHaveProperty('disabled', false);
    expect(exportButton).toHaveProperty('disabled', true);
    expect(screen.queryByText(en.analysisEvaluation.computing)).toBeNull();
    fireEvent.click(ruler);
    const dialog = screen.getByRole('dialog', { name: en.opticalEval.measurement.measure });
    const start = within(dialog).getByRole('textbox', { name: en.opticalEval.measurement.start });
    const from = Number((start as HTMLInputElement).value);

    const gridStart = within(screen.getByText('λ').parentElement!).getAllByRole('textbox')[0]!;
    fireEvent.change(gridStart, { target: { value: String(from + 10) } });
    fireEvent.keyDown(gridStart, { key: 'Enter' });
    expect(spectra()).toHaveLength(3);
    expect(start).toHaveProperty('value', String(from));
    expect(scans()).toHaveLength(1);
    await act(async () => spectra()[1]!.resolve([optical]));
    expect(scans()).toHaveLength(1);
    await act(async () => spectra()[2]!.resolve([optical]));
    expect(start).toHaveProperty('value', String(from + 10));
    expect(exportButton).toHaveProperty('disabled', false);
    expect(scans()).toHaveLength(2);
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

it('keeps the previous ellipsometry plot through successive sampling edits', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const { result } = renderHook(() => useEllipsometryEvaluation(design));
    await act(async () => answers[0]!.resolve([ellipsometry]));
    act(() => result.current.setLambdaStep(3));
    act(() => result.current.setThetaDeg(53));
    expect(result.current.data).toBe(ellipsometry);
    expect(result.current.current).toBe(false);
    await act(async () => answers[1]!.resolve([{ ...ellipsometry, x: [510] }]));
    expect(result.current.data).toBe(ellipsometry);
    await act(async () => answers[2]!.resolve([{ ...ellipsometry, x: [520] }]));
    expect(result.current.data?.x).toEqual([520]);
    expect(result.current.current).toBe(true);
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

it('holds the completed spectrum and integral table until both stages of a grid edit finish', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const { result } = renderHook(() => useIntegralValues(design));
    await act(async () => answers[0]!.resolve([optical]));
    await act(async () => answers[1]!.resolve([{}]));
    const { spectrum, results } = result.current;
    act(() => result.current.setParams({ lambdaStep: 2 }));
    expect(result.current).toMatchObject({ spectrum, results, current: false });
    await act(async () => answers[2]!.resolve([{ ...optical, lambda: [510, 520] }]));
    expect(result.current).toMatchObject({ spectrum, results, current: false });
    await act(async () => answers[3]!.resolve([{}]));
    expect(result.current).toMatchObject({ spectrum: { lambda: [510, 520] }, current: true });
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

it('retains the roughness curve on grid edits and waits for a new short-range model', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const wrapper = ({ children }: { children: ReactNode }) => h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, children);
    const { result } = renderHook(() => useRoughnessScattering(en.roughnessScattering), { wrapper });
    await act(async () => answers[0]!.resolve([optical, optical]));
    expect(result.current.calc?.loss).toEqual([0, 0]);

    const previous = result.current.calc;
    act(() => result.current.setLambdaStep(4));
    expect(result.current.calc).toBe(previous);
    expect(result.current.current).toBe(false);
    await act(async () => answers[1]!.resolve([optical, optical]));
    act(() => result.current.setUniformRange('short'));
    expect(result.current.calc).toBeNull();
    await act(async () => answers[2]!.resolve([optical, optical, optical]));
    expect(result.current.calc?.loss).toHaveLength(2);
    result.current.calc?.loss.forEach(value => expect(value).toBeCloseTo(0, 12));
});

it('replaces baseline and deviated spectra together after a grid edit', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const wrapper = ({ children }: { children: ReactNode }) => h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, children);
    const { result } = renderHook(() => useSystematicDeviations(), { wrapper });
    await act(async () => { for (const answer of answers) answer.resolve([optical]); });
    act(() => result.current.setLambdaStep(4));
    expect(result.current.spectraCurrent).toBe(false);
    const next = { ...optical, lambda: [520, 620] };
    await act(async () => answers[3]!.resolve([next]));
    expect(result.current.baseline?.lambda).toEqual(optical.lambda);
    expect(result.current.deviated?.lambda).toEqual(optical.lambda);
    await act(async () => answers[2]!.resolve([next]));
    expect(result.current.spectraCurrent).toBe(true);
    expect(result.current.baseline?.lambda).toEqual(next.lambda);
    expect(result.current.deviated?.lambda).toEqual(next.lambda);
});

it.each([false, true])('keeps the layer ranking while recalculating a perturbation (cone enabled: %s)', async enabled => {
    const design = { ...designWithEnvironments(), cone: { enabled, halfAngleDeg: 5, gridPoints: 3 },
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, weight: 1, target: 5 }] };
    const answers = deferredBackend();
    const wrapper = ({ children }: { children: ReactNode }) => h(DesignContext.Provider, {
        value: { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>,
    }, children);
    const { result } = renderHook(() => useLayerSensitivity(), { wrapper });
    const row = { side: 'front', layerIndex: 0, deltaMFAbs: 3 };
    await act(async () => answers[0]!.resolve({ rows: [row], mf0: 7 }));
    act(() => result.current.setRelPct(result.current.relPct + 0.5));
    expect(result.current.busy).toBe(true);
    expect(result.current.orderedRows).toEqual([row]);
    await act(async () => answers[1]!.resolve({ rows: [{ ...row, deltaMFAbs: 8 }], mf0: 7 }));
    expect(result.current.busy).toBe(false);
    expect(result.current.orderedRows[0]?.deltaMFAbs).toBe(8);
});

it('keeps the environment reference for a pending single-angle color comparison', () => {
    const ce = en.colorEval;
    const state = { exposure: 'fit', illuminant: 'D65', resultsView: 'differences', tableSpace: 'Lab',
        setResultsView: vi.fn(), setTableSpace: vi.fn() };
    render(h(ResultsViews, { c: getPalette(), ce, state, colors: {}, reports: [], table: null,
        angles: [45], referenceEnvironment: 'Dry' }));
    expect(screen.getByText(ce.againstEnvironment('Dry'))).toBeTruthy();
});

it('keeps the color report paired with its observer and angles while recalculating', async () => {
    const design = designWithEnvironments();
    const answers = deferredBackend();
    const options = { characteristic: 'T', pol: 'avg', thetas: [0], observer: '2deg', illuminant: 'D65', step: 5 };
    const { result, rerender } = renderHook(({ options }) => useColorReports(design, options), { initialProps: { options } });
    const entry = { theta: 0, report: {} };
    await act(async () => answers[0]!.resolve([[entry]]));
    const next = { ...options, observer: '10deg', thetas: [45] };
    rerender({ options: next });
    expect(result.current).toMatchObject({ reports: [entry], displayedOptions: options, busy: false, current: false });
    const updated = { theta: 45, report: {} };
    await act(async () => answers[1]!.resolve([[updated]]));
    expect(result.current).toMatchObject({ reports: [updated], displayedOptions: next, current: true });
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
