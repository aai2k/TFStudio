import type { CadModel, CadPoint } from './cadModel';
import { cadTriangleTree, type Box, type Branch } from './cadTree';

interface Ray {
    origin: CadPoint;
    direction: CadPoint;
    minDistance: number;
    kx: number;
    ky: number;
    kz: number;
    sx: number;
    sy: number;
}

function projectedRay(origin: CadPoint, direction: CadPoint, minDistance: number): Ray {
    const absX = Math.abs(direction[0]), absY = Math.abs(direction[1]), absZ = Math.abs(direction[2]);
    const kz = absX > absY && absX > absZ ? 0 : absY > absZ ? 1 : 2;
    const kx = (kz + 1) % 3, ky = (kz + 2) % 3;
    return { origin, direction, minDistance, kx, ky, kz, sx: direction[kx]! / direction[kz], sy: direction[ky]! / direction[kz] };
}

function entryDistance(box: Box, ray: Ray, maximum: number) {
    let entry = ray.minDistance, exit = maximum;
    for (let axis = 0; axis < 3; axis++) {
        const lo = box.min[axis]! - ray.origin[axis]!, hi = box.max[axis]! - ray.origin[axis]!;
        const direction = ray.direction[axis]!;
        if (direction === 0) {
            if (lo > 0 || hi < 0) return Infinity;
        } else {
            const a = lo / direction, b = hi / direction;
            entry = Math.max(entry, Math.min(a, b));
            exit = Math.min(exit, Math.max(a, b));
            if (entry > exit) return Infinity;
        }
    }
    return entry;
}

interface Nearest {
    distance: number;
    triangle: number;
    a: number;
    b: number;
    c: number;
}

// Ray-aligned edge functions keep the shared edges of neighboring triangles closed.
// Woop, Benthin and Wald, JCGT 2(1), 2013, pp. 65-68.
function testTriangle(model: CadModel, triangle: number, ray: Ray, nearest: Nearest) {
    const { positions, indices } = model;
    const { kx, ky, kz, sx, sy, origin, direction } = ray;
    const i = indices[3 * triangle]! * 3, j = indices[3 * triangle + 1]! * 3, k = indices[3 * triangle + 2]! * 3;
    const az = positions[i + kz]! - origin[kz]!, bz = positions[j + kz]! - origin[kz]!, cz = positions[k + kz]! - origin[kz]!;
    const ax = positions[i + kx]! - origin[kx]! - sx * az, ay = positions[i + ky]! - origin[ky]! - sy * az;
    const bx = positions[j + kx]! - origin[kx]! - sx * bz, by = positions[j + ky]! - origin[ky]! - sy * bz;
    const cx = positions[k + kx]! - origin[kx]! - sx * cz, cy = positions[k + ky]! - origin[ky]! - sy * cz;
    const a = cx * by - cy * bx, b = ax * cy - ay * cx, c = bx * ay - by * ax;
    if (Math.min(a, b, c) < 0 && Math.max(a, b, c) > 0) return;
    const det = a + b + c;
    if (det === 0) return;
    const distance = (a * az + b * bz + c * cz) / (det * direction[kz]!);
    if (distance > ray.minDistance && distance < nearest.distance) {
        nearest.distance = distance;
        nearest.triangle = triangle;
        nearest.a = a / det;
        nearest.b = b / det;
        nearest.c = c / det;
    }
}

function normalAt(model: CadModel, hit: Nearest): CadPoint {
    const { normals, positions, indices } = model;
    const i = indices[3 * hit.triangle]! * 3, j = indices[3 * hit.triangle + 1]! * 3, k = indices[3 * hit.triangle + 2]! * 3;
    const normal: CadPoint = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
        normal[axis] = hit.a * normals[i + axis]! + hit.b * normals[j + axis]! + hit.c * normals[k + axis]!;
    }
    if (Math.hypot(...normal) === 0) {
        // OCCT may omit surface normals. The triangle's winding includes the face orientation.
        const ux = positions[j]! - positions[i]!, uy = positions[j + 1]! - positions[i + 1]!, uz = positions[j + 2]! - positions[i + 2]!;
        const vx = positions[k]! - positions[i]!, vy = positions[k + 1]! - positions[i + 1]!, vz = positions[k + 2]! - positions[i + 2]!;
        normal[0] = uy * vz - uz * vy;
        normal[1] = uz * vx - ux * vz;
        normal[2] = ux * vy - uy * vx;
    }
    const length = Math.hypot(...normal);
    return [normal[0] / length, normal[1] / length, normal[2] / length];
}

export interface CadHit {
    distance: number;
    faceId: string;
    point: CadPoint;
    normal: CadPoint;
}

function visit(model: CadModel, order: Uint32Array, node: Branch, ray: Ray, nearest: Nearest) {
    if (!node.children) {
        for (let i = node.start; i < node.end; i++) testTriangle(model, order[i]!, ray, nearest);
        return;
    }
    const [left, right] = node.children;
    const tLeft = entryDistance(left, ray, nearest.distance);
    const tRight = entryDistance(right, ray, nearest.distance);
    const leftFirst = tLeft <= tRight;
    if (Math.min(tLeft, tRight) < nearest.distance) visit(model, order, leftFirst ? left : right, ray, nearest);
    if (Math.max(tLeft, tRight) < nearest.distance) visit(model, order, leftFirst ? right : left, ray, nearest);
}

/** All inputs use CAD model coordinates in millimetres. Directions have unit length. */
export function createCadIntersector(model: CadModel) {
    const { root: tree, order, faceByTriangle } = cadTriangleTree(model);

    return (origin: CadPoint, direction: CadPoint, minDistance = 0): CadHit | null => {
        const ray = projectedRay(origin, direction, minDistance);
        if (entryDistance(tree, ray, Infinity) === Infinity) return null;
        const nearest: Nearest = { distance: Infinity, triangle: -1, a: 0, b: 0, c: 0 };
        visit(model, order, tree, ray, nearest);
        if (nearest.triangle < 0) return null;
        const { distance } = nearest;
        return {
            distance, faceId: model.faces[faceByTriangle[nearest.triangle]!]!.id,
            point: [origin[0] + distance * direction[0], origin[1] + distance * direction[1], origin[2] + distance * direction[2]],
            normal: normalAt(model, nearest),
        };
    };
}
