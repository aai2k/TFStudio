import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { keyboardViewChange, orbitAppearanceDrag, panAppearanceView, wheelZoomFactor, zoomAppearanceAt, type AppearanceView } from './camera.js';
import type { OrbitAxis } from './orbit.js';

type SetView = (change: Partial<AppearanceView>) => void;
interface Drag {
    pointer: number;
    x: number;
    y: number;
    view: AppearanceView;
    axis: OrbitAxis;
    mode: 'orbit' | 'pan';
    moved: boolean;
}

const dragThresholdPx = 3;

export function canvasBounds(target: HTMLCanvasElement) {
    const bounds = target.getBoundingClientRect();
    return Math.min(bounds.width, bounds.height, target.width, target.height) > 0 ? bounds : null;
}

export function canvasPoint(target: HTMLCanvasElement, bounds: DOMRect, event: { clientX: number; clientY: number }) {
    return [(event.clientX - bounds.left) * target.width / bounds.width,
        (event.clientY - bounds.top) * target.height / bounds.height] as const;
}

function useWheelZoom(canvas: RefObject<HTMLCanvasElement | null>, drag: RefObject<Drag | null>, view: AppearanceView, setView: SetView) {
    const latest = useRef({ view, setView });
    latest.current = { view, setView };
    useEffect(() => {
        const element = canvas.current;
        if (!element) return;
        function wheel(event: WheelEvent) {
            event.preventDefault();
            if (drag.current) return;
            const target = event.currentTarget as HTMLCanvasElement;
            const bounds = canvasBounds(target);
            if (!bounds) return;
            const [x, y] = canvasPoint(target, bounds, event);
            const current = latest.current.view;
            const next = zoomAppearanceAt(current, wheelZoomFactor(event, bounds.height), x, y, target);
            if (next.zoom === current.zoom) return;
            latest.current.view = { ...current, ...next };
            latest.current.setView(next);
        }
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, [canvas, drag]);
}

function dragView(start: Drag, event: PointerEvent<HTMLCanvasElement>, setView: SetView) {
    if (start.pointer !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < dragThresholdPx) return;
    start.moved = true;
    if (start.mode === 'pan') {
        const target = event.currentTarget;
        const bounds = canvasBounds(target);
        if (bounds) setView(panAppearanceView(start.view, dx * target.width / bounds.width, dy * target.height / bounds.height, target));
    } else {
        setView(orbitAppearanceDrag(start.view, start.axis, dx, dy));
    }
}

function isOrbitClick(start: Drag, event: PointerEvent<HTMLCanvasElement>) {
    return start.mode === 'orbit' && !start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < dragThresholdPx;
}

function captureDrag(event: PointerEvent<HTMLCanvasElement>, view: AppearanceView, axis: OrbitAxis): Drag | null {
    if (!event.isPrimary || (event.button !== 0 && event.button !== 1)) return null;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const mode = event.button === 1 || event.shiftKey ? 'pan' : 'orbit';
    return { pointer: event.pointerId, x: event.clientX, y: event.clientY, view, axis, mode, moved: false };
}

export function useAppearanceViewportInput(canvas: RefObject<HTMLCanvasElement | null>, view: AppearanceView, axis: OrbitAxis, setView: SetView) {
    const drag = useRef<Drag | null>(null);
    useWheelZoom(canvas, drag, view, setView);
    function start(event: PointerEvent<HTMLCanvasElement>) {
        const captured = captureDrag(event, view, axis);
        if (captured) drag.current = captured;
        return captured !== null;
    }
    function cancel(event: PointerEvent<HTMLCanvasElement>) {
        if (drag.current?.pointer === event.pointerId) drag.current = null;
    }
    function move(event: PointerEvent<HTMLCanvasElement>) {
        const active = drag.current;
        if (active) dragView(active, event, setView);
        return active !== null;
    }
    function end(event: PointerEvent<HTMLCanvasElement>) {
        const active = drag.current?.pointer === event.pointerId ? drag.current : null;
        cancel(event);
        return active !== null && isOrbitClick(active, event);
    }
    function key(event: KeyboardEvent<HTMLCanvasElement>) {
        const bounds = event.ctrlKey ? canvasBounds(event.currentTarget) : null;
        const change = keyboardViewChange(view, axis, event, bounds);
        if (!change) return;
        event.preventDefault();
        setView(change);
    }
    return { start, cancel, move, end, key, isDragging: () => drag.current !== null };
}
