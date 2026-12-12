import { at, difference, dot, type Vec3 } from './rays.js';
import { directionFrame, radians } from './orbit.js';
import { groundSampleFootprint } from './groundGlass.js';
export type Surround = 'room' | 'studio' | 'softbox' | 'dark' | 'panorama' | 'customRoom';

export interface LampSettings {
  sampleTiltDeg: number;
  lampAzimuthDeg: number;
  lampElevationDeg: number;
  lampSizeDeg: number;
  lampIntensity: number;
  surround: Surround;
}

export function smoothRamp(low: number, high: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** Signed distance in panel-plane coordinates. Negative values lie inside the fabric. */
export function panelDistance(x: number, y: number, halfWidth: number, halfHeight: number, corner: number) {
  const px = Math.abs(x) - halfWidth + corner, py = Math.abs(y) - halfHeight + corner;
  return Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - corner;
}

function panelCoverage(center: number, extent: number, footprint: number) {
  const overlap = Math.min(extent, center + footprint) - Math.max(-extent, center - footprint);
  return Math.max(0, overlap) / (2 * footprint);
}

function diffuser(x: number, y: number, studio: boolean, dark: boolean, footprint: number) {
  const u = studio ? .93969262 * x + .34202014 * y : x;
  const v = studio ? -.34202014 * x + .93969262 * y : y;
  const w = studio ? .55 : 1, h = studio ? 1.45 : 1;
  if (footprint > 0) {
    // Box average of a panel over one angular sample cell. A small emitter
    // contributes in proportion to its coverage even between sample directions.
    return { alpha: panelCoverage(u, w, footprint) * panelCoverage(v, h, footprint),
      peak: dark ? 1 : .70 + .30 * Math.exp(-(Math.min(1, Math.abs(u / w)) ** 2 + Math.min(1, Math.abs(v / h)) ** 2)) };
  }
  if (dark) return { alpha: Math.abs(u) <= 1 && Math.abs(v) <= 1 ? 1 : 0, peak: 1 };
  const sd = panelDistance(u, v, w, h, studio ? .12 : .06);
  return { alpha: 1 - smoothRamp(studio ? -.15 : -.08, 0, sd),
    peak: .70 + .30 * Math.exp(-((u / w) ** 2 + (v / h) ** 2)) };
}

export function areaLamp(settings: LampSettings, center: Vec3, radius: number) {
  const lamp = directionFrame(settings.lampAzimuthDeg, settings.lampElevationDeg, settings.sampleTiltDeg);
  const distance = radius * 12;
  const lampCenter = at(center, lamp.forward, distance);
  const halfWidth = distance * Math.tan(radians(settings.lampSizeDeg / 2));
  return (origin: Vec3, direction: Vec3, diffuse: boolean) => {
    const incidence = dot(direction, lamp.forward);
    if (incidence <= 0 || settings.lampIntensity <= 0) return null;
    const relative = difference(origin, lampCenter);
    const t = -dot(relative, lamp.forward) / incidence;
    if (t <= 0) return null;
    const p = at(relative, direction, t);
    const x = dot(p, lamp.right) / halfWidth, y = dot(p, lamp.up) / halfWidth;
    if (!diffuse && (Math.abs(x) > 2 || Math.abs(y) > 2)) return null;
    const footprint = diffuse ? groundSampleFootprint * (t / halfWidth) / incidence : 0;
    const mask = diffuser(x, y, settings.surround === 'studio', settings.surround === 'dark', footprint);
    return mask.alpha > 0 ? { t, ...mask } : null;
  };
}
