import { at, dot, roots, scale, unit, type Vec3 } from './rays.js';
import { asphereIssue, asphereProfiles, surfaceSag, type AsphereProfile } from './asphere.js';
import { polynomialCap } from './asphereIntersection.js';
export { lensRadius } from './asphere.js';

export type SubstrateShape = 'flat' | 'b6' | 'b8' | 'base' | 'custom' | 'asphere' | 'cad';

export const baseCurvePresets = [6, 8] as const;

export interface GeometrySettings {
  shape: SubstrateShape;
  diameterMm: number;
  thicknessMm: number;
  frontRadiusMm: number;
  backRadiusMm: number;
  baseCurveD?: number;
  frontConic?: number;
  backConic?: number;
  frontA4Mm3?: number;
  backA4Mm3?: number;
  frontA6Mm5?: number;
  backA6Mm5?: number;
  // A8 through A20 in order, in mm^(1 - order).
  frontHigherTerms?: readonly number[];
  backHigherTerms?: readonly number[];
}

export interface SurfaceHit {
  point: Vec3;
  normal: Vec3;
  distance: number;
  faceId: string;
}

export type Intersect = (origin: Vec3, direction: Vec3, minDistanceMm: number) => SurfaceHit | null;

export function baseCurvePower(settings: GeometrySettings): number | undefined {
  switch (settings.shape) {
    case 'base': return settings.baseCurveD ?? baseCurvePresets[0];
    case 'b6': return baseCurvePresets[0];
    case 'b8': return baseCurvePresets[1];
    default: return undefined;
  }
}

export function surfaceRadii(settings: GeometrySettings): [number, number] {
  if (settings.shape === 'custom' || settings.shape === 'asphere') return [settings.frontRadiusMm, settings.backRadiusMm];
  // Ophthalmic surface power uses the lens-clock reference index of 1.53.
  const power = baseCurvePower(settings) ?? 0;
  const radius = power === 0 ? 0 : Number.isFinite(power) ? 530 / power : NaN;
  return [radius, radius];
}

// Positive radii place the sphere center behind the vertex, along -Z.
export function sag(radius: number, aperture: number) {
  if (radius === 0) return 0;
  const s = aperture / radius;
  return aperture * s / (1 + Math.sqrt(1 - s * s));
}

export function geometryIssue(settings: GeometrySettings): 'size' | 'radius' | 'intersection' | null {
  if (settings.shape === 'cad') return null;
  const aperture = settings.diameterMm / 2;
  if (!Number.isFinite(aperture) || !Number.isFinite(settings.thicknessMm)
      || aperture <= 0 || settings.thicknessMm <= 0) return 'size';
  if (settings.shape === 'asphere') return asphereIssue(settings);
  const [front, back] = surfaceRadii(settings);
  const invalid = (r: number) => !Number.isFinite(r) || (r !== 0 && Math.abs(r) < aperture);
  if (invalid(front) || invalid(back)) return 'radius';
  return settings.thicknessMm - sag(front, aperture) + sag(back, aperture) <= 0 ? 'intersection' : null;
}

function cap(aperture: number, vertex: number, radius: number, side: 1 | -1, profile?: AsphereProfile): Intersect {
  if (profile?.a4 || profile?.a6 || profile?.higher) return polynomialCap(aperture, vertex, side, profile);
  const faceId = side === 1 ? 'front' : 'back';
  const apertureSquared = aperture * aperture;
  const curvature = radius === 0 ? 0 : 1 / radius;
  const axialCurvature = curvature * (profile?.conicFactor ?? 1);
  return (origin, direction, minDistance) => {
    const local: Vec3 = [origin[0], origin[1], origin[2] - vertex];
    // c(x²+y²+(1+k)z²) + 2z = 0 includes the plane when curvature c = 0.
    const distances = curvature === axialCurvature ? roots(curvature, curvature * dot(local, direction) + direction[2],
      curvature * dot(local, local) + 2 * local[2]) : conicRoots(local, direction, curvature, axialCurvature);
    for (const distance of distances) {
      if (distance <= minDistance) continue;
      const point = at(origin, direction, distance);
      const axial = 1 + axialCurvature * (point[2] - vertex);
      if (axial >= 0 && point[0] ** 2 + point[1] ** 2 <= apertureSquared) {
        const normal = scale(unit([point[0] * curvature, point[1] * curvature, axial]), side);
        return { point, normal, faceId, distance };
      }
    }
    return null;
  };
}

function conicRoots(local: Vec3, direction: Vec3, curvature: number, axialCurvature: number) {
  const weighted: Vec3 = [curvature * local[0], curvature * local[1], axialCurvature * local[2]];
  const a = curvature * (direction[0] ** 2 + direction[1] ** 2) + axialCurvature * direction[2] ** 2;
  return roots(a, dot(weighted, direction) + direction[2], dot(weighted, local) + 2 * local[2]);
}

function rim(aperture: number, top: number, bottom: number): Intersect {
  return (origin, direction, minDistance) => {
    const distances = roots(direction[0] ** 2 + direction[1] ** 2,
      origin[0] * direction[0] + origin[1] * direction[1], origin[0] ** 2 + origin[1] ** 2 - aperture ** 2);
    for (const distance of distances) {
      if (distance <= minDistance) continue;
      const point = at(origin, direction, distance);
      if (point[2] < bottom || point[2] > top) continue;
      return { distance, point, normal: unit([point[0], point[1], 0]), faceId: 'rim' };
    }
    return null;
  };
}

export function createLensIntersector(settings: GeometrySettings): Intersect {
  if (geometryIssue(settings)) return () => null;
  const aperture = settings.diameterMm / 2;
  const halfThickness = settings.thicknessMm / 2;
  const [front, back] = surfaceRadii(settings);
  const [frontProfile, backProfile] = settings.shape === 'asphere' ? asphereProfiles(settings) ?? [] : [];
  const frontSag = frontProfile ? surfaceSag(frontProfile, 1) : sag(front, aperture);
  const backSag = backProfile ? surfaceSag(backProfile, 1) : sag(back, aperture);
  const faces = [
    cap(aperture, halfThickness, front, 1, frontProfile),
    cap(aperture, -halfThickness, back, -1, backProfile),
    rim(aperture, halfThickness - frontSag, -halfThickness - backSag),
  ];
  return (origin, direction, minDistance) => {
    let hit: SurfaceHit | null = null;
    for (const face of faces) {
      const candidate = face(origin, direction, minDistance);
      if (candidate && (!hit || candidate.distance < hit.distance)) hit = candidate;
    }
    return hit;
  };
}
