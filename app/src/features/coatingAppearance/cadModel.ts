import { at, difference } from './rays.js';

export type CadPoint = [number, number, number];

export interface CadFace {
    id: string;
    partName: string;
    number: number;
    /** Offsets in the combined index buffer. */
    start: number;
    count: number;
}

export interface CadModel {
    name: string;
    positions: Float64Array;
    normals: Float32Array;
    indices: Uint32Array;
    faces: CadFace[];
    bounds: { min: CadPoint; max: CadPoint };
}

export function cadBoundsFrame({ bounds }: CadModel) {
    const diagonal = difference(bounds.max, bounds.min);
    return { center: at(bounds.min, diagonal, .5), radius: Math.hypot(...diagonal) / 2 };
}

interface OcctMesh {
    name: string;
    brep_faces: { first: number; last: number }[];
    attributes: { position: { array: number[] }; normal?: { array: number[] } };
    index: { array: number[] };
}

export interface OcctResult {
    success: boolean;
    meshes?: OcctMesh[];
}

export type CadErrorCode = 'invalidStep' | 'emptyShape' | 'importFailed';

export class CadImportError extends Error {
    constructor(readonly code: CadErrorCode) {
        super(code);
        this.name = 'CadImportError';
    }
}

export type CadWorkerResult = { model: CadModel } | { error: CadErrorCode };

export const stepTessellation = {
    linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: 0.0005, angularDeflection: 0.12,
} as const;

// OCCT applies STEP placements and unit conversion before returning each mesh.
// Keep face ordering even when a topological face has no triangles.
export function packCadModel(name: string, result: OcctResult): CadModel {
    if (!result.success) throw new CadImportError('invalidStep');
    const meshes = result.meshes ?? [];
    const vertexValues = meshes.reduce((sum, mesh) => sum + mesh.attributes.position.array.length, 0);
    const indexCount = meshes.reduce((sum, mesh) => sum + mesh.index.array.length, 0);
    if (!indexCount || !vertexValues) throw new CadImportError('emptyShape');

    // Keep OCCT's double precision for thin faces far from the STEP coordinate origin.
    const positions = new Float64Array(vertexValues);
    const normals = new Float32Array(vertexValues);
    const indices = new Uint32Array(indexCount);
    const faces: CadFace[] = [];
    let vertexStart = 0;
    let indexStart = 0;
    meshes.forEach((mesh, meshIndex) => {
        positions.set(mesh.attributes.position.array, vertexStart);
        if (mesh.attributes.normal) normals.set(mesh.attributes.normal.array, vertexStart);
        const firstVertex = vertexStart / 3;
        mesh.index.array.forEach((vertex, i) => { indices[indexStart + i] = firstVertex + vertex; });
        mesh.brep_faces.forEach(({ first, last }, faceIndex) => {
            if (last < first) return;
            faces.push({
                id: `${meshIndex}:${faceIndex}`, partName: mesh.name, number: faceIndex + 1,
                start: indexStart + first * 3, count: (last - first + 1) * 3,
            });
        });
        vertexStart += mesh.attributes.position.array.length;
        indexStart += mesh.index.array.length;
    });

    const min: CadPoint = [Infinity, Infinity, Infinity];
    const max: CadPoint = [-Infinity, -Infinity, -Infinity];
    for (let axis = 0; axis < 3; axis++) {
        for (let index = axis; index < positions.length; index += 3) {
            min[axis] = Math.min(min[axis]!, positions[index]!);
            max[axis] = Math.max(max[axis]!, positions[index]!);
        }
    }
    if (!min.every(Number.isFinite) || !max.every(Number.isFinite) || !faces.length) {
        throw new CadImportError('emptyShape');
    }
    return { name, positions, normals, indices, faces, bounds: { min, max } };
}
