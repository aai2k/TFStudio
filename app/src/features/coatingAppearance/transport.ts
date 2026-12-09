import type { Intersect, SurfaceHit } from './geometry.js';
import { angleDegrees, difference, dot, reflect, refract, scale, type Vec3 } from './rays.js';
import type { Radiance } from './environment.js';
import { sampleOpticalTable, type AppearanceOptics, type OpticalResponse } from './optics.js';
import { sampleBulkTransmission, type BulkTransmission } from './bulkTransmission.js';
import { groundDirection, groundNormal, groundPower, groundSampleCount } from './groundGlass.js';

export interface TraceContext {
  intersect: Intersect;
  epsilon: number;
  radiance: Radiance;
  coating: (faceId: string) => OpticalResponse;
  bulkTransmission?: BulkTransmission;
  reflectionOnly: boolean;
  plate?: AppearanceOptics['plate'];
  groundFaces?: ReadonlySet<string>;
  partCenter?: Vec3;
}

const product = (a: Vec3, b: Vec3): Vec3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const facing = (ray: Vec3, outward: Vec3) => dot(ray, outward) <= 0 ? outward : scale(outward, -1);
function addScaled(result: Vec3, value: Vec3, factor: number) {
  result[0] += factor * value[0];
  result[1] += factor * value[1];
  result[2] += factor * value[2];
}

interface InternalRay { origin: Vec3; direction: Vec3; weight: Vec3 }
interface Entry { normal: Vec3; grain: Vec3 | undefined; outsideIor: number; faceId: string; angle: number }

interface Crossing {
  hit: SurfaceHit;
  exit: Vec3 | null;
  weight: Vec3;
  normal: Vec3;
  grain: Vec3 | undefined;
  outsideIor: number;
  reflection: Vec3;
  transmission: Vec3;
  encounter: number;
}

function surfacePower(table: OpticalResponse['outside'], angle: number, ground: boolean) {
  return ground ? groundPower(table) : {
    reflection: sampleOpticalTable(table.reflection, angle),
    transmission: sampleOpticalTable(table.transmission, angle),
  };
}

function facingGrain(ctx: TraceContext, hit: SurfaceHit, normal: Vec3): Vec3 {
  const point = ctx.partCenter ? difference(hit.point, ctx.partCenter) : hit.point;
  const grain = groundNormal(point, hit.normal);
  return scale(grain, dot(normal, hit.normal) >= 0 ? 1 : -1);
}

function nextCrossing(ctx: TraceContext, ray: InternalRay, encounter: number, sample: number): Crossing | null {
  const hit = ctx.intersect(ray.origin, ray.direction, ctx.epsilon);
  if (!hit) return null;
  const normal = facing(ray.direction, hit.normal);
  const coating = ctx.coating(hit.faceId);
  const ground = coating.outsideIor !== coating.substrateIor && ctx.groundFaces?.has(hit.faceId) === true;
  const grain = ground ? facingGrain(ctx, hit, normal) : undefined;
  const exit = grain ? groundDirection(scale(normal, -1), scale(grain, -1), sample, 2 + 2 * encounter)
    : refract(ray.direction, normal, coating.substrateIor / coating.outsideIor);
  return { hit, exit, normal, outsideIor: coating.outsideIor, grain, encounter,
    ...surfacePower(coating.inside, angleDegrees(ray.direction, normal), ground),
    weight: product(ray.weight, sampleBulkTransmission(ctx.bulkTransmission, hit.distance)) };
}

// The reciprocal ray accumulates radiance with n_eye²/n_source² when the
// exterior indices differ (pbrt 4e §9.5, Dielectric BSDF).
function exitRadiance(ctx: TraceContext, entry: Entry, cross: Crossing, diffuse: boolean, exact?: Float32Array) {
  const { exit } = cross;
  if (!exit) return;
  const returning = cross.encounter > 0 && dot(exit, entry.normal) > 0;
  if (ctx.reflectionOnly && !returning) return;
  const power = exact ? sampleOpticalTable(exact, entry.angle)
    : product(cross.weight, cross.transmission);
  const factor = (entry.outsideIor / cross.outsideIor) ** 2;
  return scale(product(power, ctx.radiance(cross.hit.point, exit, diffuse)), factor);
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
  let scattered = !!entry.grain;
  for (let encounter = 0; encounter < 8; encounter++) {
    if (!paths && Math.max(...ray.weight) < .0001) break;
    const cross = nextCrossing(ctx, ray, encounter, sample);
    if (!cross) break;
    if (cross.hit.faceId !== paths?.[encounter]?.faceId) paths = undefined;
    scattered ||= !!cross.grain;
    const exiting = exitRadiance(ctx, entry, cross, scattered, paths?.[encounter]?.table);
    if (exiting) addScaled(result, exiting, 1);
    const reflection = cross.grain ? groundDirection(cross.normal, cross.grain, sample, 3 + 2 * encounter)
      : reflect(ray.direction, cross.normal);
    ray = { origin: cross.hit.point, direction: reflection, weight: product(cross.weight, cross.reflection) };
  }
  return scattered;
}

function entryReflection(ctx: TraceContext, origin: Vec3, ray: Vec3, entry: Entry) {
  if (!entry.grain) return ctx.radiance(origin, ray);
  const sum: Vec3 = [0, 0, 0];
  for (let i = 0; i < groundSampleCount; i++) {
    addScaled(sum, ctx.radiance(origin, groundDirection(entry.normal, entry.grain, i, 0), true), 1 / groundSampleCount);
  }
  return sum;
}

function entryTransmission(ctx: TraceContext, initial: InternalRay, entry: Entry): Vec3 {
  const result: Vec3 = [0, 0, 0];
  const inward = scale(entry.normal, -1);
  const grain = entry.grain && scale(entry.grain, -1);
  for (let i = 0; i < groundSampleCount; i++) {
    const ray = grain ? { ...initial, direction: groundDirection(inward, grain, i, 1) } : initial;
    const scattered = traceInternal(ctx, ray, entry, result, i);
    if (!grain && !scattered) return result;
  }
  return scale(result, 1 / groundSampleCount);
}

export function traceSurface(ctx: TraceContext, direction: Vec3, entryHit: SurfaceHit): Vec3 {
  const coating = ctx.coating(entryHit.faceId);
  const normal = facing(direction, entryHit.normal);
  const angle = angleDegrees(direction, normal);
  const ground = coating.outsideIor !== coating.substrateIor && ctx.groundFaces?.has(entryHit.faceId) === true;
  const { reflection, transmission: weight } = surfacePower(coating.outside, angle, ground);
  const grain = ground ? facingGrain(ctx, entryHit, normal) : undefined;
  const entry = { normal, grain, outsideIor: coating.outsideIor, faceId: entryHit.faceId, angle };
  const result = product(entryReflection(ctx, entryHit.point, reflect(direction, normal), entry), reflection);
  const inside = ground ? direction : refract(direction, normal, coating.outsideIor / coating.substrateIor);
  if (inside) {
    const transmission = entryTransmission(ctx, { direction: inside, origin: entryHit.point, weight }, entry);
    addScaled(result, transmission, 1);
  }
  return result;
}
