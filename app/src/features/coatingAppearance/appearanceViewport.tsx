import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useWindowVisible } from '../../components/windows/windowVisibility.js';
import { pickAppearanceFace, renderAppearance, type AppearanceScene } from './renderer.js';
import { appearanceResolution, releaseAppearanceRenderer, type AppearanceBackend } from './presentation.js';
import { rotateLockedView, type OrbitAxis, type ViewAngles } from './orbit.js';

type View = ViewAngles & { zoom: number };
interface Props {
    scene: AppearanceScene | null;
    view: View;
    axis: OrbitAxis;
    onBackend: (value: AppearanceBackend) => void;
    setView: (change: Partial<View>) => void;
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
    view: View;
    axis: OrbitAxis;
    moved: boolean;
}

const clampPitch = (pitch: number) => Math.max(-89, Math.min(89, pitch));
const wrapAngle = (angle: number) => ((angle + 180) % 360 + 360) % 360 - 180;
const clampZoom = (value: number) => Math.max(0.35, Math.min(3, value));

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

type CanvasRef = RefObject<HTMLCanvasElement | null>;

function useWheelZoom(canvas: CanvasRef, view: View, setView: Props['setView']) {
    const setViewRef = useRef(setView);
    const zoomRef = useRef(view.zoom);
    setViewRef.current = setView;
    zoomRef.current = view.zoom;
    useEffect(() => {
        const element = canvas.current;
        if (!element) return;
        function wheel(event: WheelEvent) {
            event.preventDefault();
            const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
            const zoom = clampZoom(zoomRef.current * Math.exp(-delta * .001));
            zoomRef.current = zoom;
            setViewRef.current({ zoom });
        }
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, [canvas]);
}

function orbitDelta(start: Drag | null, event: PointerEvent<HTMLCanvasElement>, setView: Props['setView']) {
    if (!start || start.pointer !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 3) return;
    start.moved = true;
    if (start.axis === 'free') {
        setView({ yawDeg: wrapAngle(start.view.yawDeg + dx * .45), pitchDeg: clampPitch(start.view.pitchDeg + dy * .45) });
    } else {
        const angle = start.axis === 'x' ? dy : dx;
        setView(rotateLockedView(start.view, start.axis, angle * .45));
    }
}

function pickFace(event: PointerEvent<HTMLCanvasElement>, scene: Props['scene'], onFace: Props['onFace']) {
    if (scene?.settings.shape !== 'cad') return;
    const target = event.currentTarget, bounds = target.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * target.width / bounds.width;
    const y = (event.clientY - bounds.top) * target.height / bounds.height;
    const face = pickAppearanceFace(scene, target.width, target.height, x, y);
    if (face) onFace(face);
}

function keyboardView(event: KeyboardEvent, view: View, axis: OrbitAxis, setView: Props['setView']) {
    const delta = event.shiftKey ? 15 : 5;
    const axisSteps: Record<string, number> = { ArrowRight: delta, ArrowUp: delta, ArrowLeft: -delta, ArrowDown: -delta };
    if (axis !== 'free' && axisSteps[event.key]) {
        event.preventDefault();
        setView(rotateLockedView(view, axis, axisSteps[event.key]!));
        return;
    }
    const keys: Record<string, Partial<View>> = {
        ArrowLeft: { yawDeg: wrapAngle(view.yawDeg - delta) },
        ArrowRight: { yawDeg: wrapAngle(view.yawDeg + delta) },
        ArrowUp: { pitchDeg: clampPitch(view.pitchDeg + delta) },
        ArrowDown: { pitchDeg: clampPitch(view.pitchDeg - delta) },
        '+': { zoom: clampZoom(view.zoom * 1.15) }, '-': { zoom: clampZoom(view.zoom / 1.15) },
    };
    if (keys[event.key]) { event.preventDefault(); setView(keys[event.key]!); }
}

export function AppearanceViewport({ scene, view, axis, setView, onFace, onBackend, label, help, message, error }: Props) {
    const { canvas, size } = useRayCanvas(scene, onBackend);
    const drag = useRef<Drag | null>(null);
    useWheelZoom(canvas, view, setView);
    function start(event: PointerEvent<HTMLCanvasElement>) {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY,
            view, axis, moved: false };
    }
    function end(event: PointerEvent<HTMLCanvasElement>) {
        if (drag.current?.pointer !== event.pointerId) return;
        if (!drag.current.moved) pickFace(event, scene, onFace);
        drag.current = null;
    }

    return <div className="appearance-viewport">
        <canvas aria-label={label} title={help} tabIndex={0} ref={canvas}
            width={size.width} height={size.height} style={{ visibility: scene && !error ? 'visible' : 'hidden' }}
            onPointerDown={start} onPointerMove={e => orbitDelta(drag.current, e, setView)} onPointerUp={end}
            onLostPointerCapture={() => { drag.current = null; }}
            onKeyDown={event => keyboardView(event, view, axis, setView)}/>
        {message && <div className="appearance-notice" role={error ? 'alert' : 'status'}>{message}</div>}
    </div>;
}
