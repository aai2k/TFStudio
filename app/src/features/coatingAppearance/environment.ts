import { at, difference, dot, unit, type Vec3 } from './rays.js';
import { rotationAbout } from './orbit.js';
import { areaLamp, type LampSettings } from './studio.js';
import { sampleRadianceMap, type RadianceMap } from './environmentMaps.js';
import { srgbByteToLinear } from './imageSampling.js';
import { createRoomBoundary, type RoomColors } from './roomSurround.js';
import { groundPicture, pictureDistanceInRadii, pictureHeightInRadii } from './groundPicture.js';

export type { Surround } from './studio.js';

interface EnvironmentSettings extends LampSettings {
  roomColors: RoomColors;
}

function texel(image: ImageData, u: number, v: number, diffuse: boolean): Vec3 {
  const decodeAt = (pixel: number, channel: number) => srgbByteToLinear[image.data[4 * pixel + channel]!]!;
  const coordinate = (value: number, size: number) => diffuse
    ? Math.max(0, Math.min(size - 1, value * size - .5)) : value * (size - 1);
  const x = coordinate(u, image.width), y = coordinate(v, image.height);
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

export type Radiance = (origin: Vec3, direction: Vec3, diffuse?: boolean) => Vec3;

function surroundSampler(settings: EnvironmentSettings, center: Vec3, radius: number, panorama?: RadianceMap | null): Radiance {
  const toRoom = rotationAbout('x', -settings.sampleTiltDeg);
  if (settings.surround === 'dark') return () => [.012, .012, .012];
  if (!panorama) return () => [.14, .14, .14];
  if (settings.surround === 'room') return (_, d) => panoramaSample(panorama, toRoom(d), .36);
  if (settings.surround === 'panorama' || settings.surround === 'softbox') return (_, d) => panoramaSample(panorama, toRoom(d), .5);
  // Parallax against the studio enclosure uses the actual point where a ray leaves the glass.
  return (origin, direction) => {
    const o = toRoom(difference(origin, center)), d = toRoom(direction), b = dot(o, d);
    let t = -b + Math.sqrt(Math.max(0, b * b - dot(o, o) + 100 * radius * radius));
    const floorT = d[1] < -1e-8 ? (-1.08 * radius - o[1]) / d[1] : Infinity;
    if (floorT > 0) t = Math.min(t, floorT);
    return panoramaSample(panorama, unit(at(o, d, t)), .83);
  };
}

function pictureCard(picture: ImageData, center: Vec3, radius: number) {
  const h = pictureHeightInRadii * radius, w = h * picture.width / picture.height;
  let filteredPicture: ImageData | undefined;
  return (origin: Vec3, direction: Vec3, lampDistance: number, diffuse: boolean) => {
    const t = (center[2] - pictureDistanceInRadii * radius - origin[2]) / direction[2];
    if (!(t > 0 && t < lampDistance)) return null;
    const p = at(origin, direction, t);
    const u = .5 + (p[0] - center[0]) / w, v = .5 - (p[1] - center[1]) / h;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    return texel(diffuse ? (filteredPicture ??= groundPicture(picture)) : picture, u, v, diffuse);
  };
}

export function createEnvironment(settings: EnvironmentSettings, center: Vec3, radius: number,
  panorama?: RadianceMap | null, picture?: ImageData | null): Radiance {
  const source = areaLamp(settings, center, radius);
  const surround = surroundSampler(settings, center, radius, panorama);
  const room = settings.surround === 'customRoom'
    ? createRoomBoundary(settings.roomColors, center, radius, rotationAbout('x', -settings.sampleTiltDeg)) : null;
  const cardSample = picture && pictureCard(picture, center, radius);
  return (origin, direction, diffuse = false) => {
    const boundary = room?.(origin, direction);
    const limit = boundary?.distance ?? Infinity;
    const hit = source(origin, direction, diffuse);
    const lamp = hit && hit.t < limit ? hit : null;
    const card = cardSample?.(origin, direction, lamp?.t ?? limit, diffuse);
    if (card) return card;
    if (!lamp) return boundary?.color ?? surround(origin, direction);
    const value = lamp.peak * settings.lampIntensity;
    if (lamp.alpha === 1) return [value, value, value];
    const background = cardSample?.(origin, direction, limit, diffuse) ?? boundary?.color ?? surround(origin, direction);
    const mix = (x: number) => x + lamp.alpha * (value - x);
    return [mix(background[0]), mix(background[1]), mix(background[2])];
  };
}
