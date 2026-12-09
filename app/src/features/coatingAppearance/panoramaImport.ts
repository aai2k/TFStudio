import type { RadianceMap } from './environmentMaps.js';
import { srgbByteToLinear } from './imageSampling.js';
import { decodeRgbeScanlines } from './rgbeScanlines.js';

// Match the largest built-in map (32 MiB packed) and allow room for RGBE packet headers.
const maxWidth = 4096;
const maxFileBytes = 40 * 1024 * 1024;
const hdrHeaderLimit = 64 * 1024;
export const panoramaFileTypes = '.hdr,.png,.jpg,.jpeg,.webp';

export type PanoramaErrorCode = 'panoramaFormat' | 'panoramaAspect' | 'panoramaDimensions' | 'panoramaSize' | 'panoramaReadError';

export class PanoramaError extends Error {
  constructor(readonly code: PanoramaErrorCode) { super(code); }
}

function checkDimensions(width: number, height: number) {
  if (!(height > 0) || width !== 2 * height) throw new PanoramaError('panoramaAspect');
  if (width > maxWidth) throw new PanoramaError('panoramaDimensions');
}

function hdrHeader(bytes: Uint8Array) {
  const decoder = new TextDecoder();
  let start = 0;
  function line() {
    const end = bytes.indexOf(10, start);
    if (end < 0 || end >= hdrHeaderLimit) throw new PanoramaError('panoramaReadError');
    const decoded = decoder.decode(bytes.subarray(start, end)).trim();
    start = end + 1;
    return decoded;
  }
  if (!/^#\?(RADIANCE|RGBE)$/.test(line())) throw new PanoramaError('panoramaFormat');
  let format = '';
  for (let entry = line(); entry; entry = line()) {
    if (entry.startsWith('FORMAT=')) format = entry.slice(7).trim();
  }
  if (format !== '32-bit_rle_rgbe') throw new PanoramaError('panoramaFormat');
  return { ...scanlineLayout(line()), start };
}

function scanlineLayout(resolutionLine: string) {
  const resolution = /^([+-])([XY])\s+(\d+)\s+([+-])([XY])\s+(\d+)$/.exec(resolutionLine);
  if (!resolution || resolution[2] === resolution[5]) throw new PanoramaError('panoramaReadError');
  const [, majorSign, majorAxis, majorCount, minorSign, , minorCount] = resolution;
  const rowsFirst = majorAxis === 'Y';
  const major = { sign: majorSign, count: Number(majorCount) }, minor = { sign: minorSign, count: Number(minorCount) };
  const [x, y] = rowsFirst ? [minor, major] : [major, minor];
  const { count: width } = x, { count: height } = y;
  checkDimensions(width, height);
  const xStep = x.sign === '+' ? 1 : -1;
  const yStep = y.sign === '-' ? width : -width;
  const firstPixel = (xStep < 0 ? width - 1 : 0) + (yStep < 0 ? (height - 1) * width : 0);
  const [majorStep, minorStep] = rowsFirst ? [yStep, xStep] : [xStep, yStep];
  return { width, height, scanlineWidth: minor.count, majorStep, minorStep, firstPixel };
}

export function decodeRadiancePanorama(bytes: Uint8Array): RadianceMap {
  const { width, height, ...layout } = hdrHeader(bytes);
  let data: Uint32Array;
  try {
    data = decodeRgbeScanlines(bytes, { width, height, ...layout });
  } catch {
    throw new PanoramaError('panoramaReadError');
  }
  packRadiance(data);
  return { width, height, data };
}

function packRadiance(data: Uint32Array) {
  let maxExponent = 0;
  for (const pixel of data) maxExponent = Math.max(maxExponent, pixel >>> 24);
  // Both formats use base-2 exponents. Apply a common exposure only when a highlight exceeds RGB9_E5.
  const bias = Math.max(113, maxExponent - 31);
  const scales = Float64Array.from({ length: 256 }, (_, e) => e === 0 ? 0 : 2 ** Math.min(0, e - bias));
  for (let i = 0; i < data.length; i++) {
    const word = data[i]!;
    const e = word >>> 24;
    const scale = scales[e]!;
    const r = Math.round(((word & 255) * 2 + 1) * scale);
    const g = Math.round((((word >>> 8) & 255) * 2 + 1) * scale);
    const b = Math.round((((word >>> 16) & 255) * 2 + 1) * scale);
    data[i] = r | (g << 9) | (b << 18) | (Math.max(0, e - bias) << 27);
  }
}

export function packSrgbPanorama({ data: pixels, width, height }: ImageData): RadianceMap {
  checkDimensions(width, height);
  const data = new Uint32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    const alpha = pixels[p + 3]! / 255;
    const r = srgbByteToLinear[pixels[p]!]! * alpha;
    const g = srgbByteToLinear[pixels[p + 1]!]! * alpha;
    const b = srgbByteToLinear[pixels[p + 2]!]! * alpha;
    // OpenGL ES 3.0 §3.8.3, RGB9_E5 shared exponent and rounded mantissas.
    const peak = Math.max(r, g, b);
    let e = Math.max(0, Math.floor(Math.log2(peak)) + 16);
    if (Math.round(peak * 2 ** (24 - e)) === 512) e++;
    const scale = 2 ** (24 - e);
    data[i] = Math.round(r * scale) | (Math.round(g * scale) << 9) | (Math.round(b * scale) << 18) | (e << 27);
  }
  return { width, height, data };
}

async function decodeSrgbFile(file: File): Promise<RadianceMap> {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    checkDimensions(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
    if (!context) throw new PanoramaError('panoramaReadError');
    context.drawImage(image, 0, 0);
    return packSrgbPanorama(context.getImageData(0, 0, width, height));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function importPanorama(file: File): Promise<RadianceMap> {
  if (file.size > maxFileBytes) throw new PanoramaError('panoramaSize');
  if (/\.hdr$/i.test(file.name)) return decodeRadiancePanorama(new Uint8Array(await file.arrayBuffer()));
  if (/\.(png|jpe?g|webp)$/i.test(file.name)) return decodeSrgbFile(file);
  throw new PanoramaError('panoramaFormat');
}
