export type Vec3 = [number, number, number];

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
export const at = (p: Vec3, v: Vec3, s: number): Vec3 => [p[0] + v[0] * s, p[1] + v[1] * s, p[2] + v[2] * s];
export const difference = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const unit = (v: Vec3): Vec3 => scale(v, 1 / Math.sqrt(dot(v, v)));

/** Angle between a unit ray and the normal facing it. */
export const angleDegrees = (ray: Vec3, normal: Vec3) =>
  Math.acos(Math.min(1, Math.abs(dot(ray, normal)))) * (180 / Math.PI);

// Ray/quadric intersection, pbrt 4e §6.2. The product of roots avoids
// subtracting nearly equal distances for a weakly curved face.
export function roots(a: number, b: number, c: number): number[] {
  const d = b * b - a * c;
  if (a === 0) return b === 0 ? [] : [-c / (2 * b)];
  if (d < 0) return [];
  const q = -b - (b < 0 ? -1 : 1) * Math.sqrt(d);
  if (q === 0) return [-b / a];
  const t1 = q / a, t2 = c / q;
  return t1 < t2 ? [t1, t2] : [t2, t1];
}

export const reflect = (direction: Vec3, normal: Vec3): Vec3 => at(direction, normal, -2 * dot(direction, normal));

// Snell's law, Macleod, Thin-Film Optical Filters, 5e, Eqs. 2.43–2.44,
// p. 20. The unit normal faces the incident medium. A missing ray denotes TIR.
export function refract(direction: Vec3, normal: Vec3, indexRatio: number): Vec3 | null {
  const cosine = Math.min(1, Math.max(0, -dot(direction, normal)));
  const sineSquared = indexRatio * indexRatio * (1 - cosine * cosine);
  if (sineSquared >= 1) return null;
  return at(scale(direction, indexRatio), normal, indexRatio * cosine - Math.sqrt(1 - sineSquared));
}
