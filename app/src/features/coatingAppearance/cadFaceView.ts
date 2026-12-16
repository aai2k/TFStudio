import { cadBoundsFrame, type CadFace, type CadModel } from './cadModel.js';
import type { FaceSelection } from './cadFaceSelection.js';
import { rotateLockedView } from './orbit.js';
import { at, difference, scale, unit, type Vec3 } from './rays.js';

export type FaceTarget = { cadPivotMm: Vec3; normal: Vec3 };

function faceCenter(model: CadModel, face: CadFace, center: Vec3): FaceTarget | null {
    const { indices, positions } = model;
    function vertex(index: number): Vec3 {
        const i = 3 * indices[index]!;
        return [positions[i]! - center[0], positions[i + 1]! - center[1], positions[i + 2]! - center[2]];
    }

    // OCCT winds each triangle outwards. Area weighting keeps uneven tessellation
    // from shifting the center or biasing the direction of a curved surface.
    let area = 0, sum: Vec3 = [0, 0, 0], moment: Vec3 = [0, 0, 0];
    for (let i = face.start; i < face.start + face.count; i += 3) {
        const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
        const [x, y, z] = difference(b, a), [u, v, w] = difference(c, a);
        const cross: Vec3 = [y * w - z * v, z * u - x * w, x * v - y * u];
        const weight = Math.hypot(...cross);
        area += weight;
        sum = at(sum, cross, 1);
        moment = at(moment, at(at(a, b, 1), c, 1), weight / 3);
    }
    // Opposing normals can cancel on a complete cylinder or sphere.
    if (!(Math.hypot(...sum) > area * face.count * Number.EPSILON)) return null;
    return { cadPivotMm: scale(moment, 1 / area), normal: unit(sum) };
}

export function selectedFaceTarget(model: CadModel, { ids, pick }: FaceSelection): FaceTarget | null {
    if (ids.size !== 1) return null;
    const { center } = cadBoundsFrame(model);
    if (pick) return { cadPivotMm: difference(pick.point, center), normal: pick.normal };
    const face = model.faces.find(f => ids.has(f.id));
    return face ? faceCenter(model, face, center) : null;
}

export function normalToFace({ cadPivotMm, normal: [x, y, z] }: FaceTarget, sampleTiltDeg: number) {
    const horizontal = Math.hypot(x, z);
    const yawDeg = horizontal ? Math.atan2(x, z) * 180 / Math.PI : 0;
    const pitchDeg = Math.atan2(y, horizontal) * 180 / Math.PI;
    const angles = rotateLockedView({ yawDeg, pitchDeg, rollDeg: 0 }, 'x', -sampleTiltDeg);
    return { ...angles, panX: 0, panY: 0, cadPivotMm };
}
