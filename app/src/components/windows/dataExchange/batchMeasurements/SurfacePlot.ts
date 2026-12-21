import { observeMapResize } from '../../../ui/mapResize.js';
import { useWindowVisible } from '../../windowVisibility.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import { dimensions, number, type Geometry, type XY } from './model.js';
import { sliceContour, type Point, type Triangle } from './surfaceModel.js';
import { color, legendLabels, palette, surfaceRange } from './surfaceScale.js';

declare const React: typeof import('react');
const { createElement: h, useLayoutEffect, useRef, useState } = React;
type Projected = { x: number; y: number; depth: number };
type Project = (value: Point) => Projected;
type Scene = { geometry: Geometry; triangles: Triangle[]; points: Point[]; unit: string; distanceUnit: string;
    three: boolean; contours: boolean; markers: boolean; c: Palette };
const orbitDefault: XY = [-0.65, 0.59];

function projection({ w, h, size, range, orbit, three }: { w: number; h: number; size: XY; range: XY; orbit: XY; three: boolean }): Project {
    const [width, height] = size, [yaw, tilt] = orbit;
    const centerX = (w - 25) / 2, centerY = h / 2;
    const plotW = Math.max(10, w - 113), plotH = Math.max(10, h - 58);
    if (!three) {
        const scale = Math.min(plotW / width, plotH / height);
        return p => ({ x: centerX + scale * p.x, y: centerY - scale * p.y, depth: 0 });
    }
    const cos = Math.cos(yaw), sin = Math.sin(yaw), flat = Math.sin(tilt), rise = Math.cos(tilt);
    const relief = Math.max(width, height) / 3;
    const horizontal = width * Math.abs(cos) + height * Math.abs(sin);
    const depth = width * Math.abs(sin) + height * Math.abs(cos);
    const scale = Math.min(plotW / horizontal, plotH / (depth * flat + relief * rise));
    return p => {
        const near = sin * p.x - cos * p.y;
        const z = range[0] === range[1] ? 0 : relief * ((p.z - range[0]) / (range[1] - range[0]) - 0.5);
        return { x: centerX + scale * (cos * p.x + sin * p.y), y: centerY + scale * (near * flat - z * rise), depth: near };
    };
}

function path(ctx: CanvasRenderingContext2D, points: Projected[], close = false) {
    ctx.beginPath();
    ctx.moveTo(points[0]!.x, points[0]!.y);
    for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
    if (close) ctx.closePath();
}

function floor(ctx: CanvasRenderingContext2D, scene: Scene, project: Project, z: number) {
    const [w, h] = dimensions(scene.geometry);
    const boundary: XY[] = scene.geometry.shape === 'circle'
        ? Array.from({ length: 96 }, (_, i) => [w / 2 * Math.cos(i * Math.PI / 48), w / 2 * Math.sin(i * Math.PI / 48)])
        : [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    path(ctx, boundary.map(([x, y]) => project({ x, y, z })), true);
    ctx.fillStyle = scene.c.panel; ctx.fill();
    ctx.strokeStyle = scene.c.textDim; ctx.stroke();
    ctx.fillStyle = scene.c.text; ctx.font = '11px system-ui';
    const xAxis = project({ x: w / 2, y: -h / 2, z }), yAxis = project({ x: -w / 2, y: h / 2, z });
    ctx.fillText('x (' + scene.distanceUnit + ')', xAxis.x - 18, xAxis.y + 16);
    ctx.fillText('y (' + scene.distanceUnit + ')', yAxis.x - 12, yAxis.y - 7);
    if (scene.three) return;
    for (const fraction of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const x = w * fraction, y = h * fraction;
        const xx = project({ x, y: -h / 2, z }), yy = project({ x: -w / 2, y, z });
        ctx.fillText(number(x, 2), xx.x - 9, xx.y + (fraction === 0.5 ? 29 : 14));
        ctx.textAlign = 'right'; ctx.fillText(number(y, 2), yy.x - 5, yy.y + 4); ctx.textAlign = 'left';
    }
}

function drawTriangles(ctx: CanvasRenderingContext2D, scene: Scene, project: Project, range: XY) {
    const faces = scene.triangles.map(triangle => ({ triangle, points: triangle.map(project) }));
    if (scene.three) faces.sort((a, b) => a.points.reduce((sum, p, i) => sum + p.depth - b.points[i]!.depth, 0));
    for (const { triangle, points } of faces) {
        const z = (triangle[0].z + triangle[1].z + triangle[2].z) / 3;
        path(ctx, points, true);
        ctx.fillStyle = ctx.strokeStyle = color(z, range);
        ctx.lineWidth = 0.65; ctx.fill(); ctx.stroke();
        if (!scene.contours || range[0] === range[1]) continue;
        ctx.strokeStyle = 'rgba(16, 25, 40, 0.62)';
        ctx.lineWidth = 1;
        for (let i = 1; i <= 5; i++) {
            const level = range[0] + i * (range[1] - range[0]) / 6;
            const segment = sliceContour(triangle, level);
            if (segment.length === 2) {
                path(ctx, segment.map(([x, y]) => project({ x, y, z: level })));
                ctx.stroke();
            }
        }
    }
}

function drawLegend(ctx: CanvasRenderingContext2D, w: number, h: number, labels: ReturnType<typeof legendLabels>, scene: Scene) {
    const x = w - 66, top = h * 0.18, height = h * 0.64;
    const gradient = ctx.createLinearGradient(0, top + height, 0, top);
    palette.forEach((value, i) => gradient.addColorStop(i / (palette.length - 1), value));
    ctx.fillStyle = labels.length === 1 ? palette[2]! : gradient;
    ctx.fillRect(x, top, 9, height);
    ctx.fillStyle = scene.c.text;
    ctx.fillText(scene.unit, x, top - 8);
    for (const { text, fraction } of labels) {
        ctx.fillText(text, x + 13, top + (1 - fraction) * height + 4);
    }
}

function draw(canvas: HTMLCanvasElement, scene: Scene, orbit: XY) {
    const { width: w, height: h } = canvas.getBoundingClientRect();
    if (w < 45 || h < 45) return;
    const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
    canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    const range = surfaceRange(scene.points, scene.triangles);
    ctx.font = '11px system-ui';
    const labels = legendLabels(range);
    const labelWidth = Math.max(...labels.map(label => ctx.measureText(label.text).width));
    const plotWidth = w - Math.max(0, Math.ceil(labelWidth) - 48);
    const project = projection({ w: plotWidth, h, size: dimensions(scene.geometry), range, orbit, three: scene.three });
    floor(ctx, scene, project, range[0]);
    drawTriangles(ctx, scene, project, range);
    if (scene.markers) for (const p of scene.points) {
        const point = project(p);
        ctx.beginPath(); ctx.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = scene.c.bg; ctx.strokeStyle = scene.c.text; ctx.fill(); ctx.stroke();
    }
    drawLegend(ctx, plotWidth, h, labels, scene);
}

export function SurfacePlot({ label, ...scene }: Scene & { label: string }) {
    const visible = useWindowVisible();
    const ref = useRef<HTMLCanvasElement>(null);
    const drag = useRef<{ pointer: XY; angles: XY } | null>(null);
    const [orbit, setOrbit] = useState<XY>(orbitDefault);
    useLayoutEffect(() => {
        const canvas = ref.current;
        if (!canvas || !visible) return;
        return observeMapResize(canvas, () => draw(canvas, scene, orbit));
    }, [visible, scene.geometry, scene.triangles, scene.points, scene.unit, scene.distanceUnit, scene.three, scene.contours, scene.markers, scene.c, orbit]);
    function rotate([yaw, tilt]: XY, x: number, y: number) {
        setOrbit([yaw + x, Math.max(0.15, Math.min(1.45, tilt + y))]);
    }
    return h('canvas', { ref, className: 'bm-surface-canvas', 'aria-label': label, tabIndex: scene.three ? 0 : -1,
        style: scene.three ? { backgroundColor: scene.c.panel, cursor: 'grab', touchAction: 'none' } : undefined,
        onPointerDown: event => {
            if (!scene.three || event.button !== 0) return;
            drag.current = { pointer: [event.clientX, event.clientY], angles: orbit };
            event.currentTarget.setPointerCapture(event.pointerId);
        },
        onPointerMove: event => {
            const start = drag.current;
            if (start) rotate(start.angles, (event.clientX - start.pointer[0]) / 80, (event.clientY - start.pointer[1]) / 100);
        },
        onPointerUp: () => { drag.current = null; }, onPointerCancel: () => { drag.current = null; },
        onDoubleClick: () => setOrbit(orbitDefault),
        onKeyDown: event => {
            if (!scene.three) return;
            const offset: Record<string, XY> = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] };
            const step = offset[event.key];
            if (step) { event.preventDefault(); rotate(orbit, ...step); }
        },
    });
}
