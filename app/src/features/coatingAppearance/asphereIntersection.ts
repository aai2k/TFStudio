import { chordError, conicSlope, polynomialSlope, radicand, sagRange, slopeRange, surfaceSag, type AsphereProfile } from './asphere.js';
import type { Intersect } from './geometry.js';
import { at, roots, type Vec3 } from './rays.js';

const roundoff = 32 * Number.EPSILON;

interface Ray {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
}

interface Span {
  lo: number;
  hi: number;
}

interface Residual {
  value: (distance: number) => number;
  slope: (distance: number) => number;
  slopes: (span: Span) => [number, number];
}

interface RootPrecision {
  minDistance: number;
  sag: number;
  distance: number;
}

function raySpan(ray: Ray, sagMin: number, sagMax: number, minDistance: number, tolerance: number): Span | null {
  const { x, y, z, dx, dy, dz } = ray;
  const rate = dx * dx + dy * dy;
  const offset = x * x + y * y - 1;
  let lo = minDistance, hi = Infinity;
  if (rate > 0) {
    const chord = roots(rate, x * dx + y * dy, offset);
    if (!chord.length) return null;
    lo = Math.max(lo, chord[0]!);
    hi = chord[chord.length - 1]!;
  } else if (offset > 0) return null;
  if (dz !== 0) {
    const a = (-sagMax - tolerance - z) / dz, b = (-sagMin + tolerance - z) / dz;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  } else if (z + sagMin > tolerance || z + sagMax < -tolerance) return null;
  return hi >= lo && Number.isFinite(hi) ? { lo, hi } : null;
}

function radialSquare(ray: Ray, t: number) {
  return Math.min(1, (ray.x + ray.dx * t) ** 2 + (ray.y + ray.dy * t) ** 2);
}

function radialSlope(ray: Ray, t: number) {
  return 2 * ((ray.x + ray.dx * t) * ray.dx + (ray.y + ray.dy * t) * ray.dy);
}

function slopeProduct(rate: number, slope: number) {
  // A zero radial rate contributes zero even at a vertical rim with infinite slope.
  return rate === 0 ? 0 : rate * slope;
}

function residual(ray: Ray, profile: AsphereProfile): Residual {
  const closest = -(ray.x * ray.dx + ray.y * ray.dy) / (ray.dx * ray.dx + ray.dy * ray.dy);
  return {
    value: t => ray.z + ray.dz * t + surfaceSag(profile, radialSquare(ray, t)),
    slope: t => {
      const q = radialSquare(ray, t);
      return ray.dz + radialSlope(ray, t) * (conicSlope(profile, q) + polynomialSlope(profile, q));
    },
    slopes: ({ lo, hi }) => {
      const q1 = radialSquare(ray, lo), q2 = radialSquare(ray, hi);
      const qMin = closest > lo && closest < hi ? radialSquare(ray, closest) : Math.min(q1, q2);
      const [minSlope, maxSlope] = slopeRange(profile, qMin, Math.max(q1, q2));
      // d(z + sag) / dt = dz / dt + (d sag / dq)(dq / dt).
      const loRate = radialSlope(ray, lo), hiRate = radialSlope(ray, hi);
      const loMin = slopeProduct(loRate, minSlope), loMax = slopeProduct(loRate, maxSlope);
      const hiMin = slopeProduct(hiRate, minSlope), hiMax = slopeProduct(hiRate, maxSlope);
      return [ray.dz + Math.min(loMin, loMax, hiMin, hiMax), ray.dz + Math.max(loMin, loMax, hiMin, hiMax)];
    },
  };
}

function solveBracket(f: Residual, { lo, hi }: Span, left: number, right: number, tolerance: number): number {
  let t = lo + (hi - lo) * (left / (left - right));
  while (hi - lo > tolerance) {
    const value = f.value(t);
    const delta = value / f.slope(t);
    if (value === 0 || Math.abs(delta) <= tolerance) return t;
    if ((value < 0) === (left < 0)) lo = t;
    else hi = t;
    const margin = (hi - lo) / 16;
    const next = t - delta;
    t = next > lo + margin && next < hi - margin ? next : (lo + hi) / 2;
  }
  return (lo + hi) / 2;
}

function nearZero(samples: [number, number][], minimum: number, tolerance: number) {
  let best: number | null = null;
  let error = tolerance;
  for (const [t, value] of samples) {
    if (t <= minimum || Math.abs(value) > error) continue;
    best = t;
    error = Math.abs(value);
  }
  return best;
}

function firstRoot(f: Residual, span: Span, [left, right]: [number, number], precision: RootPrecision): number | null {
  const { lo, hi } = span;
  if (left === 0 && lo > precision.minDistance) return lo;
  const [low, high] = f.slopes(span);
  if (low >= 0 || high <= 0) {
    return Math.sign(left) * Math.sign(right) < 0 ? solveBracket(f, span, left, right, precision.distance)
      : right === 0 && hi > precision.minDistance ? hi : null;
  }
  const error = chordError(hi - lo, low, high);
  if (Math.min(left, right) > error || Math.max(left, right) < -error) return null;
  const mid = (lo + hi) / 2;
  const center = f.value(mid);
  if (hi - lo <= precision.distance) return nearZero([[lo, left], [mid, center], [hi, right]], precision.minDistance, precision.sag);
  // Equal signs at the endpoints can enclose several roots. Search the nearer half first.
  return firstRoot(f, { lo, hi: mid }, [left, center], precision) ?? firstRoot(f, { lo: mid, hi }, [center, right], precision);
}

function surfaceNormal(point: Vec3, q: number, profile: AsphereProfile, aperture: number, side: 1 | -1): Vec3 {
  const axial = Math.sqrt(radicand(profile, q));
  // Scale by sqrt(1 - Bq) to keep the normal finite at a vertical rim.
  const slopeXY = (profile.curvature + 2 * axial * polynomialSlope(profile, q)) / aperture;
  const x = point[0] / aperture * slopeXY, y = point[1] / aperture * slopeXY;
  const length = Math.hypot(x, y, axial);
  return [side * x / length, side * y / length, side * axial / length];
}

export function polynomialCap(aperture: number, vertex: number, side: 1 | -1, profile: AsphereProfile): Intersect {
  const faceId = side === 1 ? 'front' : 'back';
  const [lowSag, highSag] = sagRange(profile, 0, 1);
  return (origin, direction, minDistance) => {
    const ray = { x: origin[0] / aperture, y: origin[1] / aperture, z: origin[2] - vertex,
      dx: direction[0] / aperture, dy: direction[1] / aperture, dz: direction[2] };
    const axialTolerance = roundoff * Math.max(Math.abs(origin[2]), Math.abs(vertex), Math.abs(lowSag), Math.abs(highSag));
    const span = raySpan(ray, lowSag, highSag, minDistance, axialTolerance);
    if (!span) return null;
    const f = residual(ray, profile);
    const precision = { minDistance, sag: axialTolerance,
      distance: roundoff * Math.max(aperture, Math.abs(span.lo), Math.abs(span.hi)) };
    const distance = firstRoot(f, span, [f.value(span.lo), f.value(span.hi)], precision);
    if (distance === null) return null;
    const point = at(origin, direction, distance);
    return { point, normal: surfaceNormal(point, radialSquare(ray, distance), profile, aperture, side), distance, faceId };
  };
}
