import { appearanceProjection, type AppearanceView } from './camera.js';
import type { CadModel } from './cadModel.js';
import { cadTriangleFaces } from './cadTree.js';
import { directionFrame } from './orbit.js';
import { at, difference, dot, type Vec3 } from './rays.js';

type View = AppearanceView & { sampleTiltDeg: number };
type Size = { width: number; height: number };
type MaskTarget = Size & { visible: Uint32Array; depth: Float64Array };

const outlinePx = 2;
const padding = 2 * outlinePx;

function* projectVertices(model: CadModel, view: View, size: Size) {
    const diagonal = difference(model.bounds.max, model.bounds.min);
    const center = at(model.bounds.min, diagonal, .5);
    const radius = Math.hypot(...diagonal) / 2;
    const { distance, pixelMm, panMm } = appearanceProjection(view, radius, size);
    const { forward, right, up } = directionFrame(view.yawDeg, view.pitchDeg, view.sampleTiltDeg, view.rollDeg);
    const focalPx = distance / pixelMm;
    const originX = (size.width + padding) / 2 + panMm[0] / pixelMm;
    const originY = (size.height + padding) / 2 - panMm[1] / pixelMm;
    const { positions } = model;
    const projected = new Float64Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
        const point: Vec3 = [positions[i]! - center[0], positions[i + 1]! - center[1], positions[i + 2]! - center[2]];
        // The entire model lies within a radius of center and the eye is 3.6 radii away.
        const inverseDepth = 1 / (distance - dot(point, forward));
        projected[i] = originX + focalPx * dot(point, right) * inverseDepth;
        projected[i + 1] = originY - focalPx * dot(point, up) * inverseDepth;
        projected[i + 2] = inverseDepth;
        if (i % 3072 === 0) yield;
    }
    return projected;
}

function edge(points: Float64Array, a: number, b: number) {
    const ax = points[a]!, ay = points[a + 1]!;
    const bx = points[b]!, by = points[b + 1]!;
    return { x: ay - by, y: bx - ax, c: ax * by - ay * bx };
}
type Edge = ReturnType<typeof edge>;
const evaluate = (edge: Edge, x: number, y: number) => edge.x * x + edge.y * y + edge.c;

function bounds(a: number, b: number, c: number, limit: number) {
    return [Math.max(0, Math.ceil(Math.min(a, b, c) - .5)),
        Math.min(limit - 1, Math.floor(Math.max(a, b, c) - .5))] as const;
}

function projectedTriangle(points: Float64Array, a: number, b: number, c: number, { width, height }: Size) {
    const [left, right] = bounds(points[a]!, points[b]!, points[c]!, width);
    const [top, bottom] = bounds(points[a + 1]!, points[b + 1]!, points[c + 1]!, height);
    if (left > right || top > bottom) return null;
    const ab = edge(points, a, b), bc = edge(points, b, c), ca = edge(points, c, a);
    const area = evaluate(bc, points[a]!, points[a + 1]!);
    if (area === 0) return null;
    return {
        left, right, top, bottom, ab, bc, ca, sign: Math.sign(area),
        za: points[a + 2]! / area, zb: points[b + 2]! / area, zc: points[c + 2]! / area,
    };
}

function rasterizeRow({ width, depth, visible }: MaskTarget, triangle: NonNullable<ReturnType<typeof projectedTriangle>>,
    y: number, face: number) {
    const { left, right, ab, bc, ca, sign, za, zb, zc } = triangle;
    for (let x = left; x <= right; x++) {
        const wa = evaluate(bc, x + .5, y + .5);
        const wb = evaluate(ca, x + .5, y + .5);
        const wc = evaluate(ab, x + .5, y + .5);
        if (Math.min(sign * wa, sign * wb, sign * wc) < 0) continue;
        const z = za * wa + zb * wb + zc * wc;
        const pixel = y * width + x;
        if (z > depth[pixel]!) {
            depth[pixel] = z;
            visible[pixel] = face;
        }
    }
}

/** Project the tessellation onto pixel centers and record the frontmost face at each one. */
export function* buildCadSelectionMask(model: CadModel, view: View, size: Size): Generator<void, Uint32Array, void> {
    const width = size.width + padding, height = size.height + padding;
    const points = yield* projectVertices(model, view, size);
    const visible = new Uint32Array(width * height);
    // Reciprocal eye depth is affine over a projected triangle. Larger values are nearer.
    const target = { width, height, visible, depth: new Float64Array(visible.length) };
    const { indices } = model;
    const faceByTriangle = cadTriangleFaces(model);
    let pixels = 0;
    for (let i = 0; i < indices.length; i += 3) {
        if (i % 3072 === 0) yield;
        const a = 3 * indices[i]!, b = 3 * indices[i + 1]!, c = 3 * indices[i + 2]!;
        const triangle = projectedTriangle(points, a, b, c, target);
        if (!triangle) continue;
        const face = faceByTriangle[i / 3]! + 1;
        const rowWidth = triangle.right - triangle.left + 1;
        for (let y = triangle.top; y <= triangle.bottom; y++) {
            rasterizeRow(target, triangle, y, face);
            pixels += rowWidth;
            if (pixels >= 8192) {
                pixels = 0;
                yield;
            }
        }
    }
    return visible;
}

export function paintCadSelection(image: ImageData, mask: Uint32Array, model: CadModel, selection: ReadonlySet<string>) {
    const { width, height, data } = image;
    const stride = width + padding;
    const vertical = stride * outlinePx;
    const selected = new Uint8Array(model.faces.length + 1);
    model.faces.forEach((face, i) => { selected[i + 1] = Number(selection.has(face.id)); });
    for (let y = 0; y < height; y++) {
        let pixel = (y + outlinePx) * stride + outlinePx;
        let rgba = y * width * 4;
        for (let x = 0; x < width; x++, pixel++, rgba += 4) {
            const face = mask[pixel]!;
            if (!selected[face]) continue;
            const boundary = mask[pixel - outlinePx] !== face || mask[pixel + outlinePx] !== face
                || mask[pixel - vertical] !== face || mask[pixel + vertical] !== face;
            data[rgba] = 33;
            data[rgba + 1] = 160;
            data[rgba + 2] = 255;
            data[rgba + 3] = boundary ? 255 : 71;
        }
    }
}
