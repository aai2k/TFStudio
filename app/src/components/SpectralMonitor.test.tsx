import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DesignProvider } from '../state/DesignContext.js';
import { makeDefaultDesign } from '../utils/io/newDesign.js';
import { getPalette } from '../constants/colorPalettes.js';
import en from '../constants/locales/en.js';
import { SpectralMonitor } from './SpectralMonitor.js';

const storage = 'tfstudio-monitors-v1';
const w = en.statusMonitors;
const point = { id: 'a', qty: 'T', type: 'point', pol: 'avg', lambda: 550 };
const band = { id: 'b', qty: 'R', type: 'avg', pol: 's', lambdaStart: 400, lambdaEnd: 700 };

function openMonitors() {
    localStorage.setItem(storage, JSON.stringify([point, band]));
    const design = makeDefaultDesign('Mirror');
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    const analysisEvaluate = vi.fn(async () => [45, 80]);
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    render(<DesignProvider {...state} getDesignState={() => state} onDesignChange={vi.fn()}>
        <SpectralMonitor c={getPalette('Light')} t={en} />
    </DesignProvider>);
    return analysisEvaluate;
}

afterEach(() => {
    cleanup();
    localStorage.removeItem(storage);
    vi.unstubAllGlobals();
});

it('clears the previous reading immediately when the second design is still computing', async () => {
    localStorage.setItem(storage, JSON.stringify([point]));
    const first = makeDefaultDesign('Mirror');
    const second = makeDefaultDesign('Filter');
    const designs = { [first.id]: first, [second.id]: second };
    const analysisEvaluate = vi.fn(async () => [45]);
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    const view = (activeDesignId: string) => <DesignProvider designs={designs} activeDesignId={activeDesignId}
        getDesignState={() => ({ designs, activeDesignId })} onDesignChange={vi.fn()}>
        <SpectralMonitor c={getPalette('Light')} t={en} />
    </DesignProvider>;
    const { rerender } = render(view(first.id));
    await screen.findByText('45.000%');
    analysisEvaluate.mockImplementation(() => new Promise(() => {}));
    rerender(view(second.id));
    expect(screen.queryByText('45.000%')).toBeNull();
});

it('shows the oblique angle, feature direction and fractional level on a width monitor', async () => {
    localStorage.setItem(storage, JSON.stringify([{ ...band, type: 'fwhm', aoi: 45, direction: 'min', level: 0.001 }]));
    const design = makeDefaultDesign('Mirror');
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    vi.stubGlobal('electronAPI', { analysisEvaluate: async () => [50] });
    render(<DesignProvider {...state} getDesignState={() => state} onDesignChange={vi.fn()}>
        <SpectralMonitor c={getPalette('Light')} t={en} />
    </DesignProvider>);
    expect(await screen.findByText(/notch @0\.1% .*@45°/)).toBeTruthy();
});

it('requires a new preset after editing a different monitor type', async () => {
    openMonitors();
    await screen.findByText('45.000%');
    fireEvent.click(screen.getByTitle(w.addMonitor));
    const picker = screen.getByRole('combobox', { name: w.type });
    fireEvent.change(picker, { target: { value: 'integral' } });
    const preset = screen.getByRole<HTMLSelectElement>('combobox', { name: w.preset });
    fireEvent.change(preset, { target: { value: preset.options[1]!.value } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: w.add }).disabled).toBe(false);
    fireEvent.change(picker, { target: { value: 'avg' } });
    fireEvent.change(picker, { target: { value: 'integral' } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: w.add }).disabled).toBe(true);
});

it('keeps readings selectable and reorders only with the grip, including to the last position', async () => {
    const evaluate = openMonitors();
    const reading = await screen.findByText('45.000%');
    evaluate.mockImplementationOnce(() => new Promise(() => {}));
    expect(reading.closest('[draggable=true]')).toBeNull();
    expect(reading.parentElement?.style.userSelect).toBe('text');
    fireEvent.click(reading);
    expect(screen.queryByRole('combobox')).toBeNull();
    const [first, second] = screen.getAllByTitle(w.dragTip);
    const transfer = new Map<string, string>();
    const dataTransfer = {
        setData: (key: string, value: string) => transfer.set(key, value),
        getData: (key: string) => transfer.get(key), get types() { return [...transfer.keys()]; },
    };
    fireEvent.dragStart(first!, { dataTransfer });
    fireEvent.dragOver(second!, { dataTransfer });
    fireEvent.drop(second!, { dataTransfer });
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([band, point]);
    expect(screen.getAllByTitle(w.dragTip)[0]!.parentElement!.textContent).toContain('80.000%');
});

it('opens each monitor with its own fields even when switching directly between pencils', async () => {
    openMonitors();
    await screen.findByText('45.000%');
    const [first, second] = screen.getAllByTitle(w.editTip);
    fireEvent.click(first!);
    expect(screen.getByDisplayValue('550')).toBeTruthy();
    fireEvent.click(second!);
    const start = screen.getByDisplayValue('400');
    fireEvent.change(start, { target: { value: '470' } });
    fireEvent.blur(start);
    fireEvent.click(within(screen.getByRole('group', { name: w.polarization })).getByText('p'));
    fireEvent.click(screen.getByText(w.save));
    expect(JSON.parse(localStorage.getItem(storage)!)).toMatchObject([point, { ...band, lambdaStart: 470, pol: 'p' }]);
});

it('supports a feature monitor and a design fact with the grouped type selector', async () => {
    openMonitors();
    await screen.findByText('45.000%');
    fireEvent.click(screen.getByTitle(w.addMonitor));
    const picker = screen.getByRole('combobox', { name: w.type });
    fireEvent.change(picker, { target: { value: 'fwhm' } });
    expect(screen.getByDisplayValue('50')).toBeTruthy();
    fireEvent.change(picker, { target: { value: 'fact:layerCount' } });
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByText(w.add));
    expect(JSON.parse(localStorage.getItem(storage)!)[2]).toMatchObject({ type: 'fact', fact: 'layerCount' });
});
