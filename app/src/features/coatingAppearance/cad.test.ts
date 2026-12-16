import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import createImporter from 'occt-import-js';
import { createCadIntersector } from './cadIntersection';
import { normalToFace, selectedFaceTarget } from './cadFaceView.js';
import { directionFrame } from './orbit.js';
import { at, scale } from './rays.js';
import { CadImportError, packCadModel, stepTessellation, type CadErrorCode, type CadPoint, type OcctResult } from './cadModel';

const dependency = dirname(createRequire(import.meta.url).resolve('occt-import-js/package.json'));
const occt = createImporter();

async function fixture(folder: string, name: string) {
    const source = readFileSync(join(dependency, 'test', 'testfiles', folder, name));
    const imported = (await occt).ReadStepFile(source, stepTessellation);
    return packCadModel(name, imported);
}

describe('STEP coating faces', () => {
    it.each(['mm', 'm', 'in'])('preserves the six geometric faces and physical dimensions from %s units', async unit => {
        // The same one-metre FreeCAD part was exported in three native STEP unit systems.
        const model = await fixture('cube-units', `cube-${unit}.step`);
        expect(model.bounds.min).toEqual([0, 0, 0]);
        model.bounds.max.forEach(extent => expect(extent).toBeCloseTo(1000, 4));
        expect(model.faces).toHaveLength(6);
        expect(model.faces.map(face => face.id)).toEqual(['0:0', '0:1', '0:2', '0:3', '0:4', '0:5']);
        expect(model.faces.map(face => face.start)).toEqual([0, 6, 12, 18, 24, 30]);
        expect(model.faces.every(face => face.count === 6 && face.partName === 'Cube')).toBe(true);
    });

    it('views each imported cube face from outside, including the poles', async () => {
        const model = await fixture('cube-units', 'cube-mm.step');
        const intersect = createCadIntersector(model);
        for (const [active, face] of model.faces.entries()) {
            const target = selectedFaceTarget(model, { ids: new Set([face.id]), active, anchor: active })!;
            const view = normalToFace(target, 62);
            const { forward } = directionFrame(view.yawDeg, view.pitchDeg, 62, view.rollDeg);
            const origin = at([500, 500, 500], forward, 1500);
            expect(intersect(origin, scale(forward, -1))?.faceId).toBe(face.id);
        }
    });

    it('uses the picked local normal when a cylindrical face has no single viewing direction', () => {
        const model = packCadModel('sleeve.step', { success: true, meshes: [{
            name: 'Sleeve', attributes: { position: { array: [
                1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0, 1, 0, 1, 0, 1, 1, -1, 0, 1, 0, -1, 1,
            ] } },
            index: { array: [0, 1, 4, 4, 1, 5, 1, 2, 5, 5, 2, 6, 2, 3, 6, 6, 3, 7, 3, 0, 7, 7, 0, 4] },
            brep_faces: [{ first: 0, last: 7 }],
        }] });
        const selection = { ids: new Set(['0:0']), active: 0, anchor: 0 };
        expect(selectedFaceTarget(model, selection)).toBeNull();
        const pick = createCadIntersector(model)([2, 2, .5], scale([1, 1, 0], -Math.SQRT1_2))!;
        const target = selectedFaceTarget(model, { ...selection, pick })!;
        const view = normalToFace(target, 0);
        expect(view.yawDeg).toBe(90);
        expect(view.pitchDeg).toBe(45);
        expect(view.cadPivotMm[0]).toBeCloseTo(.5);
        expect(view.cadPivotMm[1]).toBeCloseTo(.5);
    });

    it('reaches each face from outside, then reaches the opposite face from the first surface', async () => {
        const intersect = createCadIntersector(await fixture('cube-units', 'cube-mm.step'));
        const ids = new Set<string>();
        for (const axis of [0, 1, 2]) {
            for (const sign of [-1, 1]) {
                const origin: CadPoint = [500, 500, 500], ray: CadPoint = [0, 0, 0];
                origin[axis] = sign < 0 ? 1100 : -100;
                ray[axis] = sign;
                const front = intersect(origin, ray)!;
                expect(front.distance).toBeCloseTo(100);
                expect(front.normal[axis]).toBeCloseTo(-sign);
                const rear = intersect(front.point, ray, 1e-6)!;
                expect(rear.distance).toBeCloseTo(1000);
                expect(rear.faceId).not.toBe(front.faceId);
                expect(rear.normal[axis]).toBeCloseTo(sign);
                ids.add(front.faceId);
            }
        }
        expect(ids.size).toBe(6);
        expect(intersect([-1, 500, 500], [0, -1, 0])).toBeNull();
    });

    it('agrees with the radius and normals of the analytic cylinder in the rounded STEP part', async () => {
        // STEP entities #126-129 define a 5 mm cylinder centered on (5,y,5).
        const intersect = createCadIntersector(await fixture('rounded-cube', 'rounded-cube.step'));
        const faces = new Set<string>();
        for (const degrees of [18, 35, 57, 72]) {
            const x = Math.cos(degrees * Math.PI / 180), z = Math.sin(degrees * Math.PI / 180);
            const hit = intersect([5 + 10 * x, 5, 5 + 10 * z], [-x, 0, -z])!;
            expect(Math.abs(hit.distance - 5)).toBeLessThan(0.005);
            expect(hit.normal[0] * x + hit.normal[2] * z).toBeGreaterThan(Math.cos(Math.PI / 180));
            faces.add(hit.faceId);
        }
        expect(faces.size).toBe(1);
    });

    it('keeps mesh-local face and vertex indices separate across a part assembly', () => {
        const mesh = {
            name: 'flat', attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] } },
            index: { array: [0, 1, 2] }, brep_faces: [{ first: 0, last: -1 }, { first: 0, last: 0 }],
        };
        const shifted = { ...mesh, attributes: { position: { array: [5, 0, 0, 6, 0, 0, 5, 1, 0] } } };
        const model = packCadModel('faces.stp', { success: true, meshes: [mesh, shifted] });
        expect([...model.indices]).toEqual([0, 1, 2, 3, 4, 5]);
        expect(model.faces.map(face => face.id)).toEqual(['0:1', '1:1']);
        const intersect = createCadIntersector(model);
        expect(intersect([5.1, 0.1, 2], [0, 0, -1])).toMatchObject({ faceId: '1:1', distance: 2, normal: [0, 0, 1] });
    });

    it('keeps millimetre details when the original CAD datum is far from the substrate', () => {
        const x = 1e8;
        const mesh = {
            name: 'flat', attributes: { position: { array: [x, 0, 0, x + 1, 0, 0, x, 1, 0] } },
            index: { array: [0, 1, 2] }, brep_faces: [{ first: 0, last: 0 }],
        };
        const model = packCadModel('translated.stp', { success: true, meshes: [mesh] });
        expect(model.bounds.max[0] - model.bounds.min[0]).toBe(1);
        expect(createCadIntersector(model)([x + 0.25, 0.25, 1], [0, 0, -1])?.distance).toBe(1);
    });

    it.each<[OcctResult, CadErrorCode]>([
        [{ success: false }, 'invalidStep'],
        [{ success: true, meshes: [] }, 'emptyShape'],
    ])('reports unreadable and geometry-free CAD distinctly', (result, code) => {
        expect(() => packCadModel('part.step', result)).toThrow(new CadImportError(code));
    });
});
