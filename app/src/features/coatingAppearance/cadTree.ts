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

function triangleCoordinates(model: CadModel) {
    const count = model.indices.length / 3;
    const bounds = new Float64Array(count * 6);
    const centers = new Float64Array(count * 3);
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
            centers[triangle * 3 + axis] = (a + b + c) / 3;
        }
    }
    return { centers, bounds };
}

function buildTree(model: CadModel, order: Uint32Array): Branch {
    const { bounds, centers } = triangleCoordinates(model);
    function branch(start: number, end: number): Branch {
        const box = emptyBox();
        for (let i = start; i < end; i++) {
            const offset = 6 * order[i]!;
            for (let axis = 0; axis < 3; axis++) {
                box.min[axis] = Math.min(box.min[axis]!, bounds[offset + axis]!);
                box.max[axis] = Math.max(box.max[axis]!, bounds[offset + 3 + axis]!);
            }
        }
        const node: Branch = { ...box, start, end };
        if (end - start <= 8) return node;
        const widths = box.max.map((value, i) => value - box.min[i]!);
        const axis = widths.indexOf(Math.max(...widths));
        order.subarray(start, end).sort((a, b) => centers[3 * a + axis]! - centers[3 * b + axis]!);
        const middle = start + Math.floor((end - start) / 2);
        node.children = [branch(start, middle), branch(middle, end)];
        return node;
    }
    return branch(0, order.length);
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
