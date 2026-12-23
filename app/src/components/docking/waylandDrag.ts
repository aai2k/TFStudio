import type { DragGeometry } from '../../backend/floatWindows.ts';
import { toScreenPoint } from './PopoutWindow.js';

type Point = { x: number; y: number };
type ReadGeometry = (start: boolean) => Promise<DragGeometry | null>;

// Convert the tool's origin and size to the main viewport. The
// compositor reports both client frames in the same logical desktop units.
function placement({ main, tool }: DragGeometry, win: Window) {
    if (!tool || !win.innerWidth || !win.innerHeight) return null;
    const sx = window.innerWidth / main.width;
    const sy = window.innerHeight / main.height;
    return {
        x: (tool.x - main.x) * sx, y: (tool.y - main.y) * sy,
        width: tool.width * sx, height: tool.height * sy,
    };
}
type Placement = NonNullable<ReturnType<typeof placement>>;

// The moving window covers the target directly under the pointer. Paint the
// covered part of each compass in the tool too. Hit testing stays in the main
// document, including the single target over an empty workspace.
function mirrorTargets(win: Window) {
    const layer = win.document.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;transform-origin:0 0;z-index:10000';
    const copies = new Map<HTMLElement, HTMLElement>();
    function paint({ x, y, width, height }: Placement) {
        if (!layer.isConnected) win.document.body.appendChild(layer);
        layer.style.transform = `scale(${win.innerWidth / width}, ${win.innerHeight / height}) translate(${-x}px, ${-y}px)`;
        for (const zone of document.querySelectorAll<HTMLElement>('[data-dockzone]')) {
            let copy = copies.get(zone);
            if (!copy) {
                copy = win.document.importNode(zone, true);
                layer.appendChild(copy);
                copies.set(zone, copy);
            }
            const rect = zone.getBoundingClientRect();
            copy.style.cssText = zone.style.cssText;
            Object.assign(copy.style, {
                position: 'absolute', pointerEvents: 'none', transition: 'none',
                left: `${rect.left}px`, top: `${rect.top}px`,
            });
        }
    }
    return { paint, remove: () => layer.remove() };
}

// KWin returns the pointer to WebKit with a mousemove and no buttons, often
// without mouseup. A pause alone must never dock the tool.
function listenForRelease(win: Window, release: () => void, cancel: () => void) {
    function returned(event: MouseEvent) {
        if (!(event.buttons & 1)) release();
    }
    win.addEventListener('mousemove', returned, true);
    win.addEventListener('mouseup', returned, true);
    win.addEventListener('blur', cancel);
    win.addEventListener('beforeunload', cancel);
    return () => {
        win.removeEventListener('mousemove', returned, true);
        win.removeEventListener('mouseup', returned, true);
        win.removeEventListener('blur', cancel);
        win.removeEventListener('beforeunload', cancel);
    };
}

export function followNativeDrag(win: Window, grab: Point, read: ReadGeometry,
    over: (point: Point) => void, drop: (point: Point | null) => void) {
    // KWin keeps the relative grab point when a maximized or tiled tool restores.
    const grabX = grab.x / win.innerWidth;
    const grabY = grab.y / win.innerHeight;
    const mirror = mirrorTargets(win);
    let timer: number | undefined;
    let active = true;
    let released = false;
    let preview = false;

    function stop(point: Point | null = null) {
        if (active) {
            active = false;
            window.clearTimeout(timer);
            unlisten();
            mirror.remove();
            if (preview || point) drop(point);
        }
    }

    async function sample(start = false) {
        const final = released;
        const frames = await read(start).catch(() => null);
        if (!active || final !== released) return;
        if (!frames) return stop();
        const pos = placement(frames, win);
        const point = pos && toScreenPoint(window, pos.x + grabX * pos.width, pos.y + grabY * pos.height);
        if (final) return stop(point);
        if (point && pos) {
            preview = true;
            over(point);
            mirror.paint(pos);
        }
        timer = window.setTimeout(sample, 24);
    }

    function release() {
        if (!released) {
            released = true;
            window.clearTimeout(timer);
            void sample();
        }
    }
    const unlisten = listenForRelease(win, release, () => stop());
    void sample(true);
    return stop;
}
