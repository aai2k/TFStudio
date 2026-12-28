import type { EChartsType } from 'echarts';
import { observeResize } from './observeResize.js';

// Native window resizes have no pointer release in the webview.
const RESIZE_PAUSE_MS = 100;

/** Reuse the current pixels during a drag. A plain canvas already follows
 * its CSS box. ECharts gives its layers fixed pixel sizes, so scale them
 * together, including the GL surface, labels and color bar. */
export function scaleChart(chart: EChartsType | null, host: HTMLElement) {
    if (!chart || chart.isDisposed?.()) return;
    const width = chart.getWidth(), height = chart.getHeight();
    if (!width || !height) return;
    const { style } = chart.getZr().painter.getViewportRoot();
    const { transform, transformOrigin } = style;
    style.transformOrigin = '0 0';
    style.transform = `scale(${host.clientWidth / width}, ${host.clientHeight / height})`;
    return () => { style.transform = transform; style.transformOrigin = transformOrigin; };
}

/** Paint on mount and reveal. ResizeObserver runs before paint, so the
 * preview can fill each intermediate box without clearing the canvas. */
export function observeMapResize(host: HTMLElement, paint: () => void, preview?: () => (() => void) | undefined) {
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
        if (first) return paint();
        reset = preview?.();
        timer = setTimeout(finish, RESIZE_PAUSE_MS);
    };
    measure();
    const observer = observeResize(host, () => { if (active) measure(); });
    doc.addEventListener('pointerup', finish, true);
    // Clicks and zooms after a native resize need the final hit boxes.
    host.addEventListener('pointerdown', finish, true);
    host.addEventListener('wheel', finish, { capture: true, passive: true });
    return () => {
        active = false;
        observer?.disconnect();
        doc.removeEventListener('pointerup', finish, true);
        host.removeEventListener('pointerdown', finish, true);
        host.removeEventListener('wheel', finish, true);
        cancel();
    };
}
