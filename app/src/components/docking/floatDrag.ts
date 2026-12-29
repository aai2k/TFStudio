import type { MouseEvent as ReactMouseEvent } from 'react';
import { windowOrigin } from '../windows/windowVisibility.js';

type Point = { x: number; y: number };
type Host = { platform?: string; transparentTools?: boolean };
export type DragControls = {
    windowControl?: (action: 'fade' | 'unfade') => void;
    moveWindow?: (move: Point | { end: true }) => void;
    dragAtPointer?: (grab: Point) => Promise<Point | null>;
};

// Only the main window paints docking targets. Fade the tool while its
// rectangle overlaps the main viewport, even if the pointer is outside.
function overlapsWorkspace(rect: Point & { width: number; height: number }) {
    const horizontal = rect.x < window.innerWidth && rect.x + rect.width > 0;
    const vertical = rect.y < window.innerHeight && rect.y + rect.height > 0;
    return horizontal && vertical;
}

export function updateDockPreview(body: HTMLElement, rect: (Point & { width: number; height: number }) | null) {
    body.classList.toggle('tf-dock-preview', !!rect && overlapsWorkspace(rect));
}

function toolPreview(doc: Document, host?: Host, controls?: DragControls) {
    const view = doc.defaultView;
    const mac = host?.platform === 'darwin';
    if (!view || (!mac && host?.platform !== 'win32' && !host?.transparentTools)) return () => {};
    let faded = false;
    return (origin: Point | null) => {
        const main = windowOrigin(window);
        const rect = origin && { x: origin.x - main.x, y: origin.y - main.y,
            width: view.innerWidth, height: view.innerHeight };
        if (!mac) return updateDockPreview(doc.body, rect);
        const next = !!rect && overlapsWorkspace(rect);
        if (next !== faded) controls?.windowControl?.(next ? 'fade' : 'unfade');
        faded = next;
    };
}

export function trackFloatDrag(event: ReactMouseEvent<HTMLDivElement>, controls?: DragControls,
    onDragOver?: (point: Point) => void, onDrop?: (point: Point | null) => void) {
    const doc = event.currentTarget.ownerDocument;
    const view = doc.defaultView;
    const host = (window as Window & { electronAPI?: Host }).electronAPI;
    const preview = toolPreview(doc, host, controls);
    const dragAtPointer = host?.platform === 'linux' && controls?.dragAtPointer;
    const grab = { x: event.clientX, y: event.clientY };
    let moved = false;
    let requested = 0;
    let applied = 0;

    function onMove(e: MouseEvent) {
        // A focus change can swallow mouseup. Stop following a released mouse.
        if (e.buttons === 0) return onUp(e);
        if (!moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) <= 4) return;
        moved = true;
        if (dragAtPointer) {
            const current = ++requested;
            void dragAtPointer(grab).catch(() => null).then(point => {
                // Keep showing targets during continuous motion, even while
                // a newer sample is in flight. Never replay a late reply.
                if (!moved || current <= applied) return;
                applied = current;
                if (point) {
                    preview({ x: point.x - grab.x, y: point.y - grab.y });
                    onDragOver?.(point);
                } else if (current === requested) cancel();
            });
            return;
        }
        // The window's origin can lag behind the pointer during a move.
        const origin = { x: e.screenX - grab.x, y: e.screenY - grab.y };
        try { controls?.moveWindow?.(origin); } catch {}
        preview(origin);
        onDragOver?.({ x: e.screenX, y: e.screenY });
    }

    function onUp(e: MouseEvent) {
        stop({ x: e.screenX, y: e.screenY });
    }

    function onKeyDown(e: KeyboardEvent) {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        cancel();
    }

    function cancel() {
        stop(null);
    }

    function stop(point: Point | null) {
        doc.removeEventListener('mousemove', onMove);
        doc.removeEventListener('mouseup', onUp);
        doc.removeEventListener('keydown', onKeyDown, true);
        view?.removeEventListener('blur', cancel);
        if (!moved) return;
        moved = false;
        preview(null);
        // A pending X11 move can read the pointer after the button was
        // released. Finish at the release event's position in that case.
        try {
            if (!dragAtPointer) controls?.moveWindow?.({ end: true });
            else if (point) controls?.moveWindow?.({ x: point.x - grab.x, y: point.y - grab.y });
        } catch {}
        onDrop?.(point);
    }

    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
    doc.addEventListener('keydown', onKeyDown, true);
    view?.addEventListener('blur', cancel);
    return cancel;
}
