import type { MouseEvent as ReactMouseEvent } from 'react';

type Point = { x: number; y: number };
type MoveWindow = (move: Point | { end: true }) => void;

// On X11, Windows and macOS the renderer moves the window and tests docking
// targets in desktop coordinates. Read screenX/Y from each event because the
// window's reported origin can lag behind its actual position during a move.
export function trackFloatDrag(event: ReactMouseEvent<HTMLDivElement>, moveWindow?: MoveWindow,
    onDragOver?: (point: Point) => void, onDrop?: (point: Point | null) => void) {
    const doc = event.currentTarget.ownerDocument;
    const view = doc.defaultView;
    const grab = { x: event.clientX, y: event.clientY };
    let moved = false;

    function onMove(e: MouseEvent) {
        // A focus change can swallow mouseup. Stop following a released mouse.
        if (e.buttons === 0) return onUp(e);
        if (!moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) <= 4) return;
        moved = true;
        try { moveWindow?.({ x: e.screenX - grab.x, y: e.screenY - grab.y }); } catch {}
        onDragOver?.({ x: e.screenX, y: e.screenY });
    }

    function onUp(e: MouseEvent) {
        stop({ x: e.screenX, y: e.screenY });
    }

    function cancel() {
        stop(null);
    }

    function stop(point: Point | null) {
        doc.removeEventListener('mousemove', onMove);
        doc.removeEventListener('mouseup', onUp);
        view?.removeEventListener('blur', cancel);
        if (!moved) return;
        moved = false;
        try { moveWindow?.({ end: true }); } catch {}
        onDrop?.(point);
    }

    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
    view?.addEventListener('blur', cancel);
    return cancel;
}
