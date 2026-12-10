import { dimensions, type Geometry, type Row, type XY } from './model.js';
import { observeResize } from '../../../ui/observeResize.js';

declare const React: typeof import('react');
const { useEffect, useRef, useState } = React;

const home = { zoom: 1, offset: [0, 0] as XY };
const margin = { left: 40, right: 24, top: 20, bottom: 34 };
type Camera = typeof home;
type Frame = ReturnType<typeof plateFrame>;
export type Edge = 'x-' | 'x+' | 'y-' | 'y+' | 'radius';
type Movement = { type: 'point'; id: string } | { type: 'edge'; edge: Edge } | { type: 'pan' };
type Drag = Movement & { start: XY; frame: Frame; camera: Camera };
type Ghost = { id: string; xy: XY };

function baseScale(geometry: Geometry, size: XY) {
    const [width, height] = dimensions(geometry);
    return Math.min(Math.max(1, size[0] - margin.left - margin.right) / width,
        Math.max(1, size[1] - margin.top - margin.bottom) / height);
}

export function plateFrame(geometry: Geometry, size: XY, camera: Camera = home) {
    const scale = baseScale(geometry, size) * camera.zoom;
    const [cx, cy] = camera.offset;
    // Center the substrate inside the axis margins, with one SVG unit per CSS pixel.
    const left = -(size[0] + margin.left - margin.right) / 2;
    const top = -(size[1] + margin.top - margin.bottom) / 2;
    const viewBox = [left, top, ...size].join(' ');
    return { scale, viewBox, x: (value: number) => cx + scale * value, y: (value: number) => cy - scale * value,
        toWorld: ([x, y]: XY): XY => [(x - cx) / scale, (cy - y) / scale] };
}

export function zoomAt(camera: Camera, anchor: XY, factor: number): Camera {
    const zoom = Math.max(0.25, Math.min(16, camera.zoom * factor));
    const ratio = zoom / camera.zoom;
    const offset = camera.offset.map((value, i) => anchor[i]! + (value - anchor[i]!) * ratio) as XY;
    return { zoom, offset };
}

const tenths = (value: number) => Math.round(value * 10) / 10;
export function dragEdge(geometry: Geometry, edge: Edge, from: XY, to: XY): Geometry {
    if (edge === 'radius') {
        const delta = Math.hypot(...to) - Math.hypot(...from);
        return { ...geometry, width: Math.max(0.1, tenths(geometry.width + 2 * delta)) };
    }
    const axis = edge.startsWith('x') ? 0 : 1;
    const dimension = axis === 0 ? 'width' : 'height';
    const sign = edge.endsWith('+') ? 1 : -1;
    const delta = to[axis] - from[axis];
    return { ...geometry, [dimension]: Math.max(0.1, tenths(geometry[dimension] + 2 * sign * delta)) };
}

function pointerInSvg(svg: SVGSVGElement, event: { clientX: number; clientY: number }): XY {
    const matrix = svg.getScreenCTM();
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const position = matrix ? point.matrixTransform(matrix.inverse()) : point;
    return [position.x, position.y];
}
function movement(target: Element, middle: boolean): Movement {
    if (middle) return { type: 'pan' };
    const id = target.closest<SVGElement>('[data-position]')?.dataset.position;
    if (id) return { type: 'point', id };
    const edge = target.closest<SVGElement>('[data-edge]')?.dataset.edge as Edge | undefined;
    return edge ? { type: 'edge', edge } : { type: 'pan' };
}

function useWheelZoom(svg: React.RefObject<SVGSVGElement | null>, drag: React.RefObject<Drag | null>,
    setCamera: React.Dispatch<React.SetStateAction<Camera>>) {
    useEffect(() => {
        const element = svg.current;
        if (!element) return;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            if (drag.current) return;
            const anchor = pointerInSvg(element, event);
            const step = event.deltaMode ? event.deltaY * 20 : event.deltaY;
            setCamera(view => zoomAt(view, anchor, Math.exp(-step / 350)));
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, [svg, drag, setCamera]);
}

type Props = {
    geometry: Geometry; selected?: Row; armed: boolean;
    choose: (id: string) => void; place: (id: string, xy: XY) => boolean;
    resize: (geometry: Geometry) => boolean;
};

function usePlotSize() {
    const container = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState<XY>([0, 0]);
    useEffect(() => {
        const observer = observeResize(container.current, ([entry]) => {
            if (entry) setSize([entry.contentRect.width, entry.contentRect.height]);
        });
        return () => observer?.disconnect();
    }, []);
    return { container, size };
}

export function usePlateViewport({ geometry, selected, armed, choose, place, resize }: Props) {
    const svg = useRef<SVGSVGElement>(null);
    const drag = useRef<Drag | null>(null);
    const [camera, setCamera] = useState(home);
    const [ghost, setGhost] = useState<Ghost | null>(null);
    const [preview, setPreview] = useState<Geometry | null>(null);
    const { container, size } = usePlotSize();
    const frame = plateFrame(geometry, size, camera);
    useWheelZoom(svg, drag, setCamera);

    function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
        if (event.button !== 0 && event.button !== 1) return;
        const start = pointerInSvg(event.currentTarget, event);
        const kind = movement(event.target as SVGElement, event.button === 1);
        event.preventDefault();
        if (armed && selected && event.button === 0) {
            place(selected.id, frame.toWorld(start).map(tenths) as XY);
            return;
        }
        drag.current = { ...kind, start, frame, camera };
        event.currentTarget.setPointerCapture(event.pointerId);
    }
    function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
        const active = drag.current;
        if (!active) return;
        const point = pointerInSvg(event.currentTarget, event);
        if (active.type === 'pan') {
            const offset = active.camera.offset.map((value, i) => value + point[i]! - active.start[i]!) as XY;
            setCamera({ ...active.camera, offset });
        } else if (active.type === 'edge') {
            setPreview(dragEdge(geometry, active.edge, active.frame.toWorld(active.start), active.frame.toWorld(point)));
        } else {
            setGhost({ id: active.id, xy: active.frame.toWorld(point).map(tenths) as XY });
        }
    }
    function clear() { drag.current = null; setGhost(null); setPreview(null); }
    function onPointerUp(event: React.PointerEvent<SVGSVGElement>) {
        const active = drag.current;
        clear();
        if (!active) return;
        const point = pointerInSvg(event.currentTarget, event);
        const moved = Math.hypot(point[0] - active.start[0], point[1] - active.start[1]) >= 2;
        if (active.type === 'point') {
            if (moved) place(active.id, active.frame.toWorld(point).map(tenths) as XY);
            else choose(active.id);
        } else if (active.type === 'edge' && moved) {
            const next = dragEdge(geometry, active.edge, active.frame.toWorld(active.start), active.frame.toWorld(point));
            if (resize(next)) setCamera({ ...active.camera, zoom: active.frame.scale / baseScale(next, size) });
        }
    }
    return {
        frame, ghost, container, outline: preview ?? geometry,
        reset: () => setCamera(home),
        zoom: (factor: number) => setCamera(view => zoomAt(view, [0, 0], factor)),
        handlers: { ref: svg, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: clear, onLostPointerCapture: clear },
    };
}
