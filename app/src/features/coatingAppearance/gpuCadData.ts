import type { CadModel, CadPoint } from './cadModel.js';
import { cadTriangleTree, type Branch } from './cadTree.js';

interface TextureShape {
    width: number;
    height: number;
}

function textureShape(texels: number, maxSize: number): TextureShape | null {
    if (texels <= 0 || texels > maxSize * maxSize) return null;
    const width = Math.ceil(Math.sqrt(texels));
    return { width, height: Math.ceil(texels / width) };
}

function nodeCount(branch: Branch): number {
    return branch.children ? 1 + nodeCount(branch.children[0]) + nodeCount(branch.children[1]) : 1;
}

export function gpuCadLayout(model: CadModel, maxSize: number) {
    const triangleCount = model.indices.length / 3;
    const vertexCount = model.positions.length / 3;
    const triangles = textureShape(triangleCount, maxSize);
    // Leaf ranges are stored in the fourth component of a float32 bounds texel.
    if (!triangles || triangleCount > 2 ** 24 || vertexCount * 2 >= maxSize * maxSize) return null;
    const tree = cadTriangleTree(model);
    const nodes = nodeCount(tree.root);
    const geometry = textureShape(2 * (nodes + vertexCount), maxSize);
    if (!geometry) return null;
    return { tree, nodes, geometry, triangles };
}

type Layout = NonNullable<ReturnType<typeof gpuCadLayout>>;

function writeNode(branch: Branch, geometry: Float32Array, node: number, center: CadPoint): number {
    const offset = node * 8;
    for (let axis = 0; axis < 3; axis++) {
        geometry[offset + axis] = branch.min[axis]! - center[axis]!;
        geometry[offset + 4 + axis] = branch.max[axis]! - center[axis]!;
    }
    if (!branch.children) {
        geometry[offset + 3] = branch.start - branch.end;
        geometry[offset + 7] = branch.start;
        return node + 1;
    }
    const right = writeNode(branch.children[0], geometry, node + 1, center);
    const escape = writeNode(branch.children[1], geometry, right, center);
    // The first node after this subtree lets the shader skip it without a per-ray stack.
    geometry[offset + 3] = escape;
    return escape;
}

export function gpuCadBuffers(model: CadModel, layout: Layout) {
    const { geometry, triangles, nodes, tree } = layout;
    const attributes = new Float32Array(4 * geometry.width * geometry.height);
    const center = model.bounds.min.map((min, i) => min + (model.bounds.max[i]! - min) / 2) as CadPoint;
    writeNode(tree.root, attributes, 0, center);
    for (let vertex = 0; vertex < model.positions.length / 3; vertex++) {
        const offset = (nodes + vertex) * 8;
        for (let axis = 0; axis < 3; axis++) {
            attributes[offset + axis] = model.positions[vertex * 3 + axis]! - center[axis]!;
            attributes[offset + 4 + axis] = model.normals[vertex * 3 + axis]!;
        }
    }
    const indices = new Uint32Array(4 * triangles.width * triangles.height);
    tree.order.forEach((triangle, slot) => {
        for (let i = 0; i < 3; i++) indices[slot * 4 + i] = model.indices[triangle * 3 + i]!;
        indices[slot * 4 + 3] = tree.faceByTriangle[triangle]!;
    });
    return { attributes, indices };
}
