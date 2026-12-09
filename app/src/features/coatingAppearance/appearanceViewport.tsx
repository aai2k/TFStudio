import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useWindowVisible } from '../../components/windows/windowVisibility.js';
import { pickAppearanceFace, renderAppearance, type AppearanceScene } from './renderer.js';
import { appearanceResolution, releaseAppearanceRenderer, type AppearanceBackend } from './presentation.js';
import type { OrbitAxis } from './orbit.js';
import { keyboardViewChange, orbitAppearanceDrag, panAppearanceView, wheelZoomFactor, zoomAppearanceAt, type AppearanceView } from './camera.js';

interface Props {
    scene: AppearanceScene | null;
    view: AppearanceView;
    axis: OrbitAxis;
    onBackend: (value: AppearanceBackend) => void;
    setView: (change: Partial<AppearanceView>) => void;
    onFace: (id: string) => void;
    label: string;
    help: string;
    message: string | null;
    error: boolean;
}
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

function useRayCanvas(scene: AppearanceScene | null, onBackend: Props['onBackend']) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const visible = useWindowVisible();
    const quality = scene?.settings.quality ?? 'balanced';

    useEffect(() => {
        const element = canvas.current;
        if (!element || !visible) return;
        function measure() {
            const { width, height } = element!.getBoundingClientRect();
            const dpr = element!.ownerDocument.defaultView?.devicePixelRatio ?? 1;
            setSize(appearanceResolution(width, height, dpr, quality));
        }
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        const owner = element.ownerDocument.defaultView;
        owner?.addEventListener('resize', measure);
        return () => { observer.disconnect(); owner?.removeEventListener('resize', measure); };
    }, [visible, quality]);

    const hasViewport = visible && size.width > 0 && size.height > 0;
    useEffect(() => {
        if (hasViewport && canvas.current && scene) return renderAppearance(canvas.current, scene, onBackend);
    }, [scene, hasViewport, size, onBackend]);
    useEffect(() => {
        const captured = canvas.current;
        return () => { if (captured) releaseAppearanceRenderer(captured); };
    }, []);
    return { canvas, size };
}

function useWheelZoom(canvas: RefObject<HTMLCanvasElement | null>, drag: RefObject<Drag | null>, view: AppearanceView, setView: Props['setView']) {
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

function canvasBounds(target: HTMLCanvasElement) {
    const bounds = target.getBoundingClientRect();
    return Math.min(bounds.width, bounds.height, target.width, target.height) > 0 ? bounds : null;
}

function dragView(start: Drag | null, event: PointerEvent<HTMLCanvasElement>, setView: Props['setView']) {
    if (start?.pointer !== event.pointerId) return;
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

function canvasPoint(target: HTMLCanvasElement, bounds: DOMRect, event: { clientX: number; clientY: number }) {
    return [(event.clientX - bounds.left) * target.width / bounds.width,
        (event.clientY - bounds.top) * target.height / bounds.height] as const;
}

function pickFace(event: PointerEvent<HTMLCanvasElement>, scene: Props['scene'], onFace: Props['onFace']) {
    if (scene?.settings.shape !== 'cad') return;
    const target = event.currentTarget, bounds = canvasBounds(target);
    if (!bounds) return;
    const [x, y] = canvasPoint(target, bounds, event);
    const face = pickAppearanceFace(scene, target.width, target.height, x, y);
    if (face) onFace(face);
}

function keyboardView(event: KeyboardEvent<HTMLCanvasElement>, view: AppearanceView, axis: OrbitAxis, setView: Props['setView']) {
    const bounds = event.ctrlKey ? canvasBounds(event.currentTarget) : null;
    const change = keyboardViewChange(view, axis, event, bounds);
    if (!change) return;
    event.preventDefault();
    setView(change);
}

export function AppearanceViewport({ scene, view, axis, setView, onFace, onBackend, label, help, message, error }: Props) {
    const { canvas, size } = useRayCanvas(scene, onBackend);
    const drag = useRef<Drag | null>(null);
    useWheelZoom(canvas, drag, view, setView);
    function start(event: PointerEvent<HTMLCanvasElement>) {
        if (!event.isPrimary || (event.button !== 0 && event.button !== 1)) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        const mode = event.button === 1 || event.shiftKey ? 'pan' : 'orbit';
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY,
            view, axis, mode, moved: false };
    }
    function clear(event: PointerEvent<HTMLCanvasElement>) {
        if (drag.current?.pointer === event.pointerId) drag.current = null;
    }
    function end(event: PointerEvent<HTMLCanvasElement>) {
        const active = drag.current;
        if (active?.pointer !== event.pointerId) return;
        clear(event);
        if (active.mode === 'orbit' && !active.moved && Math.hypot(event.clientX - active.x, event.clientY - active.y) < dragThresholdPx) {
            pickFace(event, scene, onFace);
        }
    }

    return <div className="appearance-viewport">
        <canvas aria-label={label} title={help} tabIndex={0} ref={canvas}
            width={size.width} height={size.height} style={{ visibility: scene && !error ? 'visible' : 'hidden' }}
            onPointerDown={start} onPointerMove={e => dragView(drag.current, e, setView)} onPointerUp={end}
            onPointerCancel={clear} onLostPointerCapture={clear}
            onKeyDown={event => keyboardView(event, view, axis, setView)}/>
        {message && <div className="appearance-notice" role={error ? 'alert' : 'status'}>{message}</div>}
    </div>;
}
