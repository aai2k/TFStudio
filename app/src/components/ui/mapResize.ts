import type { EChartsType } from 'echarts';
import type CanvasPainter from 'zrender/lib/canvas/Painter.js';
import { observeResize } from './observeResize.js';

// Native window resizes have no pointer release in the webview.
const RESIZE_PAUSE_MS = 100;

function scale(element: HTMLElement, origin: string, x: number, y: number) {
    const { style } = element;
    const { transform, transformOrigin } = style;
    style.transformOrigin = origin;
    style.transform = `scale(${x}, ${y})`;
    return () => { style.transform = transform; style.transformOrigin = transformOrigin; };
}

/** Reuse the current pixels during a drag. A plain canvas already follows
 * its CSS box. ECharts gives its layers fixed pixel sizes, so scale them
 * together, including the GL surface, labels and color bar. */
export function scaleChart(chart: EChartsType | null, host: HTMLElement, fixedLayer?: number) {
    if (!chart || chart.isDisposed?.()) return;
    const width = chart.getWidth(), height = chart.getHeight();
    if (!width || !height) return;
    const x = host.clientWidth / width, y = host.clientHeight / height;
    if (!x || !y || (x === 1 && y === 1)) return;
    const painter = chart.getZr().painter;
    const reset = scale(painter.getViewportRoot(), '0 0', x, y);
    // The toolbox shares the crosshair layer. Counter-scale around the right
    // edge to keep the icons sharp and the same distance from that corner.
    let restoreTools: (() => void) | undefined;
    if (fixedLayer !== undefined && 'eachBuiltinLayer' in painter) {
        const canvas = painter as CanvasPainter;
        canvas.eachBuiltinLayer((layer, level) => {
            if (level === fixedLayer) restoreTools = scale(layer.dom, '100% 0', 1 / x, 1 / y);
        });
    }
    return () => { restoreTools?.(); reset(); };
}

/** Paint on mount and reveal. ResizeObserver runs before paint, so the
 * preview can fill each intermediate box without clearing the canvas. */
export function observeMapResize(host: HTMLElement, paint: () => void, preview?: () => (() => void) | false | undefined) {
    const doc = host.ownerDocument;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reset: (() => void) | undefined;
    let width = 0, height = 0;
    const cancel = () => {
        clearTimeout(timer);
        timer = undefined;
        reset?.();
        reset = undefined;
    };
    const finish = () => {
        if (timer === undefined) return;
        cancel();
        if (host.clientWidth > 10 && host.clientHeight > 10) paint();
    };
    const measure = () => {
        const w = host.clientWidth, h = host.clientHeight;
        if (width === w && height === h) return;
        const first = width <= 10 || height <= 10;
        width = w;
        height = h;
        cancel();
        if (w <= 10 || h <= 10) return;
        const undo = first ? false : preview?.();
        if (undo === false) return paint();
        reset = undo;
        timer = setTimeout(finish, RESIZE_PAUSE_MS);
    };
    measure();
    const observer = observeResize(host, () => { if (active) measure(); });
    doc.addEventListener('pointerup', finish, true);
    doc.defaultView?.addEventListener('blur', finish);
    // Clicks and zooms after a native resize need the final hit boxes.
    host.addEventListener('pointerdown', finish, true);
    host.addEventListener('wheel', finish, { capture: true, passive: true });
    return () => {
        active = false;
        observer?.disconnect();
        doc.removeEventListener('pointerup', finish, true);
        doc.defaultView?.removeEventListener('blur', finish);
        host.removeEventListener('pointerdown', finish, true);
        host.removeEventListener('wheel', finish, true);
        cancel();
    };
}
