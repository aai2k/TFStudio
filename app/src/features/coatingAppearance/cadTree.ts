import type { CadModel, CadPoint } from './cadModel';

export interface Box {
    min: CadPoint;
    max: CadPoint;
}

export interface Branch extends Box {
    children?: [Branch, Branch];
    start: number;
    end: number;
}

function emptyBox(): Box {
    return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
}

function triangleBounds(model: CadModel) {
    const count = model.indices.length / 3;
    const bounds = new Float64Array(count * 6);
    for (let triangle = 0; triangle < count; triangle++) {
        const first = 3 * model.indices[3 * triangle]!;
        const second = 3 * model.indices[3 * triangle + 1]!;
        const third = 3 * model.indices[3 * triangle + 2]!;
        for (let axis = 0; axis < 3; axis++) {
            const a = model.positions[first + axis]!;
            const b = model.positions[second + axis]!;
            const c = model.positions[third + axis]!;
            bounds[triangle * 6 + axis] = Math.min(a, b, c);
            bounds[triangle * 6 + axis + 3] = Math.max(a, b, c);
        }
    }
    return bounds;
}

// The GPU also reads these leaf ranges. Keep both traversals bounded on skewed meshes.
const leafSize = 8;
const binCount = 12;

function includeTriangle(box: Box, bounds: Float64Array, offset: number) {
    for (let axis = 0; axis < 3; axis++) {
        box.min[axis] = Math.min(box.min[axis]!, bounds[offset + axis]!);
        box.max[axis] = Math.max(box.max[axis]!, bounds[offset + 3 + axis]!);
    }
}

interface Bin extends Box {
    count: number;
    leftCost: number;
}

function merge(total: Box, bin: Bin) {
    for (let axis = 0; axis < 3; axis++) {
        total.min[axis] = Math.min(total.min[axis]!, bin.min[axis]!);
        total.max[axis] = Math.max(total.max[axis]!, bin.max[axis]!);
    }
}

// Binned surface area heuristic (Physically Based Rendering, 4th ed., §7.3.2).
// The parent area and factor of two are constant across all candidate splits.
function cost(box: Box, count: number) {
    if (!count) return Infinity;
    const x = box.max[0] - box.min[0], y = box.max[1] - box.min[1], z = box.max[2] - box.min[2];
    return count * (x * y + y * z + z * x);
}

function scoreSplits(bins: Bin[]) {
    const left = emptyBox(), right = emptyBox();
    let leftCount = 0, rightCount = 0;
    for (let i = 0; i < binCount - 1; i++) {
        const bin = bins[i]!;
        merge(left, bin);
        leftCount += bin.count;
        bin.leftCost = cost(left, leftCount);
    }
    let best = Infinity, boundary = 0;
    for (let i = binCount - 1; i > 0; i--) {
        const bin = bins[i]!;
        merge(right, bin);
        rightCount += bin.count;
        const value = bins[i - 1]!.leftCost + cost(right, rightCount);
        if (value < best) {
            best = value;
            boundary = i;
        }
    }
    return { best, boundary };
}

function binIndex(bounds: Float64Array, offset: number, min: number, scale: number) {
    // Use the center of the triangle bounds, relative to the node's local origin.
    const center = (bounds[offset]! - min) * 0.5 + (bounds[offset + 3]! - min) * 0.5;
    return Math.min(binCount - 1, Math.floor(center * scale));
}

interface Splitter {
    bounds: Float64Array;
    order: Uint32Array;
    bins: Bin[];
    scratch: Uint32Array;
}

function evaluateAxis({ bounds, bins, order }: Splitter, node: Branch, axis: number, scale: number) {
    for (const bin of bins) {
        bin.count = 0;
        bin.min.fill(Infinity);
        bin.max.fill(-Infinity);
    }
    for (let i = node.start; i < node.end; i++) {
        const offset = 6 * order[i]!;
        const bin = bins[binIndex(bounds, offset + axis, node.min[axis]!, scale)]!;
        bin.count++;
        includeTriangle(bin, bounds, offset);
    }
    return scoreSplits(bins);
}

function partition(splitter: Splitter, node: Branch) {
    let best = Infinity, axis = -1, scale = 0, boundary = 0;
    for (let i = 0; i < 3; i++) {
        const factor = binCount / (node.max[i]! - node.min[i]!);
        if (!Number.isFinite(factor) || !factor) continue;
        const candidate = evaluateAxis(splitter, node, i, factor);
        if (candidate.best < best) {
            best = candidate.best;
            axis = i;
            scale = factor;
            boundary = candidate.boundary;
        }
    }
    if (axis < 0) return node.start;
    // A stable partition keeps coincident triangles in source order for first-hit ties.
    const { bounds, order, scratch } = splitter;
    let middle = node.start, right = 0;
    for (let i = node.start; i < node.end; i++) {
        const triangle = order[i]!;
        if (binIndex(bounds, 6 * triangle + axis, node.min[axis]!, scale) < boundary) order[middle++] = triangle;
        else scratch[right++] = triangle;
    }
    order.set(scratch.subarray(0, right), middle);
    return middle;
}

function buildTree(model: CadModel, order: Uint32Array): Branch {
    const bounds = triangleBounds(model);
    const bins = Array.from({ length: binCount }, () => ({ ...emptyBox(), count: 0, leftCost: 0 }));
    const splitter = { bounds, order, bins, scratch: new Uint32Array(order.length) };
    // Reserve room for a balanced subdivision after up to eight extra levels of skew.
    const maxDepth = Math.ceil(Math.log2(order.length / leafSize)) + 8;
    function branch(start: number, end: number, depth: number): Branch {
        const node: Branch = { ...emptyBox(), start, end };
        for (let i = start; i < end; i++) includeTriangle(node, bounds, 6 * order[i]!);
        if (end - start <= leafSize) return node;
        let middle = partition(splitter, node);
        const capacity = leafSize * 2 ** (maxDepth - depth - 1);
        if (middle === start || Math.max(middle - start, end - middle) > capacity) {
            middle = start + Math.floor((end - start) / 2);
        }
        node.children = [branch(start, middle, depth + 1), branch(middle, end, depth + 1)];
        return node;
    }
    return branch(0, order.length, 0);
}

interface CadTree {
    root: Branch;
    order: Uint32Array;
    faceByTriangle: Uint32Array;
}

const trees = new WeakMap<CadModel, CadTree>();
const triangleFaces = new WeakMap<CadModel, Uint32Array>();

export function cadTriangleFaces(model: CadModel): Uint32Array {
    const cached = triangleFaces.get(model);
    if (cached) return cached;
    const faces = new Uint32Array(model.indices.length / 3);
    model.faces.forEach((face, i) => faces.fill(i, face.start / 3, (face.start + face.count) / 3));
    triangleFaces.set(model, faces);
    return faces;
}

export function cadTriangleTree(model: CadModel): CadTree {
    const cached = trees.get(model);
    if (cached) return cached;
    const triangleCount = model.indices.length / 3;
    const order = Uint32Array.from({ length: triangleCount }, (_, index) => index);
    const tree = { root: buildTree(model, order), order, faceByTriangle: cadTriangleFaces(model) };
    trees.set(model, tree);
    return tree;
}
