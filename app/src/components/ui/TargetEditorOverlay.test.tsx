import { act, cleanup, render } from '@testing-library/react';
import type { EChartsType } from 'echarts';
import { afterEach, expect, it, vi } from 'vitest';
import { WindowVisibilityProvider } from '../windows/windowVisibility.js';
import { TargetEditorOverlay } from './TargetEditorOverlay.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function editor(initiallyVisible: boolean) {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const observers = new Set<() => void>();
    vi.stubGlobal('ResizeObserver', class {
        constructor(private notify: () => void) {}
        observe() { observers.add(this.notify); }
        disconnect() { observers.delete(this.notify); }
    });
    const chart = {
        on: vi.fn(), off: vi.fn(),
        convertFromPixel: (_axes: unknown, pixel: number[]) => pixel,
        convertToPixel: vi.fn((_axes: unknown, point: number[]) => point),
    };
    const chartRef = { current: null as EChartsType | null };
    const geometry = [{ opId: 'target', x0: 10, y0: 10, x1: 20, y1: 20 }];
    const pane = (visible: boolean) => <WindowVisibilityProvider visible={visible}>
        <TargetEditorOverlay chartRef={chartRef} enabled geometry={geometry} />
    </WindowVisibilityProvider>;
    const { container, rerender, unmount } = render(pane(initiallyVisible));
    return {
        chart, observers, container, unmount,
        draw: () => { chartRef.current = chart as unknown as EChartsType; },
        show: (visible: boolean) => rerender(pane(visible)),
        tick: () => act(() => vi.advanceTimersToNextFrame()),
    };
}

it('waits for a hidden plot to be shown and removes target listeners and queued draws when hidden again', () => {
    const { chart, observers, container, draw, show, tick } = editor(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(observers.size).toBe(0);
    draw();
    show(true);
    tick();
    expect(container.querySelector('line')).toBeTruthy();
    expect(chart.on).toHaveBeenCalledWith('datazoom', expect.any(Function));
    expect(chart.on).toHaveBeenCalledWith('finished', expect.any(Function));
    const [resize] = observers;
    resize!();
    expect(vi.getTimerCount()).toBe(1);
    show(false);
    expect(chart.off.mock.calls).toEqual(chart.on.mock.calls);
    expect(observers.size).toBe(0);
    resize!();
    expect(vi.getTimerCount()).toBe(0);
});

it('waits for resize when a narrow pane delays chart creation, then projects and follows zoom', () => {
    const { chart, observers, container, draw, tick, unmount } = editor(true);
    tick();
    expect(vi.getTimerCount()).toBe(0);
    expect(observers.size).toBe(1);
    observers.forEach(resize => resize());
    draw();
    tick();
    expect(container.querySelector('line')).toBeTruthy();
    const refresh = chart.on.mock.calls.find(([event]) => event === 'datazoom')![1];
    chart.convertToPixel.mockClear();
    refresh();
    tick();
    expect(chart.convertToPixel).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    refresh();
    unmount();
    expect(chart.off.mock.calls).toEqual(chart.on.mock.calls);
    expect(observers.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
});
