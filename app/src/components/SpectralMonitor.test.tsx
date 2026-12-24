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

it('keeps the delayed cone status after the readings and the add button', async () => {
    localStorage.setItem(storage, JSON.stringify([point]));
    const design = { ...makeDefaultDesign(), cone: { enabled: true, halfAngleDeg: 5 } };
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    vi.stubGlobal('electronAPI', { analysisEvaluate: async () => [45] });
    render(<DesignProvider {...state} getDesignState={() => state} onDesignChange={vi.fn()}>
        <SpectralMonitor c={getPalette('Light')} t={en} />
    </DesignProvider>);
    const status = screen.getByText(en.analysisEvaluation.computing);
    expect(status.classList.contains('tf-delayed-show')).toBe(true);
    expect(status.previousElementSibling).toBe(screen.getByTitle(w.addMonitor));
    await screen.findByText('45.000%');
    expect(status.isConnected).toBe(false);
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

it('keeps the monitor type picker and its options free of tooltips', async () => {
    openMonitors();
    await screen.findByText('45.000%');
    fireEvent.click(screen.getByTitle(w.addMonitor));
    const picker = screen.getByRole<HTMLSelectElement>('combobox', { name: w.type });
    expect(picker.closest('[title]')).toBeNull();
    expect(picker.querySelector('[title]')).toBeNull();
    fireEvent.change(picker, { target: { value: 'GDDFLAT' } });
    expect(picker.selectedOptions[0]?.textContent).toBe(w.types.GDDFLAT);
    expect(picker.title).toBe('');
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

function monitorDrag() {
    const [first, second] = screen.getAllByTitle(w.dragTip);
    const row = first!.parentElement!.parentElement!;
    row.getBoundingClientRect = () => new DOMRect(0, 100, 600, 26);
    first!.parentElement!.getBoundingClientRect = () => new DOMRect(100, 103, 180, 20);
    second!.parentElement!.getBoundingClientRect = () => new DOMRect(286, 103, 180, 20);
    const pointer = { button: 0, pointerId: 7, clientY: 113 };
    const start = (grip: HTMLElement, clientX: number) => {
        grip.setPointerCapture = vi.fn();
        fireEvent.pointerDown(grip, { ...pointer, clientX });
        expect(grip.setPointerCapture).toHaveBeenCalledWith(pointer.pointerId);
    };
    return { first: first!, second: second!, row, start, pointer };
}

it('keeps readings selectable and accepts a grip release past the last monitor', async () => {
    const evaluate = openMonitors();
    const reading = await screen.findByText('45.000%');
    evaluate.mockImplementationOnce(() => new Promise(() => {}));
    expect(reading.closest('[draggable=true]')).toBeNull();
    expect(reading.parentElement?.classList.contains('tf-copyable')).toBe(true);
    fireEvent.click(reading);
    expect(screen.queryByRole('combobox')).toBeNull();
    const { first, start, pointer } = monitorDrag();
    start(first, 111);
    fireEvent.pointerMove(first, { ...pointer, clientX: 360 });
    fireEvent.pointerUp(first, { ...pointer, clientX: 521 });
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([band, point]);
    expect(screen.getAllByTitle(w.dragTip)[0]!.parentElement!.textContent).toContain('80.000%');
});

it('moves a monitor left and abandons cancelled or unrelated drags', async () => {
    openMonitors();
    await screen.findByText('45.000%');
    const { second, start, pointer } = monitorDrag();
    start(second, 297);
    fireEvent.pointerMove(second, { ...pointer, clientX: 160 });
    fireEvent.pointerCancel(second, pointer);
    fireEvent.pointerUp(second, { ...pointer, clientX: 160 });
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([point, band]);
    start(second, 297);
    fireEvent.pointerUp(second, { ...pointer, clientX: 160, pointerId: 8 });
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([point, band]);
    fireEvent.pointerUp(second, { ...pointer, clientX: 160 });
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([band, point]);
});

it('fits the readings and add button in the compact monitor row', async () => {
    openMonitors();
    await screen.findByText('45.000%');
    const { first } = monitorDrag();
    expect(first.parentElement!.style.height).toBe('20px');
    const add = screen.getByTitle(w.addMonitor);
    expect([add.style.width, add.style.height]).toEqual(['18px', '18px']);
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
