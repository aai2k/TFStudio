import { at, dot, reflect, scale, unit, type Vec3 } from './rays.js';
import { sampleOpticalTable, type OpticalTable } from './optics.js';

export const groundSampleCount = 19;
export const groundSampleFootprint = 1 / Math.sqrt(groundSampleCount);
export const groundGrainMm = .55;
export const groundGrainSlope = .18;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const diffusePowers = new WeakMap<OpticalTable, { reflection: Vec3; transmission: Vec3 }>();

export function groundPower(table: OpticalTable) {
  const cached = diffusePowers.get(table);
  if (cached) return cached;

  // Diffuse Fresnel average (Jensen et al., SIGGRAPH 2001, §2.2).
  // Each angular interval carries its projected area on the unit disk.
  const reflection: Vec3 = [0, 0, 0], transmission: Vec3 = [0, 0, 0];
  for (let angle = 0; angle < 90; angle++) {
    const weight = Math.sin((angle + 1) * Math.PI / 180) ** 2 - Math.sin(angle * Math.PI / 180) ** 2;
    const r = sampleOpticalTable(table.reflection, angle + .5);
    const t = sampleOpticalTable(table.transmission, angle + .5);
    for (const channel of [0, 1, 2] as const) {
      const boundedR = Math.min(r[channel], 1);
      reflection[channel] += weight * boundedR;
      transmission[channel] += weight * Math.min(t[channel], 1 - boundedR);
    }
  }
  const power = { reflection, transmission };
  diffusePowers.set(table, power);
  return power;
}

// The BSDF uses projected solid angle (Macleod 5e, Eq. 16.28, p. 624).
// Equal-area disk samples project to a cosine hemisphere (pbrt 4e, §A.5.3).
export const groundOffsets = Array.from({ length: groundSampleCount }, (_, i) => {
  const radius = Math.sqrt((i + .5) / groundSampleCount);
  return [radius * Math.cos(i * goldenAngle), radius * Math.sin(i * goldenAngle)] as const;
});

function grainHeight(x: number, y: number, z: number) {
  const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  const mixed = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((mixed ^ (mixed >>> 15)) >>> 8) / 16777216;
}

export function groundNormal(point: Vec3, normal: Vec3): Vec3 {
  // Gradient of a smooth height field in part coordinates. The field only
  // tilts the scattering lobe. Intersections use the original surface.
  const [x, y, z] = scale(point, 1 / groundGrainMm);
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const u = x - ix, v = y - iy, w = z - iz;
  const fade = (t: number) => t * t * (3 - 2 * t);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const fx = fade(u), fy = fade(v), fz = fade(w);
  const a = grainHeight(ix, iy, iz), b = grainHeight(ix + 1, iy, iz);
  const c = grainHeight(ix, iy + 1, iz), d = grainHeight(ix + 1, iy + 1, iz);
  const e = grainHeight(ix, iy, iz + 1), f = grainHeight(ix + 1, iy, iz + 1);
  const g = grainHeight(ix, iy + 1, iz + 1), h = grainHeight(ix + 1, iy + 1, iz + 1);
  const xy0 = mix(a, b, fx), xy1 = mix(c, d, fx), xy2 = mix(e, f, fx), xy3 = mix(g, h, fx);
  const slope: Vec3 = [
    6 * u * (1 - u) * mix(mix(b - a, d - c, fy), mix(f - e, h - g, fy), fz),
    6 * v * (1 - v) * mix(xy1 - xy0, xy3 - xy2, fz),
    6 * w * (1 - w) * (mix(xy2, xy3, fy) - mix(xy0, xy1, fy)),
  ];
  return unit(at(normal, at(slope, normal, -dot(slope, normal)), -groundGrainSlope));
}

export function groundDirection(normal: Vec3, grain: Vec3, sample: number, event: number): Vec3 {
  // Permute the disk samples between interfaces to vary consecutive deflections.
  const [u, v] = groundOffsets[(sample * (event + 1) + 7 * event) % groundSampleCount]!;
  const [x, y, z] = grain;
  // Duff et al., Building an Orthonormal Basis, Revisited (2017), Listing 2.
  const sign = normal[2] >= 0 ? 1 : -1;
  const a = -1 / (sign + z), b = x * y * a;
  const tangent: Vec3 = [1 + sign * x * x * a, sign * b, -sign * x];
  const bitangent: Vec3 = [b, sign + y * y * a, -y];
  const ray = at(at(scale(grain, Math.sqrt(1 - u * u - v * v)), tangent, u), bitangent, v);
  return dot(ray, normal) < 0 ? reflect(ray, normal) : ray;
}
