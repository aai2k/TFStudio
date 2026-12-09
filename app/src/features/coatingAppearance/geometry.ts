import { at, dot, roots, scale, unit, type Vec3 } from './rays.js';

export type SubstrateShape = 'flat' | 'b6' | 'b8' | 'custom' | 'cad';

export interface GeometrySettings {
  shape: SubstrateShape;
  diameterMm: number;
  thicknessMm: number;
  frontRadiusMm: number;
  backRadiusMm: number;
}

export interface SurfaceHit {
  point: Vec3;
  normal: Vec3;
  distance: number;
  faceId: string;
}

export type Intersect = (origin: Vec3, direction: Vec3, minDistanceMm: number) => SurfaceHit | null;

export function surfaceRadii(settings: GeometrySettings): [number, number] {
  if (settings.shape === 'custom') return [settings.frontRadiusMm, settings.backRadiusMm];
  // Ophthalmic surface power uses the lens-clock reference index of 1.53.
  const radius = settings.shape === 'b6' ? 530 / 6 : settings.shape === 'b8' ? 530 / 8 : 0;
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
  const [front, back] = surfaceRadii(settings);
  const invalid = (r: number) => !Number.isFinite(r) || (r !== 0 && Math.abs(r) < aperture);
  if (invalid(front) || invalid(back)) return 'radius';
  return settings.thicknessMm - sag(front, aperture) + sag(back, aperture) <= 0 ? 'intersection' : null;
}

function cap(aperture: number, vertex: number, radius: number, side: 1 | -1): Intersect {
  const faceId = side === 1 ? 'front' : 'back';
  const apertureSquared = aperture * aperture;
  const curvature = radius === 0 ? 0 : 1 / radius;
  return (origin, direction, minDistance) => {
    const local: Vec3 = [origin[0], origin[1], origin[2] - vertex];
    // c(x²+y²+z²) + 2z = 0 includes the plane when curvature c = 0.
    const distances = roots(curvature, curvature * dot(local, direction) + direction[2],
      curvature * dot(local, local) + 2 * local[2]);
    for (const distance of distances) {
      if (distance <= minDistance) continue;
      const point = at(origin, direction, distance);
      const axial = 1 + curvature * (point[2] - vertex);
      if (axial >= 0 && point[0] ** 2 + point[1] ** 2 <= apertureSquared) {
        const normal = scale(unit([point[0] * curvature, point[1] * curvature, axial]), side);
        return { point, normal, faceId, distance };
      }
    }
    return null;
  };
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
  const faces = [
    cap(aperture, halfThickness, front, 1),
    cap(aperture, -halfThickness, back, -1),
    rim(aperture, halfThickness - sag(front, aperture), -halfThickness - sag(back, aperture)),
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
