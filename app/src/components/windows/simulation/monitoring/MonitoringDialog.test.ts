import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { drawChart } from '../../../ui/plotSurface.js';
import { MonitoringDialog } from './MonitoringDialog.js';
import { settingsFor, type LayerResult, type Simulator } from './model.js';
import { useSimulation } from './useSimulation.js';

vi.mock('../../../ui/plotSurface.js', () => ({ drawChart: vi.fn(), disposeChart: vi.fn(), useChartTeardown: vi.fn() }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const design = { ...makeDefaultDesign('Monitoring'), frontLayers: [{ material: 'builtin:SiO2', thickness: 100 }] };

it.each<Simulator>(['monochromatic', 'broadband'])('keeps the selected %s preview layer across setup pages', async simulator => {
    const mono = simulator === 'monochromatic';
    const words = mono ? en.monoSim : en.bbmSim;
    const stack = { ...design, frontLayers: [
        { material: 'builtin:SiO2', thickness: 100 },
        { material: 'builtin:TiO2', thickness: 75 },
        { material: 'builtin:SiO2', thickness: 125 },
    ] };
    const plan = stack.frontLayers.map(() => ({ lambda: 550, strategy: 'turning', order: 1, sigmaRelPct: 0 }));
    const evaluate = vi.fn(async (operation: string, _request: { layer?: number }) => operation === 'monitoringPlan'
        ? plan : { axis: [], nominal: [], measured: [], target: null });
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const state = { designs: { [stack.id]: stack }, activeDesignId: stack.id };
    render(h(DesignProvider, { ...state, onDesignChange: vi.fn(), getDesignState: () => state }, h(MonitoringDialog, {
        c: getPalette('Charcoal'), t: en, simulator, onClose: vi.fn(),
    })));
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const previewedLayer = () => evaluate.mock.calls.filter(([op]) => op === 'monitoringPreview').at(-1)?.[1].layer;
    const layerTabs = () => within(screen.getByRole('group', { name: words.layerWord }));
    click(words.next);
    click(words.next);
    await waitFor(() => expect(previewedLayer()).toBe(2));
    fireEvent.click(layerTabs().getByRole('button', { name: '2' }));
    await waitFor(() => expect(previewedLayer()).toBe(1));

    if (mono) {
        evaluate.mockClear();
        click(words.next);
        await waitFor(() => expect(previewedLayer()).toBe(1));
        const table = within(screen.getByRole('table'));
        expect(table.getByRole('button', { name: `${words.layerWord} 2`, pressed: true })).toBeTruthy();
        const row = table.getAllByRole('row')[3]!;
        fireEvent.click(within(row).getAllByRole('cell')[1]!);
        expect(within(row).getByRole('button', { name: `${words.layerWord} 3`, pressed: true })).toBeTruthy();
        await waitFor(() => expect(previewedLayer()).toBe(0));
        await waitFor(() => expect(screen.getByRole('button', { name: words.next })).toHaveProperty('disabled', false));
    }

    evaluate.mockClear();
    click(words.next);
    expect(layerTabs().getByRole('button', { name: mono ? '3' : '2', pressed: true })).toBeTruthy();
    await waitFor(() => expect(previewedLayer()).toBe(mono ? 0 : 1));
});

it('recovers when changing a monitor setting during an Auto wavelength search', async () => {
    let finish!: (value: object) => void;
    const plan = [{ lambda: 550, strategy: 'turning', order: 1, sigmaRelPct: 0 }];
    const backend = vi.fn(async (op: string, args: { fullSearch?: boolean }) => {
        if (op === 'monitoringPreview') return { axis: [], nominal: [], measured: [], target: null };
        if (!args.fullSearch) return plan;
        return new Promise(resolve => { finish = resolve; });
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate: backend });
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    render(h(DesignProvider, { ...state, onDesignChange: vi.fn(), getDesignState: () => state }, h(MonitoringDialog, {
        c: getPalette('Charcoal'), t: en, simulator: 'monochromatic', onClose: vi.fn(),
    })));
    const button = (name: string) => screen.getByRole('button', { name });
    const words = en.monoSim;
    for (let i = 0; i < 3; i++) fireEvent.click(button(words.next));
    await waitFor(() => expect(button(words.autoLambda)).toHaveProperty('disabled', false));
    fireEvent.click(button(words.autoLambda));
    expect(button(words.next)).toHaveProperty('disabled', true);
    fireEvent.click(button(words.back));
    fireEvent.change(screen.getByRole('combobox', { name: words.quantity }), { target: { value: 'Ravg' } });
    fireEvent.click(button(words.next));
    await waitFor(() => expect(button(words.autoLambda)).toHaveProperty('disabled', false));
    expect(button(words.next)).toHaveProperty('disabled', false);

    await act(async () => finish([{ ...plan[0], lambda: 630 }]));
    expect(screen.queryByDisplayValue('630')).toBeNull();
    expect(backend.mock.calls.filter(([op]) => op === 'monitoringPlan')).toHaveLength(3);
});

it.each<Simulator>(['monochromatic', 'broadband'])('uses different seeds on successive %s starts', async simulator => {
    const evaluate = vi.fn(async (_operation: string, _args: { settings: { seed: number } }) => ({ layers: [] }));
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const { result } = renderHook(() => useSimulation());
    const settings = settingsFor(design, simulator);

    await act(async () => { await result.current.start(design, simulator, settings); });
    await act(async () => { await result.current.start(design, simulator, settings); });

    const runs = evaluate.mock.calls.filter(([op]) => op === 'monitoringRun');
    expect(runs).toHaveLength(2);
    expect(runs[0]?.[1].settings.seed).not.toBe(runs[1]?.[1].settings.seed);
    expect(result.current.result?.settings.seed).toBe(runs[1]?.[1].settings.seed);
});

it.each<Simulator>(['monochromatic', 'broadband'])('starts %s playback on Start and Restart and marks layer ends', async simulator => {
    const mono = simulator === 'monochromatic';
    const words = mono ? en.monoSim : en.bbmSim;
    const frontLayers = [100, 150, 125].map(thickness => ({ material: 'builtin:SiO2', thickness }));
    const stack = { ...design, frontLayers };
    const durations = [20, 30, 10];
    const layers: LayerResult[] = frontLayers.map(({ material, thickness }, index) => ({
        material, targetNm: thickness, actualNm: thickness, estimatedNm: thickness,
        cutSeconds: durations[index]!, durationSeconds: durations[index]!, rateNmPerSecond: thickness / durations[index]!,
        indexDelta: { dn: 0, dk: 0, inh: 0 }, strategy: null,
    }));
    const plan = layers.map(() => ({ lambda: 550, strategy: 'turning', order: 1, sigmaRelPct: 0 }));
    let finish!: (result: { layers: LayerResult[] }) => void;
    const evaluate = vi.fn(async (operation: string) => {
        if (operation === 'monitoringRun') return new Promise(resolve => { finish = resolve; });
        if (operation === 'monitoringPlan') return plan;
        if (operation === 'monitoringPreview') return { axis: [], nominal: [], measured: [], target: null };
        return [];
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const state = { designs: { [stack.id]: stack }, activeDesignId: stack.id };
    render(h(DesignProvider, { ...state, onDesignChange: vi.fn(), getDesignState: () => state }, h(MonitoringDialog, {
        c: getPalette('Charcoal'), t: en, simulator, onClose: vi.fn(),
    })));
    const button = (name: string) => screen.getByRole('button', { name });
    const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: words.timeAxis });

    for (let i = 0; i < (mono ? 5 : 4); i++) {
        await waitFor(() => expect(button(words.next)).toHaveProperty('disabled', false));
        fireEvent.click(button(words.next));
    }
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    fireEvent.click(button(words.start));
    expect(screen.queryByRole('slider')).toBeNull();
    await act(async () => finish({ layers }));
    expect(button(words.pause)).toBeTruthy();
    expect(slider().value).toBe('0');
    expect(slider().max).toBe('60');
    const ticks = slider().parentElement!.querySelector('.tfs-scrub-ticks')!.children;
    expect(Array.from(ticks, tick => tick.textContent)).toEqual(['', '1', '2', '3']);
    const percent = (index: number) => Number(/([\d.]+)%/.exec((ticks[index] as HTMLElement).style.left)?.[1]);
    expect(percent(1)).toBeCloseTo(100 * 10 / 60);
    expect(percent(2)).toBeCloseTo(100 * 40 / 60);

    await act(async () => vi.advanceTimersByTime(180));
    expect(Number(slider().value)).toBeCloseTo(1.8);
    fireEvent.change(slider(), { target: { value: '40' } });
    expect(button(words.play)).toBeTruthy();
    expect(screen.getByText(words.layerOf(3, 3))).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(180));
    expect(slider().value).toBe('40');

    fireEvent.click(button(words.restart));
    expect(screen.queryByRole('slider')).toBeNull();
    await act(async () => finish({ layers }));
    expect(button(words.pause)).toBeTruthy();
    expect(slider().value).toBe('0');
    await act(async () => vi.advanceTimersByTime(6200));
    expect(slider().value).toBe('60');
    expect(button(words.play)).toBeTruthy();
    fireEvent.click(button(words.next));
    fireEvent.click(button(words.back));
    expect(button(words.play)).toBeTruthy();
});

it.each<Simulator>(['broadband', 'monochromatic'])('changes the %s result axis without discarding the run', async simulator => {
    const mono = simulator === 'monochromatic';
    const words = mono ? en.monoSim : en.bbmSim;
    const spectrum = { lambda: [540, 550], series: [{ T: [0.72, 0.75], R: [0.72, 0.75] }] };
    const evaluate = vi.fn(async (op: string) => {
        switch (op) {
            case 'monitoringPlan':
                return [{ lambda: 550, strategy: 'turning', order: 1, sigmaRelPct: 0 }];
            case 'monitoringPreview':
                return { axis: spectrum.lambda, nominal: [0.72, 0.75], measured: [0.73, 0.74], target: null };
            case 'monitoringRun':
                return { layers: [{ material: 'builtin:SiO2', targetNm: 100, actualNm: 101, estimatedNm: 100,
                    durationSeconds: 100, indexDelta: { dn: 0, dk: 0, inh: 0 } }] };
            default:
                return [spectrum, spectrum];
        }
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    render(h(DesignProvider, { ...state, onDesignChange: vi.fn(), getDesignState: () => state }, h(MonitoringDialog, {
        c: getPalette('Charcoal'), t: en, simulator, onClose: vi.fn(),
    })));
    const button = (name: string) => screen.getByRole('button', { name });
    for (let i = 0; i < (mono ? 5 : 4); i++) {
        await waitFor(() => expect(button(words.next)).toHaveProperty('disabled', false));
        fireEvent.click(button(words.next));
    }
    fireEvent.click(button(words.start));
    await screen.findByRole('button', { name: words.restart });
    fireEvent.click(button(words.next));
    expect(screen.getByText(words.computing).classList.contains('tf-delayed-show')).toBe(true);

    const scale = () => within(screen.getByRole('group', { name: words.yAxisScale }));
    const yAxis = () => vi.mocked(drawChart).mock.lastCall?.[2].yAxis;
    expect(scale().getByRole('button', { name: words.fixed }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(yAxis()).toMatchObject({ min: 0, max: 100 }));
    fireEvent.click(scale().getByRole('button', { name: words.auto }));
    expect(yAxis()).toMatchObject({ min: 70, max: 80 });
    fireEvent.click(button(words.relErrors));
    fireEvent.click(button(words.spectralPerf));
    expect(scale().getByRole('button', { name: words.auto }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(button(words.back));
    expect(screen.getByRole('radio', { name: words.auto })).toHaveProperty('checked', true);
    fireEvent.click(button(words.next));
    await waitFor(() => expect(yAxis()).toMatchObject({ min: 70, max: 80 }));
    expect(evaluate.mock.calls.filter(([op]) => op === 'monitoringRun')).toHaveLength(1);
});
