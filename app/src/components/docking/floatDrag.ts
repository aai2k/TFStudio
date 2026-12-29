import type { MouseEvent as ReactMouseEvent } from 'react';

type Point = { x: number; y: number };
type MoveWindow = (move: Point | { end: true }) => void;

// Only the main window paints docking targets. Fade the tool while its
// rectangle overlaps the main viewport, even if the pointer is outside.
export function updateDockPreview(body: HTMLElement, rect: (Point & { width: number; height: number }) | null) {
    if (!rect) return body.classList.remove('tf-dock-preview');
    const horizontal = rect.x < window.innerWidth && rect.x + rect.width > 0;
    const vertical = rect.y < window.innerHeight && rect.y + rect.height > 0;
    body.classList.toggle('tf-dock-preview', horizontal && vertical);
}

// On X11, Windows and macOS the renderer moves the window and tests docking
// targets in desktop coordinates. Read screenX/Y from each event because the
// window's reported origin can lag behind its actual position during a move.
export function trackFloatDrag(event: ReactMouseEvent<HTMLDivElement>, moveWindow?: MoveWindow,
    onDragOver?: (point: Point) => void, onDrop?: (point: Point | null) => void) {
    const doc = event.currentTarget.ownerDocument;
    const view = doc.defaultView;
    const host = window as Window & { electronAPI?: { platform?: string } };
    const preview = host.electronAPI?.platform === 'win32' ? doc.body : null;
    const grab = { x: event.clientX, y: event.clientY };
    let moved = false;

    function onMove(e: MouseEvent) {
        // A focus change can swallow mouseup. Stop following a released mouse.
        if (e.buttons === 0) return onUp(e);
        if (!moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) <= 4) return;
        moved = true;
        const origin = { x: e.screenX - grab.x, y: e.screenY - grab.y };
        try { moveWindow?.(origin); } catch {}
        if (preview && view) updateDockPreview(preview, {
            x: origin.x - window.screenX, y: origin.y - window.screenY,
            width: view.innerWidth, height: view.innerHeight,
        });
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
        if (preview) updateDockPreview(preview, null);
        try { moveWindow?.({ end: true }); } catch {}
        onDrop?.(point);
    }

    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
    doc.addEventListener('keydown', onKeyDown, true);
    view?.addEventListener('blur', cancel);
    return cancel;
}
