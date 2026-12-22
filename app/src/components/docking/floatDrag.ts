import type { MouseEvent as ReactMouseEvent } from 'react';

type Point = { x: number; y: number };
type MoveWindow = (move: Point | { end: true }) => void;

// On X11, Windows and macOS the renderer moves the window and tests docking
// targets in desktop coordinates. Read screenX/Y from each event because the
// window's reported origin can lag behind its actual position during a move.
export function trackFloatDrag(event: ReactMouseEvent<HTMLDivElement>, moveWindow?: MoveWindow,
    onDragOver?: (point: Point) => void, onDrop?: (point: Point) => void) {
    const doc = event.currentTarget.ownerDocument;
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
        doc.removeEventListener('mousemove', onMove);
        doc.removeEventListener('mouseup', onUp);
        if (!moved) return;
        try { moveWindow?.({ end: true }); } catch {}
        onDrop?.({ x: e.screenX, y: e.screenY });
    }

    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
}
