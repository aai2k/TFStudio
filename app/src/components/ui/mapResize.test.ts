import { afterEach, expect, it, vi } from 'vitest';
import type { EChartsType } from 'echarts';
import { observeMapResize, scaleChart } from './mapResize.js';

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function fixture(initialWidth = 800) {
    vi.useFakeTimers();
    let notify: () => void;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) { notify = callback; }
        observe() {}
        disconnect = disconnect;
    });
    const host = document.createElement('div');
    let width = initialWidth, height = 400;
    Object.defineProperties(host, {
        clientWidth: { get: () => width }, clientHeight: { get: () => height },
    });
    const viewport = document.createElement('div');
    const chart = {
        getWidth: () => 800, getHeight: () => 400,
        getZr: () => ({ painter: { getViewportRoot: () => viewport } }),
    } as unknown as EChartsType;
    const paint = vi.fn();
    const stop = observeMapResize(host, paint, () => scaleChart(chart, host));
    const change = (w: number, h: number) => { width = w; height = h; notify(); };
    return { change, paint, stop, disconnect, host, style: viewport.style };
}

it('fits the existing canvas before paint and renders only the final size of a drag', () => {
    const { change, paint, stop, style } = fixture();
    change(800, 400);
    expect(paint).toHaveBeenCalledTimes(1);
    change(400, 300);
    expect(style.transform).toBe('scale(0.5, 0.75)');
    for (let i = 0; i < 30; i++) {
        change(600 + i, 360);
        vi.advanceTimersByTime(16);
    }
    expect(paint).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(paint).toHaveBeenCalledTimes(2);
    expect(style.transform).toBe('');
    stop();
});

it('finishes on release in the owning document and leaves subsequent input alone', () => {
    const { change, paint, stop, style, host } = fixture();
    change(420, 200);
    host.ownerDocument.dispatchEvent(new Event('pointerup'));
    expect(style.transform).toBe('');
    expect(paint).toHaveBeenCalledTimes(2);
    vi.runAllTimers();
    host.ownerDocument.dispatchEvent(new Event('pointerup'));
    expect(paint).toHaveBeenCalledTimes(2);
    stop();
});

it('cancels a pending draw when hidden or unmounted and repaints on reveal', () => {
    const { change, paint, stop, style, disconnect } = fixture(0);
    expect(paint).not.toHaveBeenCalled();
    change(800, 400);
    expect(paint).toHaveBeenCalledTimes(1);
    change(712, 320);
    change(0, 0);
    vi.runAllTimers();
    expect(paint).toHaveBeenCalledTimes(1);
    expect(style.transform).toBe('');
    change(550, 300);
    expect(paint).toHaveBeenCalledTimes(2);
    change(700, 500);
    stop();
    vi.runAllTimers();
    expect(style.transform).toBe('');
    expect(paint).toHaveBeenCalledTimes(2);
    expect(disconnect).toHaveBeenCalledOnce();
});

it.each(['pointerdown', 'wheel'])('restores hit testing before %s immediately after a resize', event => {
    const { change, paint, stop, style, host } = fixture();
    change(650, 400);
    const observed: string[] = [];
    host.addEventListener(event, () => observed.push(style.transform));
    host.dispatchEvent(new Event(event));
    expect(observed).toEqual(['']);
    vi.runAllTimers();
    expect(paint).toHaveBeenCalledTimes(2);
    stop();
});

it('pins the toolbox to the right while scaling the plot and restores both on release', () => {
    const host = document.createElement('div');
    Object.defineProperties(host, { clientWidth: { value: 400 }, clientHeight: { value: 600 } });
    const viewport = document.createElement('div');
    const toolbox = document.createElement('canvas');
    const plot = document.createElement('canvas');
    const painter = {
        getViewportRoot: () => viewport,
        eachBuiltinLayer(callback: (layer: { dom: HTMLCanvasElement }, level: number) => void) {
            callback({ dom: plot }, 0);
            callback({ dom: toolbox }, 1);
        },
    };
    const chart = { getWidth: () => 800, getHeight: () => 300, getZr: () => ({ painter }) } as unknown as EChartsType;
    const reset = scaleChart(chart, host, 1);
    expect(viewport.style.transform).toBe('scale(0.5, 2)');
    expect(plot.style.transform).toBe('');
    expect(toolbox.style.transformOrigin).toBe('100% 0px');
    expect(toolbox.style.transform).toBe('scale(2, 0.5)');
    reset?.();
    expect(viewport.style.transform).toBe('');
    expect(toolbox.style.transform).toBe('');
    expect(toolbox.style.transformOrigin).toBe('');
});
