import type { Intersect, SurfaceHit } from './geometry.js';
import { dot, reflect, refract, scale, type Vec3 } from './rays.js';
import type { Radiance } from './environment.js';
import { sampleOpticalTable, type AppearanceOptics, type OpticalResponse } from './optics.js';

export interface TraceContext {
  intersect: Intersect;
  epsilon: number;
  radiance: Radiance;
  coating: (faceId: string) => OpticalResponse;
  bulkTransmissionPerMm: Vec3;
  reflectionOnly: boolean;
  plate?: AppearanceOptics['plate'];
}

const product = (a: Vec3, b: Vec3): Vec3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const angleDegrees = (ray: Vec3, normal: Vec3) => Math.acos(Math.min(1, Math.abs(dot(ray, normal)))) * (180 / Math.PI);
const facing = (ray: Vec3, outward: Vec3) => dot(ray, outward) <= 0 ? outward : scale(outward, -1);

function attenuate(weight: Vec3, perMm: Vec3, distance: number): Vec3 {
  return [weight[0] * perMm[0] ** distance, weight[1] * perMm[1] ** distance, weight[2] * perMm[2] ** distance];
}

interface InternalRay { origin: Vec3; direction: Vec3; weight: Vec3 }
interface Entry { normal: Vec3; outsideIor: number; faceId: string; angle: number }

interface Crossing {
  hit: SurfaceHit;
  direction: Vec3;
  weight: Vec3;
  normal: Vec3;
  angle: number;
  coating: OpticalResponse;
  encounter: number;
}

function nextCrossing(ctx: TraceContext, ray: InternalRay, encounter: number): Crossing | null {
  const hit = ctx.intersect(ray.origin, ray.direction, ctx.epsilon);
  if (!hit) return null;
  const normal = facing(ray.direction, hit.normal);
  return { hit, direction: ray.direction, normal, angle: angleDegrees(ray.direction, normal), coating: ctx.coating(hit.faceId),
    weight: attenuate(ray.weight, ctx.bulkTransmissionPerMm, hit.distance), encounter };
}

// The reciprocal ray accumulates radiance with n_eye²/n_source² when the
// exterior indices differ (pbrt 4e §9.5, Dielectric BSDF).
function collectExit(ctx: TraceContext, result: Vec3, entry: Entry, cross: Crossing, exact?: Float32Array) {
  const { coating, direction, normal } = cross;
  const exit = refract(direction, normal, coating.substrateIor / coating.outsideIor);
  if (!exit) return;
  const returning = cross.encounter > 0 && dot(exit, entry.normal) > 0;
  if (ctx.reflectionOnly && !returning) return;
  const power = exact ? sampleOpticalTable(exact, entry.angle)
    : product(cross.weight, sampleOpticalTable(coating.inside.transmission, cross.angle));
  const outgoing = product(power, ctx.radiance(cross.hit.point, exit));
  const factor = (entry.outsideIor / coating.outsideIor) ** 2;
  result[0] += factor * outgoing[0];
  result[1] += factor * outgoing[1];
  result[2] += factor * outgoing[2];
}

function platePaths(ctx: TraceContext, entry: Entry) {
  if (!ctx.plate || (entry.faceId !== 'front' && entry.faceId !== 'back')) return undefined;
  const table = ctx.plate[entry.faceId];
  return [{ faceId: entry.faceId === 'front' ? 'back' : 'front', table: table.transmission },
    { faceId: entry.faceId, table: table.reflection }];
}

function traceInternal(ctx: TraceContext, initial: InternalRay, entry: Entry, result: Vec3) {
  let ray = initial;
  let paths = platePaths(ctx, entry);
  for (let encounter = 0; encounter < 8; encounter++) {
    if (!paths && Math.max(...ray.weight) < .0001) break;
    const cross = nextCrossing(ctx, ray, encounter);
    if (!cross) break;
    if (cross.hit.faceId !== paths?.[encounter]?.faceId) paths = undefined;
    collectExit(ctx, result, entry, cross, paths?.[encounter]?.table);
    const r = sampleOpticalTable(cross.coating.inside.reflection, cross.angle);
    ray = { origin: cross.hit.point, direction: reflect(ray.direction, cross.normal), weight: product(cross.weight, r) };
  }
}

export function traceSurface(ctx: TraceContext, direction: Vec3, entryHit: SurfaceHit): Vec3 {
  const coating = ctx.coating(entryHit.faceId);
  const normal = facing(direction, entryHit.normal);
  const angle = angleDegrees(direction, normal);
  const reflection = ctx.radiance(entryHit.point, reflect(direction, normal));
  const result = product(reflection, sampleOpticalTable(coating.outside.reflection, angle));
  const inside = refract(direction, normal, coating.outsideIor / coating.substrateIor);
  if (inside) {
    const weight = sampleOpticalTable(coating.outside.transmission, angle);
    traceInternal(ctx, { direction: inside, origin: entryHit.point, weight },
      { normal, outsideIor: coating.outsideIor, faceId: entryHit.faceId, angle }, result);
  }
  return result;
}
