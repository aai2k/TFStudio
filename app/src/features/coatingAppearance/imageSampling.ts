import type { Vec3 } from './rays.js';

export const selectedFaceColor: Vec3 = [.015, .35, 1];
export const selectedFaceOpacity = .28;

/** Composite the selection in display space, then return to the sampler's linear radiance units. */
export function highlightFace(color: Vec3, displayWhite: number): Vec3 {
  const white = Math.max(displayWhite, ...color);
  const channel = (i: 0 | 1 | 2) => (1 - selectedFaceOpacity) * Math.max(0, color[i]) + selectedFaceOpacity * selectedFaceColor[i] * white;
  return [channel(0), channel(1), channel(2)];
}

// IEC 61966-2-1. Decode before interpolating colors in linear light.
export const srgbByteToLinear = Float64Array.from({ length: 256 }, (_, i) => {
  const s = i / 255;
  return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
});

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

const fourSubpixels = [[.125, .375], [.375, .875], [.625, .125], [.875, .625]] as const;

// One ray per cell in a 4 x 4 grid, with 16 equally spaced strata on each axis.
export const highSubpixels = [13, 2, 7, 11, 15, 3, 9, 5, 14, 1, 8, 4, 12, 0, 6, 10]
  .map((y, x) => [(x + .5) / 16, (y + .5) / 16] as const);

function averagePixel(x: number, y: number, sample: Sampler, offsets: readonly (readonly [number, number])[]): Vec3 {
  const sum: Vec3 = [0, 0, 0];
  for (const [dx, dy] of offsets) {
    const color = sample(x + dx, y + dy);
    sum[0] += color[0];
    sum[1] += color[1];
    sum[2] += color[2];
  }
  const n = offsets.length;
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

export function smoothRowEdges(image: ImageData, mask: Uint8Array, row: number, sample: Sampler, exposure: number) {
  const offset = row * image.width;
  for (let x = 0; x < image.width; x++) {
    if (!mask[offset + x]) continue;
    const rgb = encodeAppearancePixel(averagePixel(x, row, sample, fourSubpixels), exposure);
    image.data.set(rgb, (offset + x) * 4);
  }
}

export function sampleHighRow(image: ImageData, row: number, [start, end]: readonly [number, number], sample: Sampler, exposure: number) {
  let offset = (row * image.width + start) * 4;
  for (let x = start; x < end; x++) {
    const rgb = encodeAppearancePixel(averagePixel(x, row, sample, highSubpixels), exposure);
    image.data.set(rgb, offset);
    image.data[offset + 3] = 255;
    offset += 4;
  }
}
