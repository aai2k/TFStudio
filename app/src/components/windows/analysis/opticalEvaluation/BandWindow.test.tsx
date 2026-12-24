import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AppShortcut, useAppCommands } from '../../../../hooks/useAppCommands.js';
import { appShortcutFor } from '../../../../utils/misc/appShortcuts.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { BandWindow } from './BandWindow.js';

afterEach(() => {
    cleanup();
    document.querySelectorAll('iframe').forEach(frame => frame.remove());
    vi.unstubAllGlobals();
});

function panel(visible = true, open = true, close = vi.fn()) {
    return <WindowVisibilityProvider visible={visible}>
        <BandWindow open={open} title="Measure" settingsLabel="Fields" closeLabel="Close" settings={false}
            close={close} toggleSettings={vi.fn()}>Readings<input /></BandWindow>
    </WindowVisibilityProvider>;
}

function nativeWindow(platform = 'linux', nativeWindowDrag = false) {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const stopClose = vi.fn(), stopHeight = vi.fn();
    const api = {
        windowReady: vi.fn(), windowControl: vi.fn(), startWindowDrag: vi.fn(), fitMeasure: vi.fn(),
        onNativeClose: vi.fn((_close: () => void) => stopClose),
        onWorkHeight: vi.fn((_resize: (height: number) => void) => stopHeight),
    };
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
    vi.stubGlobal('electronAPI', { openMeasureWindow, platform, nativeWindowDrag, nativeWindows: true });
    return { child, api, openMeasureWindow, fit: () => fit(), disconnect, stopClose, stopHeight };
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
    vi.stubGlobal('screenX', -2560);
    vi.stubGlobal('screenY', 112);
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

it('forgets a panel destroyed by the desktop and can reopen it', () => {
    const { api, child, openMeasureWindow, stopClose, stopHeight } = nativeWindow();
    const close = vi.fn();
    const view = render(panel(true, true, close));
    act(() => {
        api.onNativeClose.mock.calls[0]![0]();
        fireEvent(child, new Event('beforeunload'));
        view.rerender(panel(true, false, close));
    });
    expect(close).toHaveBeenCalledOnce();
    expect(stopClose).toHaveBeenCalledOnce();
    expect(stopHeight).toHaveBeenCalledOnce();
    view.rerender(panel(true, true, close));
    expect(openMeasureWindow).toHaveBeenCalledTimes(2);
});

it('limits expanded results on a shorter display without a viewport resize', () => {
    const { api, child } = nativeWindow();
    render(panel());
    const readout = child.document.querySelector<HTMLElement>('.oe-band-window')!;
    api.onWorkHeight.mock.calls[0]![0](720);
    expect(readout.style.maxHeight).toBe('708px');
    api.onWorkHeight.mock.calls[0]![0](1050);
    expect(readout.style.maxHeight).toBe('1038px');
});

it('keeps Save available in the child document and leaves text undo to the field', () => {
    const { child } = nativeWindow();
    const shortcut = vi.fn(appShortcutFor);
    render(<AppShortcut.Provider value={shortcut}>{panel()}</AppShortcut.Provider>);
    const input = child.document.querySelector('input')!;
    fireEvent.keyDown(input, { key: 's', ctrlKey: true });
    fireEvent.keyDown(input, { key: 's', metaKey: true });
    expect(fireEvent.keyDown(input, { key: 'z', ctrlKey: true })).toBe(true);
    expect(shortcut.mock.results.map(call => call.value)).toEqual(['save', 'save', null]);
});

it('toggles fullscreen in the document that received F11', () => {
    const { child } = nativeWindow();
    const { result } = renderHook(() => useAppCommands({} as Parameters<typeof useAppCommands>[0]));
    render(<AppShortcut.Provider value={result.current.onShortcut}>{panel()}</AppShortcut.Provider>);
    const root = child.document.documentElement;
    root.requestFullscreen = vi.fn().mockResolvedValue(undefined);
    child.document.exitFullscreen = vi.fn().mockResolvedValue(undefined);
    fireEvent.keyDown(child.document.body, { key: 'F11' });
    expect(root.requestFullscreen).toHaveBeenCalledOnce();
    Object.defineProperty(child.document, 'fullscreenElement', { value: root });
    fireEvent.keyDown(child.document.body, { key: 'F11' });
    expect(child.document.exitFullscreen).toHaveBeenCalledOnce();
});

it('blocks browser Find in a detached Measure field without undoing a design edit', () => {
    const { child } = nativeWindow();
    const shortcut = vi.fn(appShortcutFor);
    render(<AppShortcut.Provider value={shortcut}>{panel()}</AppShortcut.Provider>);
    const input = child.document.querySelector('input')!;
    for (const chord of [
        { key: 'F3' }, { key: 'F3', ctrlKey: true }, { key: 'F3', shiftKey: true },
        { key: 'f', ctrlKey: true }, { key: 'а', code: 'KeyF', ctrlKey: true }, { key: 'f', metaKey: true },
    ]) {
        expect(fireEvent.keyDown(input, chord)).toBe(false);
        expect(shortcut).toHaveLastReturnedWith(null);
    }
    expect(fireEvent.keyDown(input, { key: 'f', ctrlKey: true, altKey: true })).toBe(true);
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
    const { container, rerender } = render(panel());
    const readout = container.querySelector<HTMLElement>('.oe-band-window')!;
    fireEvent.mouseDown(readout.querySelector('.oe-band-title span')!, { button: 0, clientX: 16, clientY: 48 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 250, clientY: 200 });
    fireEvent.mouseUp(document);
    expect(readout.style.left).toBe('240px');
    expect(readout.style.top).toBe('190px');
    rerender(panel(true, false));
    rerender(panel());
    expect(container.querySelector<HTMLElement>('.oe-band-window')!.style.left).toBe('240px');
});
