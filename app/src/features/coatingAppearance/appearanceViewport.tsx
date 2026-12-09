import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useWindowVisible } from '../../components/windows/windowVisibility.js';
import type en from '../../constants/locales/en.js';
import { createAppearancePicker, renderAppearance, type AppearanceProbe, type AppearanceScene } from './renderer.js';
import { appearanceResolution, releaseAppearanceRenderer, type AppearanceBackend } from './presentation.js';
import type { OrbitAxis } from './orbit.js';
import type { AppearanceView } from './camera.js';
import { canvasBounds, canvasPoint, useAppearanceViewportInput } from './appearanceViewportInput.js';

interface Props {
    scene: AppearanceScene | null;
    view: AppearanceView;
    axis: OrbitAxis;
    onBackend: (value: AppearanceBackend) => void;
    setView: (change: Partial<AppearanceView>) => void;
    onFace: (id: string) => void;
    label: string;
    help: string;
    words: typeof en.coatingAppearance;
    message: string | null;
    error: boolean;
}
type Picker = ReturnType<typeof createAppearancePicker>;
type Reading = { viewId: symbol; hit: AppearanceProbe | null; keyboard: boolean };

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
    return { canvas, size, hasViewport };
}

function probePointer(event: PointerEvent<HTMLCanvasElement>, pick?: Picker) {
    if (!pick) return null;
    const target = event.currentTarget, bounds = canvasBounds(target);
    if (!bounds) return null;
    const [x, y] = canvasPoint(target, bounds, event);
    return pick(x, y);
}

function useAppearanceProbe(scene: Props['scene'], size: { width: number; height: number }, words: Props['words']) {
    const probe = useMemo(() => scene ? { pick: createAppearancePicker(scene, size.width, size.height), id: Symbol() } : null,
        [scene, size]);
    const [reading, setReading] = useState<Reading | null>(null);
    const cad = scene?.settings.shape === 'cad' ? scene.cad : null;
    const surfaceNames = useMemo(() => new Map<string, string>(cad
        ? cad.faces.map(({ id }, index) => [id, words.numberedFace(index + 1)])
        : [['front', words.frontFace], ['back', words.rearFace], ['rim', words.rim]]), [cad, words]);
    const current = reading?.viewId === probe?.id ? reading : null;
    const hit = current?.hit;
    const text = hit ? words.viewAngle(surfaceNames.get(hit.faceId) ?? words.face, hit.angleDeg) : words.probeNoHit;
    function show(hit: AppearanceProbe | null, keyboard = false) {
        setReading(probe && (hit || keyboard) ? { viewId: probe.id, hit, keyboard } : null);
    }
    return {
        pick: probe?.pick, pickCad: cad ? probe?.pick : undefined, show, clear: () => setReading(null),
        text: current ? text : null, announcement: current?.keyboard ? text : null,
    };
}

export function AppearanceViewport({ scene, view, axis, setView, onFace, onBackend, label, help, words, message, error }: Props) {
    const { canvas, size, hasViewport } = useRayCanvas(scene, onBackend);
    const probe = useAppearanceProbe(hasViewport && !error ? scene : null, size, words);
    const input = useAppearanceViewportInput(canvas, view, axis, setView);
    function start(event: PointerEvent<HTMLCanvasElement>) {
        if (input.start(event)) probe.clear();
    }
    function move(event: PointerEvent<HTMLCanvasElement>) {
        if (input.move(event)) return;
        if (probe.pick && event.isPrimary && !event.buttons) probe.show(probePointer(event, probe.pick));
    }
    function end(event: PointerEvent<HTMLCanvasElement>) {
        if (!input.end(event)) return;
        const hit = probePointer(event, probe.pickCad);
        if (hit) onFace(hit.faceId);
    }
    function keyDown(event: KeyboardEvent<HTMLCanvasElement>) {
        if (event.key === 'Enter' && probe.pick && !input.isDragging()) {
            event.preventDefault();
            probe.show(probe.pick(size.width / 2, size.height / 2), true);
            return;
        }
        input.key(event);
    }

    return <div className="appearance-viewport">
        <canvas aria-label={label} aria-description={help} aria-keyshortcuts="Enter" tabIndex={0} ref={canvas}
            width={size.width} height={size.height} style={{ visibility: scene && !error ? 'visible' : 'hidden' }}
            onPointerDown={start} onPointerMove={move} onPointerUp={end}
            onPointerLeave={probe.clear} onBlur={probe.clear}
            onPointerCancel={input.cancel} onLostPointerCapture={input.cancel}
            onKeyDown={keyDown}/>
        {message && <div className="appearance-notice" role={error ? 'alert' : 'status'}>{message}</div>}
        {probe.text && <div className="appearance-view-angle" aria-hidden={!!probe.announcement}>{probe.text}</div>}
        <div className="appearance-view-angle-announcement" aria-live="polite" aria-atomic="true">{probe.announcement}</div>
    </div>;
}
