import type { EChartsType } from 'echarts';
import type { PointerEvent, RefObject } from 'react';
import { plotMargin } from '../chrome/plot.js';
import type { WavelengthBand } from './bandMeasurements.js';

declare const React: typeof import('react');
type Props = { chartRef: RefObject<EChartsType | null>; range?: { min: number; max: number };
    color: string; onBand: (band: WavelengthBand) => void };

export function BandDrag({ chartRef, range, color, onBand }: Props) {
    const [drag, setDrag] = React.useState<[number, number] | null>(null);
    const [nativeMenu, setNativeMenu] = React.useState(false);
    React.useEffect(() => {
        const shift = (e: KeyboardEvent) => setNativeMenu(e.shiftKey);
        const reset = () => setNativeMenu(false);
        window.addEventListener('keydown', shift);
        window.addEventListener('keyup', shift);
        window.addEventListener('blur', reset);
        return () => {
            window.removeEventListener('keydown', shift);
            window.removeEventListener('keyup', shift);
            window.removeEventListener('blur', reset);
        };
    }, []);
    const margin = plotMargin();
    const offset = (event: PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        return Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    };
    function finish(event: PointerEvent<HTMLDivElement>) {
        if (!drag) return;
        const x = offset(event);
        setDrag(null);
        if (Math.abs(x - drag[0]) < 2) return;
        const wavelength = (pixel: number) => chartRef.current?.convertFromPixel(
            { xAxisIndex: 0, yAxisIndex: 0 }, [margin.left + pixel, margin.top + 1])?.[0] ?? NaN;
        const a = wavelength(drag[0]), b = wavelength(x);
        const low = Math.max(range?.min ?? 0, Math.min(a, b));
        const high = Math.min(range?.max ?? Infinity, Math.max(a, b));
        if (low > 0 && high > low) onBand([low, high]);
    }
    return React.createElement('div', {
        style: { position: 'absolute', ...margin, cursor: 'crosshair', touchAction: 'none', pointerEvents: nativeMenu ? 'none' : 'auto' },
        onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const x = offset(event);
            setDrag([x, x]);
        },
        onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
            if (drag && event.isPrimary) setDrag([drag[0], offset(event)]);
        },
        onPointerUp: finish, onLostPointerCapture: () => setDrag(null),
    }, drag && React.createElement('div', { style: {
        position: 'absolute', top: 0, bottom: 0, left: Math.min(...drag), width: Math.abs(drag[1] - drag[0]),
        background: color, opacity: 0.18, pointerEvents: 'none',
    } }));
}
