import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { MonitoringDialog } from './MonitoringDialog.js';
import { settingsFor, type Simulator } from './model.js';
import { useSimulation } from './useSimulation.js';

vi.mock('./MonitorPlot.js', () => ({ MonitorPlot: () => null }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const design = { ...makeDefaultDesign('Monitoring'), frontLayers: [{ material: 'builtin:SiO2', thickness: 100 }] };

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
