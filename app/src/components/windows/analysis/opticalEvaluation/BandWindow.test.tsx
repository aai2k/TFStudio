import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { BandWindow } from './BandWindow.js';

afterEach(() => {
    cleanup();
    document.querySelectorAll('iframe').forEach(frame => frame.remove());
    vi.unstubAllGlobals();
});

function panel(visible = true, open = true) {
    return <WindowVisibilityProvider visible={visible}>
        <BandWindow open={open} title="Measure" settingsLabel="Fields" closeLabel="Close" settings={false}
            close={vi.fn()} toggleSettings={vi.fn()}>Readings</BandWindow>
    </WindowVisibilityProvider>;
}

function nativeWindow(platform = 'linux', nativeWindowDrag = false) {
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
    vi.stubGlobal('electronAPI', { openMeasureWindow, platform, nativeWindowDrag });
    return { child, api, openMeasureWindow, fit: () => fit(), disconnect };
}

it('keeps the same desktop readout across tab changes and closes it with its plot', () => {
    const { child, api, openMeasureWindow, fit, disconnect } = nativeWindow();
    const view = render(panel());
    expect(openMeasureWindow).toHaveBeenCalledWith(window, expect.stringContaining('width=258'));
    const readout = child.document.querySelector<HTMLElement>('.oe-band-window')!;
    expect(readout.textContent).toContain('Readings');
    expect(view.container.querySelector('.oe-band-window')).toBeNull();
    Object.defineProperty(readout, 'offsetHeight', { get: () => 231 });
    fit();
    expect(api.fitMeasure).toHaveBeenCalledWith(258, 231, expect.any(Object));
    fireEvent.mouseDown(readout.querySelector('.oe-band-title span')!, { button: 0 });
    expect(api.startWindowDrag).toHaveBeenCalledOnce();
    view.rerender(panel(false));
    expect(api.windowControl).toHaveBeenCalledWith('hide');
    view.rerender(panel());
    expect(api.windowReady).toHaveBeenCalledTimes(2);
    expect(openMeasureWindow).toHaveBeenCalledOnce();
    expect(child.document.querySelector('.oe-band-window')).toBe(readout);
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(api.windowControl).toHaveBeenLastCalledWith('close');
});

it('prepares WebView2 while idle, sizes before showing and reuses the dragged window', () => {
    const { child, api, openMeasureWindow, fit } = nativeWindow('win32');
    const idle = vi.fn().mockReturnValue(7);
    vi.stubGlobal('requestIdleCallback', idle);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const view = render(panel(true, false));
    expect(openMeasureWindow).not.toHaveBeenCalled();
    act(() => idle.mock.calls[0]![0]());
    expect(openMeasureWindow).toHaveBeenCalledOnce();
    expect(api.windowReady).not.toHaveBeenCalled();
    expect(api.fitMeasure).not.toHaveBeenCalled();
    const proto = Object.getPrototypeOf(child.document.createElement('section'));
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get: () => 275 });
    vi.spyOn(view.container, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 30, 700, 500));
    view.rerender(panel());
    expect(api.fitMeasure).toHaveBeenCalledWith(258, 275, { x: 446, y: 68 });
    expect(api.fitMeasure).toHaveBeenCalledBefore(api.windowReady);
    fit();
    expect(api.fitMeasure).toHaveBeenCalledOnce();
    view.rerender(panel(true, false));
    expect(api.windowControl).toHaveBeenLastCalledWith('hide');
    view.rerender(panel());
    expect(api.fitMeasure).toHaveBeenLastCalledWith(258, 275, undefined);
    expect(api.windowReady).toHaveBeenCalledTimes(2);
    expect(openMeasureWindow).toHaveBeenCalledOnce();
    view.rerender(panel(false, false));
    expect(api.windowControl).toHaveBeenLastCalledWith('close');
});

it('keeps the window hidden until the stylesheet for the first layout has loaded', async () => {
    const { api, child } = nativeWindow();
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = '/readout.css';
    document.head.appendChild(sheet);
    try {
        render(panel());
        expect(api.windowReady).not.toHaveBeenCalled();
        const copy = child.document.head.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')!;
        await act(async () => { fireEvent.load(copy); });
        expect(api.windowReady).toHaveBeenCalledOnce();
    } finally {
        sheet.remove();
    }
});

it('waits for the click on WebKit and leaves placement to the Wayland compositor', () => {
    const { child, api, openMeasureWindow, fit } = nativeWindow('linux', true);
    vi.stubGlobal('requestIdleCallback', vi.fn());
    const view = render(panel(true, false));
    expect(window.requestIdleCallback).not.toHaveBeenCalled();
    expect(openMeasureWindow).not.toHaveBeenCalled();
    view.rerender(panel());
    const readout = child.document.querySelector('.oe-band-window')!;
    Object.defineProperty(readout, 'offsetHeight', { get: () => 263 });
    fit();
    expect(api.fitMeasure).toHaveBeenCalledWith(258, 263, undefined);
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
