import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { BandWindow } from './BandWindow.js';

afterEach(() => {
    cleanup();
    document.querySelectorAll('iframe').forEach(frame => frame.remove());
    vi.unstubAllGlobals();
});

function panel(visible = true) {
    return <WindowVisibilityProvider visible={visible}>
        <BandWindow open title="Measure" settingsLabel="Fields" closeLabel="Close" settings={false}
            close={vi.fn()} toggleSettings={vi.fn()}>Readings</BandWindow>
    </WindowVisibilityProvider>;
}

it('keeps the same desktop readout across tab changes and closes it with its plot', async () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const api = { windowReady: vi.fn(), windowControl: vi.fn(), startWindowDrag: vi.fn(), fitMeasure: vi.fn() };
    let fit!: () => void;
    const disconnect = vi.fn();
    const child = Object.assign(frame.contentWindow!, {
        electronAPI: api, close: vi.fn(),
        ResizeObserver: class {
            constructor(callback: () => void) { fit = callback; }
            observe() {}
            disconnect = disconnect;
        },
    });
    const openMeasureWindow = vi.fn(() => child);
    vi.stubGlobal('electronAPI', { openMeasureWindow });
    const view = render(panel());
    expect(openMeasureWindow).toHaveBeenCalledWith(window, expect.stringContaining('width=258'));
    const readout = child.document.querySelector<HTMLElement>('.oe-band-window')!;
    expect(readout.textContent).toContain('Readings');
    expect(view.container.querySelector('.oe-band-window')).toBeNull();
    Object.defineProperty(readout, 'offsetHeight', { get: () => 231 });
    fit();
    expect(api.fitMeasure).toHaveBeenCalledWith(258, 231);
    fireEvent.mouseDown(readout.querySelector('.oe-band-title span')!, { button: 0 });
    expect(api.startWindowDrag).toHaveBeenCalledOnce();
    view.rerender(panel(false));
    expect(api.windowControl).toHaveBeenCalledWith('hide');
    view.rerender(panel());
    await waitFor(() => expect(api.windowReady).toHaveBeenCalled());
    expect(openMeasureWindow).toHaveBeenCalledOnce();
    expect(child.document.querySelector('.oe-band-window')).toBe(readout);
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(api.windowControl).toHaveBeenLastCalledWith('close');
});

it('keeps the readout usable outside the plot if desktop windows are unavailable', () => {
    vi.stubGlobal('electronAPI', { openMeasureWindow: () => null });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const { container } = render(panel());
    const readout = container.querySelector<HTMLElement>('.oe-band-window')!;
    fireEvent.mouseDown(readout.querySelector('.oe-band-title span')!, { button: 0, clientX: 16, clientY: 48 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 250, clientY: 200 });
    fireEvent.mouseUp(document);
    expect(readout.style.left).toBe('240px');
    expect(readout.style.top).toBe('190px');
});
