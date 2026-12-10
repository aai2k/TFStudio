import { groundSampleFootprint } from './groundGlass.js';
import { encodeAppearancePixel, srgbByteToLinear } from './imageSampling.js';
import type { Vec3 } from './rays.js';

export const pictureHeightInRadii = 5;
export const pictureDistanceInRadii = 2.2;
const filtered = new WeakMap<ImageData, ImageData>();

export function groundPicture(picture: ImageData): ImageData {
  const cached = filtered.get(picture);
  if (cached) return cached;

  // One texel per scatter footprint at the card, followed by linear interpolation.
  const rows = pictureHeightInRadii / (2 * pictureDistanceInRadii * groundSampleFootprint);
  const height = Math.min(picture.height, Math.ceil(rows));
  const width = Math.min(picture.width, Math.ceil(rows * picture.width / picture.height));
  const data = new Uint8ClampedArray(width * height * 4);
  const sums = new Float64Array(data.length);
  for (let y = 0; y < picture.height; y++) {
    const row = Math.floor((y + .5) * height / picture.height) * width;
    for (let x = 0; x < picture.width; x++) {
      const bin = 4 * (row + Math.floor((x + .5) * width / picture.width));
      const pixel = 4 * (y * picture.width + x);
      sums[bin]! += srgbByteToLinear[picture.data[pixel]!]!;
      sums[bin + 1]! += srgbByteToLinear[picture.data[pixel + 1]!]!;
      sums[bin + 2]! += srgbByteToLinear[picture.data[pixel + 2]!]!;
      sums[bin + 3]! += 1;
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    const count = sums[i + 3]!;
    const rgb: Vec3 = [sums[i]! / count, sums[i + 1]! / count, sums[i + 2]! / count];
    data.set(encodeAppearancePixel(rgb, 0), i);
    data[i + 3] = 255;
  }
  const result = { width, height, data, colorSpace: picture.colorSpace };
  filtered.set(picture, result);
  return result;
}
