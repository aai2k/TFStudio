import type { Vec3 } from './rays.js';
import type { AppearanceQuality } from './renderer.js';
import type { Surround } from './studio.js';

/** Linear RGB9_E5 texels, ordered from the top of the equirectangular image. */
export interface RadianceMap {
  width: number;
  height: number;
  data: Uint32Array;
  preview?: RadianceMap;
}

export type BuiltInPanorama = 'room' | 'studio' | 'softbox';

const widths: Record<AppearanceQuality, number> = { draft: 512, balanced: 1024, high: 4096 };
const maps = import.meta.glob<string>('./environments/*.rgb9e5', { eager: true, query: '?url', import: 'default' });
const exponentScale = Float64Array.from({ length: 32 }, (_, exponent) => 2 ** (exponent - 24));

function texel(data: Uint32Array, pixel: number, weight: number): [number, number, number] {
  const value = data[pixel]!;
  const scale = weight * exponentScale[value >>> 27]!;
  return [(value & 511) * scale, ((value >>> 9) & 511) * scale, ((value >>> 18) & 511) * scale];
}

export function sampleRadianceMap({ width, height, data }: RadianceMap, u: number, v: number): Vec3 {
  // Match normalized WebGL coordinates, REPEAT longitude and CLAMP_TO_EDGE latitude.
  const x = u * width - .5, y = Math.max(0, Math.min(height - 1, v * height - .5));
  const left = Math.floor(x), top = Math.floor(y);
  const x0 = (left + width) % width, x1 = (left + 1) % width;
  const y0 = top * width, y1 = Math.min(top + 1, height - 1) * width;
  const dx = x - left, dy = y - top;
  const a = texel(data, y0 + x0, (1 - dx) * (1 - dy)), b = texel(data, y0 + x1, dx * (1 - dy));
  const c = texel(data, y1 + x0, (1 - dx) * dy), d = texel(data, y1 + x1, dx * dy);
  return [a[0] + b[0] + c[0] + d[0], a[1] + b[1] + c[1] + d[1], a[2] + b[2] + c[2] + d[2]];
}

// Inverse of encode_rows in tools/pack_appearance_environments.py.
function restoreStudio(bytes: Uint8Array, width: number) {
  const pixels = new Uint32Array(bytes.length / 2);
  for (let row = 0; row < pixels.length; row += width) {
    let level = 0;
    for (let i = row; i < row + width; i++) {
      const code = bytes[i]! | (bytes[i + pixels.length]! << 8);
      level += (code >> 1) ^ -(code & 1);
      // Each exponent adds 64 levels. Exponent zero also holds subnormal values.
      const exponent = Math.max(0, (level >> 6) - 1);
      const value = level - (exponent << 6);
      pixels[i] = (exponent << 27) | (value << 20) | (value << 11) | (value << 2);
    }
  }
  return pixels;
}

function restoreColor(bytes: Uint8Array, width: number) {
  // Only copy one scanline so the 4K map can expand in place.
  const pixels = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  const row = new Uint8Array(width * 4);
  for (let start = 0; start < pixels.length; start += width) {
    row.set(bytes.subarray(start * 4, start * 4 + row.length));
    let redGreen = 0, green = 0, blueGreen = 0, exponent = 0;
    for (let x = 0; x < width; x++) {
      redGreen += row[3 * x]!;
      green += row[3 * x + 1]!;
      blueGreen += row[3 * x + 2]!;
      exponent += row[3 * width + x]!;
      pixels[start + x] = (exponent << 27) | (((blueGreen + green) & 127) << 20)
        | ((green & 127) << 11) | (((redGreen + green) & 127) << 2);
    }
  }
  return pixels;
}

function byteCount(surround: Surround, width: number, height: number) {
  return width * height * (surround === 'studio' ? 2 : 4);
}

export async function loadAppearanceEnvironment(surround: BuiltInPanorama, quality: AppearanceQuality,
  signal?: AbortSignal): Promise<RadianceMap> {
  const url = maps[`./environments/${surround}-${quality}.rgb9e5`];
  if (!url) throw new Error('Missing environment asset.');
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error('Could not read the environment asset.');
  const width = widths[quality], height = width / 2;
  const bytes = new Uint8Array(byteCount(surround, width, height));
  const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader();
  let offset = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes.set(chunk.value, offset);
      offset += chunk.value.length;
    }
  } finally { await reader.cancel(); }
  return decodeEnvironment(bytes.subarray(0, offset), quality, surround);
}

export function decodeEnvironment(bytes: Uint8Array, quality: AppearanceQuality, surround: Surround): RadianceMap {
  const width = widths[quality], height = width / 2;
  if (bytes.length !== byteCount(surround, width, height)) throw new Error('Environment asset size does not match its resolution.');
  const data = surround === 'studio' ? restoreStudio(bytes, width) : restoreColor(bytes, width);
  return { width, height, data };
}
