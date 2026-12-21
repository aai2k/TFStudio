import { expect, it, vi } from 'vitest';
import { trackSurfaceHover } from './surfaceHover.js';

it('keeps the handle labels legible and follows the indicator without replacing the camera or range', () => {
    const labels = [0, -200].map(y => ({
        style: { y }, states: { blur: { style: { opacity: 0.1 } } },
        getBoundingRect: () => ({ width: 30 }),
    }));
    const indicator = { invisible: true, y: 0 };
    const indicatorLabel = { x: 0, style: { y: 0 }, attr(_key: string, value: number) { this.x = value; } };
    const shapes = { handleLabels: labels, indicator, indicatorLabel };
    const view = { _shapes: shapes, _hovering: false, _hideIndicator() { indicator.invisible = true; } };
    const scale = { getExtent: () => [10, 90], itemSize: [16, 200] };
    const series = { coordinateSystem: { getAxis: () => ({ dataToCoord: (v: number) => v - 50 }) } };
    const model = { getComponent: () => scale, getSeriesByIndex: () => series };
    let band: number[] | undefined;
    class Program {
        name = 'ecgl.lambert';
        static source(key: string) { return key.endsWith('vertex') ? 'vertex' : 'varying vec3 v_WorldPosition; void main() {}'; }
    }
    const material = {
        shader: new Program(), attachShader: vi.fn(),
        get: () => band, set: (_key: string, value: number[]) => { band = value; },
    };
    const on = vi.fn(), off = vi.fn(), refresh = vi.fn();
    const chart = {
        getModel: () => model,
        getViewOfComponentModel: () => view,
        getViewOfSeriesModel: () => ({ groupGL: { childAt: () => ({ material }) } }),
        on, off, isDisposed: () => false, getZr: () => ({ refresh }),
    };
    const stop = trackSurfaceHover(chart as unknown as Parameters<typeof trackSurfaceHover>[0]);
    const [event, sync] = on.mock.calls[0]!;
    expect(event).toBe('rendered');
    expect(labels.map(l => l.states.blur.style.opacity)).toEqual([1, 1]);
    indicator.invisible = false;
    indicator.y = 150;
    indicatorLabel.style.y = -150;
    scale.itemSize[1] = 0;
    sync();
    expect(refresh).not.toHaveBeenCalled();
    scale.itemSize[1] = 200;
    sync();
    expect(band?.[0]).toBe(20);
    expect(band?.[1]).toBeCloseTo(2.4);
    expect(indicatorLabel.x).toBe(0);
    sync();
    expect(refresh).toHaveBeenCalledTimes(1);
    indicator.y = 194;
    indicatorLabel.style.y = -194;
    sync();
    expect(indicatorLabel.x).toBeLessThan(-30);
    expect(material.attachShader).toHaveBeenCalledTimes(1);
    const [exitEvent, leave] = on.mock.calls[1]!;
    expect(exitEvent).toBe('grid3dhideaxispointer');
    view._hovering = true;
    leave();
    expect(indicator.invisible).toBe(false);
    view._hovering = false;
    leave();
    sync();
    expect(band).toEqual([0, 0]);
    expect(indicatorLabel.x).toBe(0);
    stop();
    expect(off).toHaveBeenCalledWith(event, sync);
    expect(off).toHaveBeenCalledWith(exitEvent, leave);
});
