import { rotateFreeView, rotateLockedView, type OrbitAxis, type ViewAngles } from './orbit.js';
import type { Vec3 } from './rays.js';

export interface AppearanceView extends ViewAngles {
    zoom: number;
    /** Projection offsets right and up, in unzoomed viewport short-side units. */
    panX: number;
    panY: number;
    /** STEP orbit center relative to the center of the part's bounds, in millimetres. */
    cadPivotMm: Vec3 | null;
}
type ViewportSize = { width: number; height: number };

export const defaultAppearanceView: AppearanceView = {
    yawDeg: -30, pitchDeg: 14, rollDeg: 0, zoom: 1.04, panX: 0, panY: 0, cadPivotMm: null,
};

export const softboxView = { ...defaultAppearanceView, yawDeg: -37, pitchDeg: -33, rollDeg: -56 };

export const appearanceZoomLimits = { min: .1, max: 50 } as const;
const clampAppearanceZoom = (value: number) =>
    Math.max(appearanceZoomLimits.min, Math.min(appearanceZoomLimits.max, value));

const viewAzimuths = { front: 0, rear: 180, edge: 90 };

export function alignedView(side: keyof typeof viewAzimuths, sampleTiltDeg: number) {
    const view = { yawDeg: viewAzimuths[side], pitchDeg: 0, rollDeg: 0 };
    // Cancel the scene-to-part rotation in directionFrame without moving the part under the lamp.
    const angles = rotateLockedView(view, 'x', -sampleTiltDeg);
    return { ...angles, panX: 0, panY: 0, cadPivotMm: null };
}

export function appearanceProjection(view: AppearanceView, radius: number, { width, height }: ViewportSize) {
    const spanMm = 2.7 * radius;
    return {
        distance: 3.6 * radius,
        pixelMm: spanMm / (Math.min(width, height) * view.zoom),
        panMm: [view.panX * spanMm, view.panY * spanMm] as const,
    };
}

export function panAppearanceView(view: AppearanceView, dx: number, dy: number, { width, height }: ViewportSize) {
    const span = Math.min(width, height) * view.zoom;
    return { panX: view.panX + dx / span, panY: view.panY - dy / span };
}

export function zoomAppearanceAt(view: AppearanceView, factor: number, x: number, y: number, { width, height }: ViewportSize) {
    const zoom = clampAppearanceZoom(view.zoom * factor);
    // Keep the eye and the ray through the cursor fixed, including for hits at different depths.
    const offset = (1 / zoom - 1 / view.zoom) / Math.min(width, height);
    return { zoom, panX: view.panX + (x - width / 2) * offset, panY: view.panY + (height / 2 - y) * offset };
}

export function wheelZoomFactor({ deltaMode, deltaY }: WheelEvent, pageHeight: number) {
    const unit = [1, 16, pageHeight][deltaMode] ?? 1;
    return Math.exp(-deltaY * unit * .002);
}

export function orbitAppearanceDrag(view: AppearanceView, axis: OrbitAxis, dx: number, dy: number) {
    const speed = .45;
    if (axis !== 'free') return rotateLockedView(view, axis, (axis === 'x' ? dy : dx) * speed);
    return rotateFreeView(view, dx * speed, dy * speed);
}

const arrowSteps = new Map<string, readonly [number, number]>([
    ['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]], ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]],
]);
const zoomSteps = new Map([['+', 1.15], ['=', 1.15], ['-', 1 / 1.15]]);

export function keyboardViewChange(view: AppearanceView, axis: OrbitAxis,
    { key, ctrlKey, shiftKey }: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey'>, bounds: ViewportSize | null): Partial<AppearanceView> | null {
    const zoomFactor = zoomSteps.get(key);
    if (zoomFactor) return { zoom: clampAppearanceZoom(view.zoom * zoomFactor) };
    const arrow = arrowSteps.get(key);
    if (!arrow) return null;
    const [x, y] = arrow;
    const speed = shiftKey ? 3 : 1;
    if (ctrlKey) return bounds && panAppearanceView(view, x * 16 * speed, y * 16 * speed, bounds);
    const angle = 5 * speed;
    if (axis !== 'free') return rotateLockedView(view, axis, (x - y) * angle);
    return rotateFreeView(view, x * angle, y * angle);
}
