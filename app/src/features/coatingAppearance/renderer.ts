import { markRowEdges, sampleHighRow, sampleRow, smoothRowEdges, type Sampler } from './imageSampling.js';
import { presentScene, type AppearanceBackend, type AppearanceQuality } from './presentation.js';
export { appearanceResolution, releaseAppearanceRenderer, type AppearanceBackend, type AppearanceQuality } from './presentation.js';
export { encodeAppearancePixel } from './imageSampling.js';
import { createCadIntersector } from './cadIntersection.js';
import { cadBoundsFrame, type CadModel } from './cadModel.js';
import { createEnvironment, type Surround } from './environment.js';
import type { RadianceMap } from './environmentMaps.js';
import { defaultRoomColors, type RoomColors } from './roomSurround.js';
import { directionFrame } from './orbit.js';
import { appearanceProjection, softboxView, type AppearanceView } from './camera.js';
import { createLensIntersector, lensRadius, type GeometrySettings, type Intersect } from './geometry.js';
import { angleDegrees, at, scale, unit, type Vec3 } from './rays.js';
import type { AppearanceOptics, OpticalResponse } from './optics.js';
import { traceSurface, type TraceContext } from './transport.js';
import { hasGroundPlateFace } from './coatingSourcesFaces.js';

export interface AppearanceSettings extends GeometrySettings, AppearanceView {
  quality: AppearanceQuality;
  engine: 'auto' | 'cpu';
  sampleTiltDeg: number;
  lampAzimuthDeg: number;
  lampElevationDeg: number;
  lampSizeDeg: number;
  lampIntensity: number;
  exposureEv: number;
  surround: Surround;
  roomColors: RoomColors;
  reflectionOnly: boolean;
}

export const defaultAppearanceSettings: AppearanceSettings = {
  quality: 'balanced', engine: 'auto',
  shape: 'flat', diameterMm: 50, thicknessMm: 3, frontRadiusMm: 90, backRadiusMm: 90,
  ...softboxView, sampleTiltDeg: 0, lampAzimuthDeg: 16, lampElevationDeg: 29,
  lampSizeDeg: 19, lampIntensity: 0, exposureEv: -.6, surround: 'softbox', roomColors: defaultRoomColors, reflectionOnly: false,
};

export interface AppearanceScene {
  settings: AppearanceSettings;
  optics: AppearanceOptics;
  cad?: CadModel | null;
  faceOptics?: Readonly<Record<string, OpticalResponse>>;
  groundFaces?: ReadonlySet<string>;
  blackenedFaces?: ReadonlySet<string>;
  background?: ImageData | null;
  environment?: RadianceMap | null;
  environmentPending?: boolean;
}

const intersectors = new WeakMap<CadModel, Intersect>();
function part(scene: AppearanceScene): { center: Vec3; radius: number; intersect: Intersect } {
  const { cad, settings } = scene;
  if (cad && settings.shape === 'cad') {
    let intersect = intersectors.get(cad);
    if (!intersect) { intersect = createCadIntersector(cad); intersectors.set(cad, intersect); }
    return { ...cadBoundsFrame(cad), intersect };
  }
  return { center: [0, 0, 0], radius: lensRadius(settings),
    intersect: settings.shape === 'cad' ? () => null : createLensIntersector(settings) };
}

function camera(center: Vec3, radius: number, settings: AppearanceSettings, width: number, height: number) {
  const basis = directionFrame(settings.yawDeg, settings.pitchDeg, settings.sampleTiltDeg, settings.rollDeg);
  const { distance, pixelMm, panMm } = appearanceProjection(settings, radius, { width, height });
  const pivot = settings.shape === 'cad' && settings.cadPivotMm ? at(center, settings.cadPivotMm, 1) : center;
  const origin = at(pivot, basis.forward, distance);
  const axis = scale(basis.forward, -distance);
  function ray(x: number, y: number) {
    const rightMm = (x - width / 2) * pixelMm - panMm[0];
    const upMm = (height / 2 - y) * pixelMm - panMm[1];
    return unit(at(at(axis, basis.right, rightMm), basis.up, upMm));
  }
  return { origin, ray };
}

export interface AppearanceProbe {
  faceId: string;
  angleDeg: number;
  point: Vec3;
  normal: Vec3;
}

export function createAppearancePicker(scene: AppearanceScene, width: number, height: number) {
  const { center, radius, intersect } = part(scene);
  const { origin, ray } = camera(center, radius, scene.settings, width, height);
  const epsilon = radius * 1e-8;
  return (x: number, y: number): AppearanceProbe | null => {
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    const direction = ray(x, y);
    const hit = intersect(origin, direction, epsilon);
    return hit ? { faceId: hit.faceId, point: hit.point, normal: hit.normal, angleDeg: angleDegrees(direction, hit.normal) } : null;
  };
}

export function pickAppearanceFace(scene: AppearanceScene, width: number, height: number, x: number, y: number): string | null {
  return createAppearancePicker(scene, width, height)(x, y)?.faceId ?? null;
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
  const groundFaces = scene.groundFaces?.size ? scene.groundFaces : undefined;
  const ctx: TraceContext = { intersect, epsilon, radiance, coating: id => faceCoating(scene, id),
    bulkTransmission: scene.optics.bulkTransmission, reflectionOnly: scene.settings.reflectionOnly,
    groundFaces, blackenedFaces: scene.blackenedFaces?.size ? scene.blackenedFaces : undefined, partCenter: center,
    plate: scene.settings.shape === 'flat' && !hasGroundPlateFace(groundFaces) ? scene.optics.plate : undefined };
  return (x: number, y: number): Vec3 => {
    const direction = ray(x, y);
    const hit = intersect(origin, direction, epsilon);
    return hit ? traceSurface(ctx, direction, hit) : radiance(origin, direction);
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

function renderRows(ctx: CanvasRenderingContext2D | null, image: ImageData,
  draw: (row: number, start: number, end: number) => void, done: () => void, columnsPerBatch = image.width) {
  let row = 0, column = 0;
  function refine() {
    const deadline = performance.now() + 8;
    const first = row;
    do {
      const end = Math.min(image.width, column + columnsPerBatch);
      draw(row, column, end);
      column = end;
      if (column === image.width) { row++; column = 0; }
    } while (row < image.height && performance.now() < deadline);
    // The subpixel pass draws in small batches and publishes the whole image in done().
    if (row > first) ctx?.putImageData(image, 0, 0, 0, first, image.width, row - first);
    if (row < image.height) handle = requestAnimationFrame(refine);
    else done();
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
    if (scene.environmentPending) return;
    const frame = ctx.createImageData(width, height);
    const mask = quality === 'balanced' ? new Uint8Array(width * height) : undefined;
    const complete = () => { canvas.dataset.renderedQuality = quality; };
    stop = renderRows(ctx, frame, row => {
      sampleRow(frame, row, [1, 1], sample, exposure);
      if (mask) markRowEdges(frame, mask, row);
    }, () => {
      if (mask) stop = renderRows(ctx, frame, row => smoothRowEdges(frame, mask, row, sample, exposure), complete);
      else if (quality === 'high') {
        // Yield inside long rows when ray tracing at full resolution.
        stop = renderRows(null, frame, (row, start, end) => sampleHighRow(frame, row, [start, end], sample, exposure), () => {
          ctx.putImageData(frame, 0, 0);
          complete();
        }, 64);
      } else complete();
    });
  });
  let stop = () => cancelAnimationFrame(handle);
  return () => stop();
}

export function renderAppearance(canvas: HTMLCanvasElement, scene: AppearanceScene,
  onBackend?: (backend: AppearanceBackend) => void): () => void {
  return presentScene(canvas, scene, () => renderCpuAppearance(canvas, scene), onBackend);
}
