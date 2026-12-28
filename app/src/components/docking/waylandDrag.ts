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
    const body = win.document.body;
    let timer: number | undefined;
    let active = true;
    let released = false;
    let preview = false;

    function stop(point: Point | null = null) {
        if (active) {
            active = false;
            window.clearTimeout(timer);
            unlisten();
            body.classList.remove('tf-dock-preview');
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
            // A copy in the moving window trails the cursor between KWin
            // replies. Reveal the real targets while the two windows overlap.
            body.classList.toggle('tf-dock-preview', pos.x < window.innerWidth && pos.y < window.innerHeight
                && pos.x + pos.width > 0 && pos.y + pos.height > 0);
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
