import { at, difference, dot, unit, type Vec3 } from './rays.js';
import { directionFrame, radians, rotationAbout } from './orbit.js';
import { panelDistance, smoothRamp } from './studio.js';
import { sampleRadianceMap, type RadianceMap } from './environmentMaps.js';
import { srgbByteToLinear } from './imageSampling.js';
import { createRoomBoundary, type RoomColors } from './roomSurround.js';

export type Surround = 'room' | 'studio' | 'dark' | 'panorama' | 'customRoom';

interface EnvironmentSettings {
  sampleTiltDeg: number;
  lampAzimuthDeg: number;
  lampElevationDeg: number;
  lampSizeDeg: number;
  lampIntensity: number;
  surround: Surround;
  roomColors: RoomColors;
}

function texel(image: ImageData, u: number, v: number): Vec3 {
  const decodeAt = (pixel: number, channel: number) => srgbByteToLinear[image.data[4 * pixel + channel]!]!;
  const x = u * (image.width - 1), y = v * (image.height - 1);
  const left = Math.floor(x), top = Math.floor(y);
  const right = Math.min(left + 1, image.width - 1), bottom = Math.min(top + 1, image.height - 1);
  const dx = x - left, dy = y - top;
  const row = (offset: number, channel: number) =>
    (1 - dx) * decodeAt(offset + left, channel) + dx * decodeAt(offset + right, channel);
  const channel = (i: number) => (1 - dy) * row(top * image.width, i) + dy * row(bottom * image.width, i);
  return [channel(0), channel(1), channel(2)];
}

function panoramaSample(image: RadianceMap, direction: Vec3, offset: number): Vec3 {
  const u = (1 + offset + Math.atan2(direction[0], direction[2]) / (Math.PI * 2)) % 1;
  const v = .5 - Math.asin(Math.max(-1, Math.min(1, direction[1]))) / Math.PI;
  return sampleRadianceMap(image, u, v);
}

export type Radiance = (origin: Vec3, direction: Vec3) => Vec3;

function surroundSampler(settings: EnvironmentSettings, center: Vec3, radius: number, panorama?: RadianceMap | null): Radiance {
  const toRoom = rotationAbout('x', -settings.sampleTiltDeg);
  if (settings.surround === 'dark') return () => [.012, .012, .012];
  if (!panorama) return () => [.14, .14, .14];
  if (settings.surround === 'room') return (_, d) => panoramaSample(panorama, toRoom(d), .36);
  if (settings.surround === 'panorama') return (_, d) => panoramaSample(panorama, toRoom(d), .5);
  // Parallax against the studio enclosure uses the actual point where a ray leaves the glass.
  return (origin, direction) => {
    const o = toRoom(difference(origin, center)), d = toRoom(direction), b = dot(o, d);
    let t = -b + Math.sqrt(Math.max(0, b * b - dot(o, o) + 100 * radius * radius));
    const floorT = d[1] < -1e-8 ? (-1.08 * radius - o[1]) / d[1] : Infinity;
    if (floorT > 0) t = Math.min(t, floorT);
    return panoramaSample(panorama, unit(at(o, d, t)), .83);
  };
}

function diffuser(x: number, y: number, studio: boolean) {
  const u = studio ? .93969262 * x + .34202014 * y : x;
  const v = studio ? -.34202014 * x + .93969262 * y : y;
  const w = studio ? .55 : 1, h = studio ? 1.45 : 1;
  const sd = panelDistance(u, v, w, h, studio ? .12 : .06);
  return { alpha: 1 - smoothRamp(studio ? -.15 : -.08, 0, sd),
    peak: .70 + .30 * Math.exp(-((u / w) ** 2 + (v / h) ** 2)) };
}

function areaLamp(settings: EnvironmentSettings, center: Vec3, radius: number) {
  const lamp = directionFrame(settings.lampAzimuthDeg, settings.lampElevationDeg, settings.sampleTiltDeg);
  const distance = radius * 12;
  const lampCenter = at(center, lamp.forward, distance);
  const halfWidth = distance * Math.tan(radians(settings.lampSizeDeg / 2));
  return (origin: Vec3, direction: Vec3) => {
    const incidence = dot(direction, lamp.forward);
    if (incidence <= 0 || settings.lampIntensity <= 0) return null;
    const relative = difference(origin, lampCenter);
    const t = -dot(relative, lamp.forward) / incidence;
    if (t <= 0) return null;
    const p = at(relative, direction, t);
    const x = dot(p, lamp.right) / halfWidth, y = dot(p, lamp.up) / halfWidth;
    if (settings.surround === 'dark') return Math.abs(x) <= 1 && Math.abs(y) <= 1 ? { t, alpha: 1, peak: 1 } : null;
    if (Math.abs(x) > 2 || Math.abs(y) > 2) return null;
    const mask = diffuser(x, y, settings.surround === 'studio');
    return mask.alpha > 0 ? { t, ...mask } : null;
  };
}

function pictureCard(picture: ImageData, center: Vec3, radius: number) {
  const h = 5 * radius, w = h * picture.width / picture.height;
  return (origin: Vec3, direction: Vec3, lampDistance: number) => {
    const t = (center[2] - 2.2 * radius - origin[2]) / direction[2];
    if (!(t > 0 && t < lampDistance)) return null;
    const p = at(origin, direction, t);
    const u = .5 + (p[0] - center[0]) / w, v = .5 - (p[1] - center[1]) / h;
    return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? texel(picture, u, v) : null;
  };
}

export function createEnvironment(settings: EnvironmentSettings, center: Vec3, radius: number,
  panorama?: RadianceMap | null, picture?: ImageData | null): Radiance {
  const source = areaLamp(settings, center, radius);
  const surround = surroundSampler(settings, center, radius, panorama);
  const room = settings.surround === 'customRoom'
    ? createRoomBoundary(settings.roomColors, center, radius, rotationAbout('x', -settings.sampleTiltDeg)) : null;
  const cardSample = picture && pictureCard(picture, center, radius);
  return (origin, direction) => {
    const boundary = room?.(origin, direction);
    const limit = boundary?.distance ?? Infinity;
    const hit = source(origin, direction);
    const lamp = hit && hit.t < limit ? hit : null;
    const card = cardSample?.(origin, direction, lamp?.t ?? limit);
    if (card) return card;
    if (!lamp) return boundary?.color ?? surround(origin, direction);
    const value = lamp.peak * settings.lampIntensity;
    if (lamp.alpha === 1) return [value, value, value];
    const background = cardSample?.(origin, direction, limit) ?? boundary?.color ?? surround(origin, direction);
    const mix = (x: number) => x + lamp.alpha * (value - x);
    return [mix(background[0]), mix(background[1]), mix(background[2])];
  };
}
