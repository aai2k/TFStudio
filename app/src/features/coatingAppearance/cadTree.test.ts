import { describe, expect, it } from 'vitest';
import { createCadIntersector } from './cadIntersection';
import { packCadModel } from './cadModel';
import { cadTriangleTree, type Branch } from './cadTree';

function parallelFaces(heights: number[]) {
    const meshes = heights.map(z => ({
        name: 'plane',
        attributes: { position: { array: [0, 0, z, 100, 0, z, 0, 100, z] } },
        index: { array: [0, 1, 2] }, brep_faces: [{ first: 0, last: 0 }],
    }));
    return packCadModel('planes.step', { success: true, meshes });
}

function checkRanges(node: Branch): number {
    expect(node.end).toBeGreaterThan(node.start);
    if (!node.children) {
        expect(node.end - node.start).toBeLessThanOrEqual(8);
        return 0;
    }
    const [left, right] = node.children;
    expect(left.start).toBe(node.start);
    expect(left.end).toBe(right.start);
    expect(right.end).toBe(node.end);
    return 1 + Math.max(checkRanges(left), checkRanges(right));
}

describe('STEP bounding volume hierarchy', () => {
    it('isolates a distant face even when the longest axis spans every triangle', () => {
        const heights = [0.03, 0.06, 1, 0.07, 0.02, 0.05, 0.04, 0, 0.01];
        const model = parallelFaces(heights);
        const { root, order } = cadTriangleTree(model);
        const [cluster, isolated] = root.children!;
        expect(cluster.max[2]).toBe(0.07);
        expect(isolated.min[2]).toBe(1);
        expect([...order.slice(isolated.start, isolated.end)]).toEqual([2]);
        const intersect = createCadIntersector(model);
        expect(intersect([1, 1, 2], [0, 0, -1])).toMatchObject({ faceId: '2:0', distance: 1 });
        expect(intersect([1, 1, 2], [0, 0, -1], 1)).toMatchObject({ faceId: '3:0', distance: 1.93 });
    });

    it('keeps the first coincident face on either side of a split and terminates on identical bounds', () => {
        const model = parallelFaces(Array.from({ length: 48 }, (_, index) => index % 2));
        const { root, order } = cadTriangleTree(model);
        expect(checkRanges(root)).toBe(3);
        const evens = Array.from({ length: 24 }, (_, i) => 2 * i);
        expect([...order]).toEqual([...evens, ...evens.map(i => i + 1)]);
        const intersect = createCadIntersector(model);
        expect(intersect([1, 1, 2], [0, 0, -1])?.faceId).toBe('1:0');
        expect(intersect([1, 1, -1], [0, 0, 1])?.faceId).toBe('0:0');
    });

    it('bounds recursion and keeps all triangles when individual outliers repeatedly split off', () => {
        const heights = Array.from({ length: 128 }, (_, i) => 16 ** i);
        const { root, order } = cadTriangleTree(parallelFaces(heights));
        expect(checkRanges(root)).toBeLessThanOrEqual(12);
        expect([...order].sort((a, b) => a - b)).toEqual(heights.map((_, i) => i));
    });
});
