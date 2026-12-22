import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { FloatFrame } from './FloatFrame.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function frame(nativeWindowDrag: boolean, platform = 'linux', viewport = {}) {
    vi.stubGlobal('electronAPI', { nativeWindowDrag, platform });
    const startWindowDrag = vi.fn();
    const moveWindow = vi.fn();
    const props = {
        c: getPalette('Light'), t: en, toolId: 'optical-eval', title: 'Optical Evaluation',
        locale: 'en', win: { ...viewport, electronAPI: { startWindowDrag, moveWindow } } as unknown as Window,
        onDock: vi.fn(), onClose: vi.fn(), onDragOver: vi.fn(), onDrop: vi.fn(),
    };
    const { container } = render(h(FloatFrame, props, h('span', null, 'Plot')));
    return { ...props, startWindowDrag, moveWindow, panel: container.firstElementChild as HTMLElement };
}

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

it.each(['linux', 'win32', 'darwin'])('moves a positionable %s window and offers it to the layout on drop', platform => {
    const { startWindowDrag, moveWindow, onDragOver, onDrop } = frame(false, platform);
    fireEvent.mouseDown(screen.getByTitle(en.docking.dragToDock), { button: 0, clientX: 10, clientY: 15 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 50, clientY: 55, screenX: 300, screenY: 200 });
    fireEvent.mouseUp(document, { screenX: 340, screenY: 240 });

    expect(startWindowDrag).not.toHaveBeenCalled();
    expect(moveWindow.mock.calls).toEqual([[{ x: 290, y: 185 }], [{ end: true }]]);
    expect(onDragOver).toHaveBeenCalledWith({ x: 300, y: 200 });
    expect(onDrop).toHaveBeenCalledWith({ x: 340, y: 240 });
});
