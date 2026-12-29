import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { createElement as h, StrictMode, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { FloatWindows } from './FloatWindows.js';
import { makeGroup, tabsIn, type DockNode } from './treeUtils.js';
import { useFloatWindows } from './useFloatWindows.js';

vi.mock('./ToolContent.js', () => ({ FloatToolHost: () => null }));
vi.mock('./windowRegistry.js', () => ({ helpAnchorFor: () => null }));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const appearance = {
    c: getPalette('Light'), theme: 'Light', t: en, locale: 'en', ribbonStyle: 'classic', missingMaterialIds: [],
};
const tab = { id: 'tool-1', title: 'Optical Evaluation', toolId: 'optical-eval' };

function openTool(width = 720) {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const stop = vi.fn();
    const win = Object.assign(frame.contentWindow!, {
        close: () => frame.remove(),
        electronAPI: { onWindowState: () => stop, windowReady: vi.fn() },
    });
    vi.spyOn(window, 'open').mockReturnValue(win);
    const float = {
        ...tab,
        bounds: { left: 10, top: 20, width, height: 520 },
    };
    const windows = new Map<string, Window>();
    const onDrop = vi.fn();
    const draw = (floats: typeof float[]) => h(FloatWindows, {
        ...appearance, onPreview: vi.fn(), tree: null, lastGroupRef: { current: null }, floats, floatWinsRef: { current: windows },
        onDock: vi.fn(), onClose: vi.fn(), onDragOver: vi.fn(), onDrop,
    });
    const view = render(draw([float]));
    return { unmount: view.unmount, windows, win, stop, onDrop, replaceLayout: () => view.rerender(draw([])) };
}

it('fits a tool torn out of a compressed pane back inside the work area', () => {
    vi.stubGlobal('screen', { availWidth: 1200, availHeight: 800 });
    const { result } = renderHook(() => useFloatWindows({
        setTree: vi.fn(), placeTab: vi.fn(), lastGroupRef: { current: null }, setDragActive: vi.fn(), setForcedZone: vi.fn(),
    }));
    act(() => result.current.tearOff(tab, { x: 1190, y: 790 }, { width: 280, height: 190 }));
    expect(result.current.floats[0]!.bounds).toEqual({ left: 780, top: 460, width: 420, height: 340 });
});

it('passes the plot minimum to its own window, limited by the work area', () => {
    vi.stubGlobal('screen', { availWidth: 390, availHeight: 650 });
    const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    const { win } = openTool(390);
    request.mock.calls[0]![0](0);
    request.mock.calls[1]![0](16);
    expect(win.electronAPI.windowReady).toHaveBeenCalledWith(
        { width: 390, height: 520 }, { width: 390, height: 340 }, { x: 10, y: 20 },
    );
});

it.each(['mouseup', 'blur', 'released mouse', 'Escape'])('fades only the overlapping Windows tool until %s', exit => {
    vi.stubGlobal('electronAPI', { platform: 'win32' });
    vi.stubGlobal('screenX', -800);
    vi.stubGlobal('screenY', 120);
    const { win, onDrop } = openTool();
    Object.assign(win, { innerWidth: 400, innerHeight: 300 });
    const doc = win.document;
    const strip = doc.querySelector<HTMLElement>(`[title="${en.docking.dragToDock}"]`)!;
    const faded = () => doc.body.classList.contains('tf-dock-preview');
    const move = (screenX: number) => fireEvent.mouseMove(doc, { buttons: 1, clientX: 60, screenX, screenY: 210 });
    fireEvent.mouseDown(strip, { button: 0, clientX: 20, clientY: 10 });
    fireEvent.mouseMove(doc, { buttons: 1, clientX: 22, clientY: 10, screenX: -600, screenY: 210 });
    expect(faded()).toBe(false);
    // The title grip is outside the workspace but the tool still overlaps it.
    move(-1000);
    expect(faded()).toBe(true);
    expect(document.body.classList.contains('tf-dock-preview')).toBe(false);
    move(-1180);
    expect(faded()).toBe(false);
    move(-650);
    expect(faded()).toBe(true);
    if (exit === 'Escape' || exit === 'blur') {
        if (exit === 'blur') fireEvent.blur(win);
        else expect(fireEvent.keyDown(doc.body, { key: 'Escape' })).toBe(false);
        expect(faded()).toBe(false);
        fireEvent.mouseUp(doc, { screenX: -650, screenY: 210 });
        expect(onDrop.mock.calls).toEqual([[tab.id, null]]);
    } else if (exit === 'mouseup') fireEvent.mouseUp(doc);
    else fireEvent.mouseMove(doc, { buttons: 0 });
    expect(faded()).toBe(false);
    expect(fireEvent.keyDown(doc.body, { key: 'Escape' })).toBe(true);
});

it.each([true, false])('uses the X11 pointer for placement with transparency %s', async transparentTools => {
    vi.stubGlobal('electronAPI', { platform: 'linux', transparentTools });
    const { win } = openTool();
    const doc = win.document;
    const strip = doc.querySelector<HTMLElement>(`[title="${en.docking.dragToDock}"]`)!;
    Object.assign(win.electronAPI, { dragAtPointer: async () => ({ x: 120, y: 80 }) });
    fireEvent.mouseDown(strip, { button: 0, clientX: 20, clientY: 10 });
    await act(async () => { fireEvent.mouseMove(doc, { buttons: 1, clientX: 60, screenX: 3000 }); });
    expect(doc.body.classList.contains('tf-dock-preview')).toBe(transparentTools);
    fireEvent.keyDown(doc, { key: 'Escape' });
    expect(doc.body.classList.contains('tf-dock-preview')).toBe(false);
});

it('fades the native Mac window once per crossing and restores it on Escape', () => {
    vi.stubGlobal('electronAPI', { platform: 'darwin' });
    const { win } = openTool();
    const control = vi.fn();
    Object.assign(win.electronAPI, { windowControl: control });
    const doc = win.document;
    const strip = doc.querySelector<HTMLElement>(`[title="${en.docking.dragToDock}"]`)!;
    fireEvent.mouseDown(strip, { button: 0, clientX: 20, clientY: 10 });
    for (const screenX of [250, 300, 2400, 320]) {
        fireEvent.mouseMove(doc, { buttons: 1, clientX: 60, screenX, screenY: 210 });
    }
    fireEvent.keyDown(doc.body, { key: 'Escape' });
    expect(control.mock.calls.flat()).toEqual(['fade', 'unfade', 'fade', 'unfade']);
});

it('drops the native window reference when a layout replaces the floating tools', () => {
    const { windows, win, replaceLayout } = openTool();
    expect(windows.get('tool-1')).toBe(win);
    replaceLayout();
    expect(windows.has('tool-1')).toBe(false);
});

it('unsubscribes from native window state when the tool goes away', () => {
    const { unmount, stop } = openTool();
    unmount();
    expect(stop).toHaveBeenCalledOnce();
});

it('returns the original tab to the layout if the host denies its window', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const onClose = vi.fn();
    function Layout() {
        const [tree, setTree] = useState<DockNode | null>(() => makeGroup([tab]));
        const { tearOff, floats, floatWinsRef, dockFloat } = useFloatWindows({
            setTree, placeTab: vi.fn(), lastGroupRef: { current: null }, setDragActive: vi.fn(), setForcedZone: vi.fn(),
        });
        return h('div', null,
            h('button', { onClick: () => tearOff(tab, { x: 30, y: 40 }) }, 'Detach'),
            h('output', null, tabsIn(tree).map(t => t.id).join(',')),
            h(FloatWindows, { ...appearance, onPreview: vi.fn(), tree, lastGroupRef: { current: null }, floats, floatWinsRef, onDock: dockFloat, onClose, onDragOver: vi.fn(), onDrop: vi.fn() }));
    }
    const view = render(h(StrictMode, null, h(Layout)));
    fireEvent.click(view.getByText('Detach'));
    expect(window.open).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(view.getByRole('status').textContent).toBe(tab.id);
});
