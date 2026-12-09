import { at, dot, reflect, unit, type Vec3 } from './rays.js';

export const groundSampleCount = 19;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

// Equal-area samples on a tangent disk for a fixed preview spread.
export const groundOffsets = Array.from({ length: groundSampleCount }, (_, i) => {
  const radius = .72 * Math.sqrt((i + .5) / groundSampleCount);
  return [radius * Math.cos(i * goldenAngle), radius * Math.sin(i * goldenAngle)] as const;
});

export function groundDirection(direction: Vec3, hemisphere: Vec3, sample: number, event: number): Vec3 {
  // Permute the disk samples between interfaces to vary consecutive deflections.
  const [u, v] = groundOffsets[(sample * (event + 1) + 7 * event) % groundSampleCount]!;
  const [x, y, z] = direction;
  // Duff et al., Building an Orthonormal Basis, Revisited (2017), Listing 2.
  const sign = z >= 0 ? 1 : -1;
  const a = -1 / (sign + z), b = x * y * a;
  const tangent: Vec3 = [1 + sign * x * x * a, sign * b, -sign * x];
  const bitangent: Vec3 = [b, sign + y * y * a, -y];
  const scattered = unit(at(at(direction, tangent, u), bitangent, v));
  // Fold glancing samples into the outgoing medium without losing their weights.
  return dot(scattered, hemisphere) < 0 ? reflect(scattered, hemisphere) : scattered;
}
