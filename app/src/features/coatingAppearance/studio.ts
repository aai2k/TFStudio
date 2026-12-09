import capturedLuminance from './studio-small-09-luminance.b64?raw';
import type { Vec3 } from './rays.js';

export type RadianceMap = Pick<ImageData, 'width' | 'height' | 'data'>;

export function smoothRamp(low: number, high: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** Signed distance in panel-plane coordinates. Negative values lie inside the fabric. */
export function panelDistance(x: number, y: number, halfWidth: number, halfHeight: number, corner: number) {
  const px = Math.abs(x) - halfWidth + corner, py = Math.abs(y) - halfHeight + corner;
  return Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - corner;
}

function tabletop(x: number, z: number) {
  // A charcoal card on matte paper gives transparent and lightly coated glass
  // a background edge for judging parallax. Coordinates are in sample radii.
  const u = .924 * (x + .55) - .383 * (z + 1.2);
  const v = .383 * (x + .55) + .924 * (z + 1.2);
  const edge = panelDistance(u, v, 7, 5, .15);
  const card = 1 - smoothRamp(-.18, .18, edge);
  const paper = .055 + .09 * Math.exp(-.065 * (x - 1.7) ** 2 - .09 * (z + 1) ** 2);
  const charcoal = .012 + .048 * Math.exp(-.13 * (x + .7) ** 2 - .18 * (z + 2.0) ** 2);
  return paper + card * (charcoal - paper);
}

function studioLight(x: number, y: number, z: number, lamps: number): Vec3 {
  // Back the sample with a slate sweep; retain the captured softboxes and flags around it.
  const rear = smoothRamp(-.18, .56, -z);
  const wash = Math.exp(-1.7 * ((x + .08) / .86) ** 2 - 1.3 * ((y + .40) / .50) ** 2);
  const cove = .014 + .12 * wash;
  // A lit diffusion screen across the camera side gives polished glass a broad reflection.
  const stripe = (x * .80 - y * .60 + .04) / .34;
  lamps += smoothRamp(.12, .68, z) * (1.85 * Math.exp(-stripe * stripe) + .21);
  const wall: Vec3 = [lamps + rear * (.85 * cove - lamps), lamps + rear * (.97 * cove - lamps), lamps + rear * (1.12 * cove - lamps)];
  if (y >= -.108) return wall;
  const t = -1.08 / y, floor = tabletop(t * x, t * z), a = 1 - smoothRamp(3, 10, t);
  return [wall[0] + a * (.88 * floor - wall[0]), wall[1] + a * (.97 * floor - wall[1]), wall[2] + a * (1.10 * floor - wall[2])];
}

// 12 logarithmic stops in each channel retain the radiance of bright diffusers.
const logByte = (linear: number) => Math.round(255 * Math.log2(1 + 16 * linear) / 12);
export const studioChannel = Float64Array.from({ length: 256 }, (_, i) => (2 ** (12 * i / 255) - 1) / 16);
let studioMap: RadianceMap | undefined;

// Studio Small 09, Sergej Majboroda, CC0. https://polyhaven.com/a/studio_small_09
// The 1k Radiance capture (MD5 d5d7eb9d26d341d6aa4d11c1a54fd97c) is stored as
// Rec. 709 luminance, encoded as round(255 * log2(1 + 64 * Y) / 16).
// Using the measured luminance distribution keeps the selected illuminant's spectrum.
export function getStudioMap(): RadianceMap {
  if (studioMap) return studioMap;
  const width = 1024, height = 512, capture = atob(capturedLuminance.trim());
  const levels = Float64Array.from({ length: 256 }, (_, i) => .16 * (2 ** (16 * i / 255) - 1) / 64);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const el = (.5 - j / (height - 1)) * Math.PI, horizontal = Math.cos(el);
    for (let i = 0; i < width; i++) {
      const az = (i / (width - 1) - .5) * 2 * Math.PI;
      const pixel = j * width + (i + 292) % width;
      const color = studioLight(Math.sin(az) * horizontal, Math.sin(el), Math.cos(az) * horizontal, levels[capture.charCodeAt(pixel)]!);
      const offset = (j * width + i) * 4;
      data[offset] = logByte(color[0]);
      data[offset + 1] = logByte(color[1]);
      data[offset + 2] = logByte(color[2]);
      data[offset + 3] = 255;
    }
  }
  studioMap = { width, height, data };
  return studioMap;
}
