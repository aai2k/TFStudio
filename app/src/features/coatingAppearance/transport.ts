import type { Intersect, SurfaceHit } from './geometry.js';
import { angleDegrees, dot, reflect, refract, scale, type Vec3 } from './rays.js';
import type { Radiance } from './environment.js';
import { sampleOpticalTable, type AppearanceOptics, type OpticalResponse } from './optics.js';
import { sampleBulkTransmission, type BulkTransmission } from './bulkTransmission.js';
import { groundDirection, groundSampleCount } from './groundGlass.js';

export interface TraceContext {
  intersect: Intersect;
  epsilon: number;
  radiance: Radiance;
  coating: (faceId: string) => OpticalResponse;
  bulkTransmission?: BulkTransmission;
  reflectionOnly: boolean;
  plate?: AppearanceOptics['plate'];
  groundFaces?: ReadonlySet<string>;
}

const product = (a: Vec3, b: Vec3): Vec3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const facing = (ray: Vec3, outward: Vec3) => dot(ray, outward) <= 0 ? outward : scale(outward, -1);
function addScaled(result: Vec3, value: Vec3, factor: number) {
  result[0] += factor * value[0];
  result[1] += factor * value[1];
  result[2] += factor * value[2];
}

interface InternalRay { origin: Vec3; direction: Vec3; weight: Vec3 }
interface Entry { normal: Vec3; outsideIor: number; faceId: string; angle: number }

interface Crossing {
  hit: SurfaceHit;
  exit: Vec3 | null;
  weight: Vec3;
  normal: Vec3;
  angle: number;
  coating: OpticalResponse;
  encounter: number;
  ground: boolean;
}

function nextCrossing(ctx: TraceContext, ray: InternalRay, encounter: number, sample: number): Crossing | null {
  const hit = ctx.intersect(ray.origin, ray.direction, ctx.epsilon);
  if (!hit) return null;
  const normal = facing(ray.direction, hit.normal);
  const coating = ctx.coating(hit.faceId);
  const ground = ctx.groundFaces?.has(hit.faceId) ?? false;
  const rayOut = refract(ray.direction, normal, coating.substrateIor / coating.outsideIor);
  const exit = rayOut && ground ? groundDirection(rayOut, scale(normal, -1), sample, 2 + 2 * encounter) : rayOut;
  return { hit, exit, normal, angle: angleDegrees(ray.direction, normal), coating,
    weight: product(ray.weight, sampleBulkTransmission(ctx.bulkTransmission, hit.distance)), encounter, ground };
}

// The reciprocal ray accumulates radiance with n_eye²/n_source² when the
// exterior indices differ (pbrt 4e §9.5, Dielectric BSDF).
function collectExit(ctx: TraceContext, result: Vec3, entry: Entry, cross: Crossing, exact?: Float32Array) {
  const { coating, exit } = cross;
  if (!exit) return;
  const returning = cross.encounter > 0 && dot(exit, entry.normal) > 0;
  if (ctx.reflectionOnly && !returning) return;
  const power = exact ? sampleOpticalTable(exact, entry.angle)
    : product(cross.weight, sampleOpticalTable(coating.inside.transmission, cross.angle));
  const outgoing = product(power, ctx.radiance(cross.hit.point, exit));
  const factor = (entry.outsideIor / coating.outsideIor) ** 2;
  addScaled(result, outgoing, factor);
}

function platePaths(ctx: TraceContext, entry: Entry) {
  if (!ctx.plate || (entry.faceId !== 'front' && entry.faceId !== 'back')) return undefined;
  const table = ctx.plate[entry.faceId];
  return [{ faceId: entry.faceId === 'front' ? 'back' : 'front', table: table.transmission },
    { faceId: entry.faceId, table: table.reflection }];
}

function traceInternal(ctx: TraceContext, initial: InternalRay, entry: Entry, result: Vec3, sample: number) {
  let ray = initial;
  let paths = platePaths(ctx, entry);
  let scattered = false;
  for (let encounter = 0; encounter < 8; encounter++) {
    if (!paths && Math.max(...ray.weight) < .0001) break;
    const cross = nextCrossing(ctx, ray, encounter, sample);
    if (!cross) break;
    if (cross.hit.faceId !== paths?.[encounter]?.faceId) paths = undefined;
    collectExit(ctx, result, entry, cross, paths?.[encounter]?.table);
    const r = sampleOpticalTable(cross.coating.inside.reflection, cross.angle);
    let reflection = reflect(ray.direction, cross.normal);
    if (cross.ground) {
      scattered = true;
      reflection = groundDirection(reflection, cross.normal, sample, 3 + 2 * encounter);
    }
    ray = { origin: cross.hit.point, direction: reflection, weight: product(cross.weight, r) };
  }
  return scattered;
}

function entryReflection(ctx: TraceContext, origin: Vec3, ray: Vec3, normal: Vec3, ground: boolean) {
  if (!ground) return ctx.radiance(origin, ray);
  const sum: Vec3 = [0, 0, 0];
  for (let i = 0; i < groundSampleCount; i++) {
    addScaled(sum, ctx.radiance(origin, groundDirection(ray, normal, i, 0)), 1 / groundSampleCount);
  }
  return sum;
}

function entryTransmission(ctx: TraceContext, initial: InternalRay, entry: Entry, ground: boolean): Vec3 {
  const result: Vec3 = [0, 0, 0];
  for (let i = 0; i < groundSampleCount; i++) {
    const ray = ground ? { ...initial, direction: groundDirection(initial.direction, scale(entry.normal, -1), i, 1) } : initial;
    const scattered = traceInternal(ctx, ray, entry, result, i);
    if (!ground && !scattered) return result;
  }
  return scale(result, 1 / groundSampleCount);
}

export function traceSurface(ctx: TraceContext, direction: Vec3, entryHit: SurfaceHit): Vec3 {
  const coating = ctx.coating(entryHit.faceId);
  const normal = facing(direction, entryHit.normal);
  const angle = angleDegrees(direction, normal);
  const ground = ctx.groundFaces?.has(entryHit.faceId) ?? false;
  const reflection = entryReflection(ctx, entryHit.point, reflect(direction, normal), normal, ground);
  const result = product(reflection, sampleOpticalTable(coating.outside.reflection, angle));
  const inside = refract(direction, normal, coating.outsideIor / coating.substrateIor);
  if (inside) {
    const weight = sampleOpticalTable(coating.outside.transmission, angle);
    const transmission = entryTransmission(ctx, { direction: inside, origin: entryHit.point, weight },
      { normal, outsideIor: coating.outsideIor, faceId: entryHit.faceId, angle }, ground);
    addScaled(result, transmission, 1);
  }
  return result;
}
