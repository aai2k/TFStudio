import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { followNativeDrag } from './waylandDrag.js';
import type { DragGeometry } from '../../backend/floatWindows.ts';

const main = { x: -120, y: 80, width: 1250, height: 1000 };
const moved = { x: 130, y: 205, width: 600, height: 450 };

function gesture() {
    vi.useFakeTimers();
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
    const frame = document.createElement('iframe');
    const target = document.createElement('div');
    target.dataset.dockzone = 'center';
    document.body.append(frame, target);
    const win = frame.contentWindow!;
    Object.assign(win, { innerWidth: 400, innerHeight: 300 });
    const read = vi.fn<(start: boolean) => Promise<DragGeometry | null>>().mockResolvedValue({ main, tool: moved });
    const over = vi.fn();
    const drop = vi.fn();
    const start = () => followNativeDrag(win, { x: 50, y: 10 }, read, over, drop);
    return { start, read, win, over, drop };
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

it('tracks the grab across differently scaled frames and uses the final frame on release', async () => {
    const { start, read, win, over, drop } = gesture();
    start();
    await vi.advanceTimersByTimeAsync(60);
    expect(over).toHaveBeenCalledWith({ x: 260, y: 112 });
    // Only the main window should paint targets. A copy carried by the
    // moving window would slide between compositor position updates.
    expect(document.querySelector('[data-dockzone]')).not.toBeNull();
    expect(win.document.querySelector('[data-dockzone]')).toBeNull();
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(true);
    fireEvent.mouseMove(win, { buttons: 1 });
    expect(drop).not.toHaveBeenCalled();
    read.mockResolvedValue({ main, tool: { ...moved, x: 180 } });
    fireEvent.mouseMove(win, { buttons: 0 });
    // The pointer can reach the main window before the final frame arrives.
    fireEvent.mouseMove(window, { buttons: 0 });
    fireEvent.mouseUp(win);
    await vi.advanceTimersByTimeAsync(100);
    expect(drop).toHaveBeenCalledExactlyOnceWith({ x: 300, y: 112 });
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
});

it('cancels when KWin restores the tool and returns the pointer to the main window', async () => {
    const { start, read, win, drop } = gesture();
    start();
    await vi.advanceTimersByTimeAsync(1);
    fireEvent.mouseMove(window, { buttons: 1 });
    expect(drop).not.toHaveBeenCalled();
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(true);
    // KWin consumed Escape and the tool no longer covers the pointer.
    fireEvent.mouseMove(window, { buttons: 0 });
    fireEvent.mouseMove(win, { buttons: 0 });
    await vi.advanceTimersByTimeAsync(100);
    expect(drop).toHaveBeenCalledExactlyOnceWith(null);
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(false);
    expect(read).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
});

it('restores the tool outside the main window and when a drag is cancelled', async () => {
    const { start, read, win, drop } = gesture();
    const cancel = start();
    const preview = () => win.document.body.classList.contains('tf-dock-preview');
    await vi.advanceTimersByTimeAsync(1);
    expect(preview()).toBe(true);
    read.mockResolvedValue({ main, tool: { ...moved, x: main.x + main.width } });
    await vi.advanceTimersByTimeAsync(25);
    expect(preview()).toBe(false);
    read.mockResolvedValue({ main, tool: moved });
    await vi.advanceTimersByTimeAsync(25);
    expect(preview()).toBe(true);
    cancel();
    expect(preview()).toBe(false);
    expect(drop).toHaveBeenCalledExactlyOnceWith(null);
});

it('keeps the original grab fraction when KWin restores a maximized tool during the drag', async () => {
    const { start, read, win, over, drop } = gesture();
    start();
    Object.assign(win, { innerWidth: 200, innerHeight: 150 });
    read.mockResolvedValue({ main, tool: { ...moved, width: 300, height: 225 } });
    await vi.advanceTimersByTimeAsync(30);
    expect(over).toHaveBeenLastCalledWith({ x: 230, y: 106 });
    fireEvent.mouseUp(win);
    await vi.advanceTimersByTimeAsync(1);
    expect(drop).toHaveBeenCalledExactlyOnceWith({ x: 230, y: 106 });
});

it('removes both previews if the active tool or main window stops being visible', async () => {
    const { start, read, win, over, drop } = gesture();
    start();
    await vi.advanceTimersByTimeAsync(1);
    expect(over).toHaveBeenCalledOnce();
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(true);
    read.mockResolvedValue(null);
    await vi.advanceTimersByTimeAsync(25);
    expect(drop).toHaveBeenCalledExactlyOnceWith(null);
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
});

it('does not dock on a click, or poll when the compositor cannot report frames', async () => {
    const { start, read, win, over, drop } = gesture();
    read.mockResolvedValue({ main, tool: null });
    start();
    await vi.advanceTimersByTimeAsync(1);
    fireEvent.mouseUp(win);
    await vi.advanceTimersByTimeAsync(1);
    read.mockResolvedValue(null);
    start();
    await vi.advanceTimersByTimeAsync(75);
    expect(read).toHaveBeenCalledTimes(3);
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(false);
    expect(over).not.toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();
});

it('cancels the preview on focus loss and ignores a pending reply after unmount', async () => {
    const { start, read, win, over, drop } = gesture();
    start();
    await vi.advanceTimersByTimeAsync(1);
    fireEvent.blur(win);
    expect(drop).toHaveBeenCalledExactlyOnceWith(null);
    expect(win.document.body.classList.contains('tf-dock-preview')).toBe(false);
    const cancel = start();
    cancel();
    await vi.advanceTimersByTimeAsync(100);
    expect(read).toHaveBeenCalledTimes(2);
    expect(over).toHaveBeenCalledTimes(1);
    expect(drop).toHaveBeenCalledTimes(1);
});
