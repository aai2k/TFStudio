import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { useWindowVisible, WindowVisibilityProvider } from '../windows/windowVisibility.js';
import { FloatFrame } from './FloatFrame.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Plot() {
    return h('span', { 'data-visible': useWindowVisible() }, 'Plot');
}

function frame(nativeWindowDrag: boolean, platform = 'linux', viewport = {}) {
    vi.stubGlobal('electronAPI', { nativeWindowDrag, platform });
    const startWindowDrag = vi.fn();
    const moveWindow = vi.fn();
    const dragAtPointer = vi.fn();
    const onWindowState = vi.fn();
    const props = {
        c: getPalette('Light'), t: en, toolId: 'optical-eval', title: 'Optical Evaluation',
        locale: 'en', win: { ...viewport, electronAPI: { startWindowDrag, moveWindow, dragAtPointer, onWindowState } } as unknown as Window,
        onDock: vi.fn(), onClose: vi.fn(), onDragOver: vi.fn(), onDrop: vi.fn(),
    };
    // A visible popup remains independent of a minimized main window.
    const { container, unmount } = render(h(WindowVisibilityProvider, { visible: false }, h(FloatFrame, props, h(Plot))));
    return { ...props, startWindowDrag, moveWindow, dragAtPointer, onWindowState, unmount, panel: container.firstElementChild as HTMLElement };
}

it('pauses the mounted plot only while minimized and tracks the restore icon independently', () => {
    const { onWindowState } = frame(false, 'win32');
    const plot = screen.getByText('Plot');
    const maximize = screen.getByTitle(en.docking.maximize);
    expect(onWindowState).toHaveBeenCalledOnce();
    const report = onWindowState.mock.calls[0]![0];
    act(() => report({ minimized: false, maximized: true }));
    expect(plot.dataset.visible).toBe('true');
    expect(maximize.querySelector('path')).not.toBeNull();
    act(() => report({ minimized: true, maximized: true }));
    expect(plot.dataset.visible).toBe('false');
    act(() => report({ minimized: false, maximized: false }));
    expect(screen.getByText('Plot')).toBe(plot);
    expect(plot.dataset.visible).toBe('true');
    expect(maximize.querySelector('path')).toBeNull();
    expect(onWindowState).toHaveBeenCalledOnce();
});

it.each([true, false])('draws a complete Linux frame with compositor drag set to %s', native => {
    const { panel } = frame(native);
    expect(panel.style.borderWidth).toBe('1px');
    expect(panel.style.borderStyle).toBe('solid');
});

it('keeps the existing native edge on Windows', () => {
    expect(frame(false, 'win32').panel.style.border).toBe('');
});

it('hands a Wayland title drag to the compositor and keeps Dock clickable', () => {
    const { startWindowDrag, moveWindow, onDragOver, onDrop, onDock } = frame(true);
    const strip = screen.getByTitle(en.docking.dragToMove);
    fireEvent.mouseDown(strip, { button: 2 });
    expect(startWindowDrag).not.toHaveBeenCalled();
    fireEvent.mouseDown(strip, { button: 0 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 60, clientY: 40 });
    fireEvent.mouseUp(document);
    expect(startWindowDrag).toHaveBeenCalledOnce();
    expect(moveWindow).not.toHaveBeenCalled();
    expect(onDragOver).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();

    const dock = screen.getByTitle(en.docking.dock);
    expect(dock.draggable).toBe(false);
    expect(dock.textContent).toBe('');
    expect(dock.querySelector('svg')).not.toBeNull();
    fireEvent.mouseDown(dock, { button: 0 });
    fireEvent.click(dock);
    expect(onDock).toHaveBeenCalledOnce();
    expect(startWindowDrag).toHaveBeenCalledOnce();
});

it('mounts a plot once the hidden popup receives its first real size and keeps it across later hides', () => {
    let report!: () => void;
    const disconnect = vi.fn();
    const root = document.createElement('div');
    const viewport = { innerWidth: 0, innerHeight: 0, document: { documentElement: root } };
    const observer = class {
        constructor(callback: () => void) { report = callback; }
        observe = vi.fn();
        disconnect = disconnect;
    };
    vi.stubGlobal('ResizeObserver', observer);
    const { win } = frame(true, 'linux', viewport);
    expect(screen.queryByText('Plot')).toBeNull();
    act(report);
    expect(screen.queryByText('Plot')).toBeNull();
    Object.assign(win, { innerWidth: 800, innerHeight: 600 });
    act(report);
    const plot = screen.getByText('Plot');
    expect(disconnect).toHaveBeenCalledOnce();
    Object.assign(win, { innerWidth: 0, innerHeight: 0 });
    act(report);
    expect(screen.getByText('Plot')).toBe(plot);
});

it.each(['blur', 'unmount'])('clears a positionable window drag on %s without docking', reason => {
    const { moveWindow, onDragOver, onDrop, unmount } = frame(false, 'win32');
    fireEvent.mouseDown(screen.getByTitle(en.docking.dragToDock), { button: 0 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 50, clientY: 55 });
    if (reason === 'blur') fireEvent.blur(window);
    else unmount();
    expect(onDrop.mock.calls).toEqual([[null]]);
    if (reason === 'blur') unmount();
    fireEvent.mouseMove(document, { buttons: 1, clientX: 60, clientY: 75 });
    fireEvent.mouseUp(document);
    expect(moveWindow).toHaveBeenCalledTimes(2);
    expect(onDragOver).toHaveBeenCalledOnce();
    expect(onDrop).toHaveBeenCalledOnce();
});

it('keeps X11 docking at the native pointer when WebKit reports a stale window origin', async () => {
    const { dragAtPointer, moveWindow, onDragOver, onDrop } = frame(false);
    const pointer = { x: 1240, y: 840 };
    let reply!: (point: typeof pointer) => void;
    dragAtPointer.mockResolvedValue(pointer)
        .mockResolvedValueOnce(pointer)
        .mockReturnValueOnce(new Promise(resolve => { reply = resolve; }));
    fireEvent.mouseDown(screen.getByTitle(en.docking.dragToDock), { button: 0, clientX: 185, clientY: 16 });
    const move = (screenX: number) => fireEvent.mouseMove(document, { buttons: 1, clientX: 975, screenX, screenY: 840 });
    await act(async () => {
        move(1240);
        move(450);
    });
    expect(dragAtPointer).toHaveBeenLastCalledWith({ x: 185, y: 16 });
    expect(moveWindow).not.toHaveBeenCalled();
    expect(onDragOver).toHaveBeenCalledExactlyOnceWith(pointer);
    await act(async () => { move(2030); });
    await act(async () => reply({ x: 450, y: 280 }));
    expect(onDragOver.mock.calls).toEqual([[pointer], [pointer]]);
    await act(async () => {
        move(450);
        fireEvent.keyDown(document, { key: 'Escape' });
        fireEvent.mouseUp(document, { screenX: 1240, screenY: 840 });
    });
    expect(onDragOver).toHaveBeenCalledTimes(2);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(null);
});

it('ends an X11 drag at release even if the last pointer reading arrives later', async () => {
    const { dragAtPointer, moveWindow, onDragOver, onDrop } = frame(false);
    dragAtPointer.mockResolvedValue({ x: 312, y: 170 });
    await act(async () => {
        fireEvent.mouseDown(screen.getByTitle(en.docking.dragToDock), { button: 0, clientX: 185, clientY: 16 });
        fireEvent.mouseMove(document, { buttons: 1, clientX: 975, screenX: 1406, screenY: 355 });
        fireEvent.mouseUp(document, { screenX: 724, screenY: 300 });
    });
    expect(moveWindow).toHaveBeenCalledExactlyOnceWith({ x: 539, y: 284 });
    expect(onDrop).toHaveBeenCalledExactlyOnceWith({ x: 724, y: 300 });
    expect(onDragOver).not.toHaveBeenCalled();
});

it.each(['win32', 'darwin'])('moves a positionable %s window and offers it to the layout on drop', platform => {
    const { startWindowDrag, moveWindow, onDragOver, onDrop } = frame(false, platform);
    fireEvent.mouseDown(screen.getByTitle(en.docking.dragToDock), { button: 0, clientX: 10, clientY: 15 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 50, clientY: 55, screenX: 300, screenY: 200 });
    fireEvent.mouseUp(document, { screenX: 340, screenY: 240 });

    expect(startWindowDrag).not.toHaveBeenCalled();
    expect(moveWindow.mock.calls).toEqual([[{ x: 290, y: 185 }], [{ end: true }]]);
    expect(onDragOver).toHaveBeenCalledWith({ x: 300, y: 200 });
    expect(onDrop).toHaveBeenCalledWith({ x: 340, y: 240 });
});
