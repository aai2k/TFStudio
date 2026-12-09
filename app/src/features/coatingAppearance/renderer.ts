import { markRowEdges, sampleRow, smoothRowEdges, type Sampler } from './imageSampling.js';
import { presentScene, type AppearanceBackend, type AppearanceQuality } from './presentation.js';
export { appearanceResolution, releaseAppearanceRenderer, type AppearanceBackend, type AppearanceQuality } from './presentation.js';
export { encodeAppearancePixel } from './imageSampling.js';
import { createCadIntersector } from './cadIntersection.js';
import type { CadModel } from './cadModel.js';
import { createEnvironment, type Surround } from './environment.js';
import { directionFrame } from './orbit.js';
import { createLensIntersector, type GeometrySettings, type Intersect } from './geometry.js';
import { at, difference, dot, scale, unit, type Vec3 } from './rays.js';
import type { AppearanceOptics, OpticalResponse } from './optics.js';
import { traceSurface, type TraceContext } from './transport.js';

export { loadAppearanceRoom } from './environment.js';
export interface AppearanceSettings extends GeometrySettings {
  quality: AppearanceQuality;
  engine: 'auto' | 'cpu';
  sampleTiltDeg: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  zoom: number;
  lampAzimuthDeg: number;
  lampElevationDeg: number;
  lampSizeDeg: number;
  lampIntensity: number;
  exposureEv: number;
  surround: Surround;
  reflectionOnly: boolean;
}

export const defaultAppearanceSettings: AppearanceSettings = {
  quality: 'balanced', engine: 'auto',
  shape: 'flat', diameterMm: 50, thicknessMm: 3, frontRadiusMm: 90, backRadiusMm: 90,
  sampleTiltDeg: 18, yawDeg: -30, pitchDeg: 14, rollDeg: 0, zoom: 1.04, lampAzimuthDeg: 16, lampElevationDeg: 29,
  lampSizeDeg: 19, lampIntensity: 4.2, exposureEv: 0, surround: 'studio', reflectionOnly: false,
};

export interface AppearanceScene {
  settings: AppearanceSettings;
  optics: AppearanceOptics;
  cad?: CadModel | null;
  faceOptics?: Readonly<Record<string, OpticalResponse>>;
  background?: ImageData | null;
  environment?: ImageData | null;
  selectedFaceId?: string | null;
}

const intersectors = new WeakMap<CadModel, Intersect>();
function part(scene: AppearanceScene): { center: Vec3; radius: number; intersect: Intersect } {
  const { cad, settings } = scene;
  if (cad && settings.shape === 'cad') {
    let intersect = intersectors.get(cad);
    if (!intersect) { intersect = createCadIntersector(cad); intersectors.set(cad, intersect); }
    const diagonal = difference(cad.bounds.max, cad.bounds.min);
    return { center: at(cad.bounds.min, diagonal, .5), radius: Math.sqrt(dot(diagonal, diagonal)) / 2, intersect };
  }
  return { center: [0, 0, 0], radius: .5 * Math.max(settings.diameterMm, settings.thicknessMm),
    intersect: settings.shape === 'cad' ? () => null : createLensIntersector(settings) };
}

function camera(center: Vec3, radius: number, settings: AppearanceSettings, width: number, height: number) {
  const basis = directionFrame(settings.yawDeg, settings.pitchDeg, settings.sampleTiltDeg, settings.rollDeg);
  const distance = 3.6 * radius;
  const pixelMm = 2.7 * radius / (Math.min(width, height) * settings.zoom);
  const origin = at(center, basis.forward, distance);
  const axis = scale(basis.forward, -distance);
  function ray(x: number, y: number) {
    return unit(at(at(axis, basis.right, (x - width / 2) * pixelMm), basis.up, (height / 2 - y) * pixelMm));
  }
  return { origin, ray };
}

export function pickAppearanceFace(scene: AppearanceScene, width: number, height: number, x: number, y: number): string | null {
  const { center, radius, intersect } = part(scene);
  const { origin, ray } = camera(center, radius, scene.settings, width, height);
  return intersect(origin, ray(x, y), radius * 1e-8)?.faceId ?? null;
}

function faceCoating(scene: AppearanceScene, faceId: string): OpticalResponse {
  if (scene.faceOptics?.[faceId]) return scene.faceOptics[faceId];
  if (scene.settings.shape !== 'cad') {
    if (faceId === 'front') return scene.optics.front;
    if (faceId === 'back') return scene.optics.back;
  }
  return scene.optics.bare;
}

export function createAppearanceSampler(scene: AppearanceScene, width: number, height: number) {
  const { center, radius, intersect } = part(scene);
  const { origin, ray } = camera(center, radius, scene.settings, width, height);
  const radiance = createEnvironment(scene.settings, center, radius, scene.environment, scene.background);
  const epsilon = radius * 1e-8;
  const ctx: TraceContext = { intersect, epsilon, radiance, coating: id => faceCoating(scene, id),
    bulkTransmissionPerMm: scene.optics.bulkTransmissionPerMm, reflectionOnly: scene.settings.reflectionOnly,
    plate: scene.settings.shape === 'flat' ? scene.optics.plate : undefined };
  const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  function onBoundary(x: number, y: number, id: string) {
    return neighbors.some(([dx, dy]) => intersect(origin, ray(x + dx, y + dy), epsilon)?.faceId !== id);
  }
  return (x: number, y: number): Vec3 => {
    const direction = ray(x, y);
    const hit = intersect(origin, direction, epsilon);
    if (!hit) return radiance(origin, direction);
    if (hit.faceId === scene.selectedFaceId && onBoundary(x, y, hit.faceId)) return [.06, .63, 1];
    return traceSurface(ctx, direction, hit);
  };
}


function quickFrame(target: CanvasRenderingContext2D, width: number, height: number, sample: Sampler, exposure: number) {
  const canvas = document.createElement('canvas');
  const reduction = Math.max(1, Math.max(width, height) / 112);
  canvas.width = Math.max(1, Math.round(width / reduction));
  canvas.height = Math.max(1, Math.round(height / reduction));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = ctx.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < image.height; y++) sampleRow(image, y, [width / image.width, height / image.height], sample, exposure);
  ctx.putImageData(image, 0, 0);
  target.drawImage(canvas, 0, 0, width, height);
}

function renderRows(ctx: CanvasRenderingContext2D, image: ImageData, draw: (row: number) => void, done?: () => void) {
  let row = 0;
  function refine() {
    const end = performance.now() + 8;
    const first = row;
    do { draw(row++); } while (row < image.height && performance.now() < end);
    ctx.putImageData(image, 0, 0, 0, first, image.width, row - first);
    if (row < image.height) handle = requestAnimationFrame(refine);
    else done?.();
  }
  let handle = requestAnimationFrame(refine);
  return () => cancelAnimationFrame(handle);
}

function renderCpuAppearance(canvas: HTMLCanvasElement, scene: AppearanceScene): () => void {
  const ctx = canvas.getContext('2d', { alpha: false });
  const { width, height } = canvas;
  if (!ctx || width < 1 || height < 1) return () => {};
  const sample = createAppearanceSampler(scene, width, height);
  const { exposureEv: exposure, quality } = scene.settings;
  const handle = requestAnimationFrame(() => {
    quickFrame(ctx, width, height, sample, exposure);
    const frame = ctx.createImageData(width, height);
    const mask = quality === 'draft' ? undefined : new Uint8Array(width * height);
    const aa = { exposure, samples: quality === 'high' ? 8 as const : 4 as const };
    stop = renderRows(ctx, frame, row => {
      sampleRow(frame, row, [1, 1], sample, exposure);
      if (mask) markRowEdges(frame, mask, row);
    }, () => {
      if (mask) stop = renderRows(ctx, frame, row => smoothRowEdges(frame, mask, row, sample, aa));
    });
  });
  let stop = () => cancelAnimationFrame(handle);
  return () => stop();
}

export function renderAppearance(canvas: HTMLCanvasElement, scene: AppearanceScene,
  onBackend?: (backend: AppearanceBackend) => void): () => void {
  return presentScene(canvas, scene, () => renderCpuAppearance(canvas, scene), onBackend);
}
