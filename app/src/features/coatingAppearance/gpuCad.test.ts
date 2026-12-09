import { describe, expect, it, vi } from 'vitest';
import { createCadIntersector } from './cadIntersection.js';
import { packCadModel } from './cadModel.js';
import { createGpuCad } from './gpuCad.js';
import { gpuCadBuffers, gpuCadLayout } from './gpuCadData.js';

function steppedFaces() {
    // Deliberately scramble native face order so GPU BVH order differs from coating IDs.
    const zLevels = [7, 0, 10, 4, 17, 1, 15, 2, 8, 13, 3, 5, 6, 9, 12, 14, 11, 16];
    const meshes = zLevels.map(z => ({
        name: 'face',
        attributes: { position: { array: [1e9, 0, z, 1e9 + 1, 0, z, 1e9, 1, z] } },
        index: { array: [0, 1, 2] }, brep_faces: [{ first: 0, last: 0 }],
    }));
    return packCadModel('faces.step', { success: true, meshes });
}

describe('GPU CAD data', () => {
    it('matches double-precision CPU contacts after recentering and reordering the mesh', () => {
        const model = steppedFaces();
        const layout = gpuCadLayout(model, 64)!;
        const { attributes, indices } = gpuCadBuffers(model, layout);
        const cpu = createCadIntersector(model);
        expect(attributes[3]).toBe(layout.nodes); // Root miss skips the complete tree.
        const centerZ = (model.bounds.min[2] + model.bounds.max[2]) / 2;
        for (const eyeZ of [2.4, 7.5, 10.1, 30]) {
            let nearest = Infinity, face = -1;
            for (let node = 0; node < layout.nodes; node++) {
                const count = -attributes[node * 8 + 3]!;
                if (count < 0) continue;
                const start = attributes[node * 8 + 7]!;
                for (let slot = start; slot < start + count; slot++) {
                    const vertex = (layout.nodes + indices[slot * 4]!) * 8;
                    expect(attributes[vertex]).toBe(-0.5);
                    const distance = eyeZ - (attributes[vertex + 2]! + centerZ);
                    if (distance > 0 && distance < nearest) {
                        nearest = distance;
                        face = indices[slot * 4 + 3]!;
                    }
                }
            }
            const hit = cpu([1e9 + 0.25, 0.25, eyeZ], [0, 0, -1])!;
            expect(nearest).toBeCloseTo(hit.distance, 10);
            expect(model.faces[face]!.id).toBe(hit.faceId);
        }
    });

    it('declines models exceeding the hardware dimensions before allocating textures', () => {
        const gl = { MAX_TEXTURE_SIZE: 1, getParameter: () => 4, createTexture: vi.fn() };
        expect(createGpuCad(gl as unknown as WebGL2RenderingContext, steppedFaces())).toBeNull();
        expect(gl.createTexture).not.toHaveBeenCalled();
    });

    it('frees partial GPU allocations and restores the binding when the driver runs out of memory', () => {
        const previous = {};
        const gl = {
            MAX_TEXTURE_SIZE: 1, TEXTURE_BINDING_2D: 2, TEXTURE_2D: 3, NO_ERROR: 0,
            getParameter: (key: number) => key === 1 ? 64 : previous,
            getError: () => 0x0505, createTexture: () => ({}), deleteTexture: vi.fn(),
            bindTexture: vi.fn(), texParameteri: vi.fn(), texStorage2D: vi.fn(),
        };
        expect(createGpuCad(gl as unknown as WebGL2RenderingContext, steppedFaces())).toBeNull();
        expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
        expect(gl.bindTexture).toHaveBeenLastCalledWith(gl.TEXTURE_2D, previous);
    });
});
