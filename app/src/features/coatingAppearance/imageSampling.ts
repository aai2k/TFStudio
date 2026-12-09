import type { Vec3 } from './rays.js';

function srgbByte(linear: number) {
  const v = Math.max(0, linear);
  return Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
}

export function encodeAppearancePixel(linear: Vec3, exposureEv: number): Vec3 {
  const exposure = 2 ** exposureEv;
  const gain = exposure / Math.max(1, exposure * Math.max(...linear));
  return [srgbByte(linear[0] * gain), srgbByte(linear[1] * gain), srgbByte(linear[2] * gain)];
}

export type Sampler = (x: number, y: number) => Vec3;

export function sampleRow(image: ImageData, row: number, step: readonly [number, number], sample: Sampler, exposure: number) {
  let offset = row * image.width * 4;
  for (let col = 0; col < image.width; col++) {
    const linear = sample((col + .5) * step[0], (row + .5) * step[1]);
    const rgb = encodeAppearancePixel(linear, exposure);
    image.data[offset++] = rgb[0];
    image.data[offset++] = rgb[1];
    image.data[offset++] = rgb[2];
    image.data[offset++] = 255;
  }
}

function highContrast(data: Uint8ClampedArray, a: number, b: number) {
  for (let channel = 0; channel < 3; channel++) {
    if (Math.abs(data[4 * a + channel]! - data[4 * b + channel]!) >= 12) return true;
  }
  return false;
}

// Mark both sides while all original center samples are still available.
export function markRowEdges(image: ImageData, mask: Uint8Array, row: number) {
  const offset = row * image.width;
  for (let x = 0; x < image.width; x++) {
    const i = offset + x;
    if (x > 0 && highContrast(image.data, i, i - 1)) mask[i] = mask[i - 1] = 1;
    if (row > 0 && highContrast(image.data, i, i - image.width)) mask[i] = mask[i - image.width] = 1;
  }
}

// Eight equal-area strata along both axes, with a fixed permutation for
// deterministic coverage as the camera moves.
const subpixels = [3, 0, 6, 2, 7, 5, 1, 4].map((y, x) => [(x + .5) / 8, (y + .5) / 8] as const);
const fourSubpixels = [[.125, .375], [.375, .875], [.625, .125], [.875, .625]] as const;

export function smoothRowEdges(image: ImageData, mask: Uint8Array, row: number, sample: Sampler,
  settings: { exposure: number; samples: 4 | 8 }) {
  const offsets = settings.samples === 4 ? fourSubpixels : subpixels;
  const offset = row * image.width;
  for (let x = 0; x < image.width; x++) {
    if (!mask[offset + x]) continue;
    const sum: Vec3 = [0, 0, 0];
    for (const [dx, dy] of offsets) {
      const color = sample(x + dx, row + dy);
      sum[0] += color[0];
      sum[1] += color[1];
      sum[2] += color[2];
    }
    const n = offsets.length;
    const rgb = encodeAppearancePixel([sum[0] / n, sum[1] / n, sum[2] / n], settings.exposure);
    image.data.set(rgb, (offset + x) * 4);
  }
}
