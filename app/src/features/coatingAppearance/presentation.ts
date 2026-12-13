import type { AppearanceScene } from './renderer.js';

export type AppearanceQuality = 'draft' | 'balanced' | 'high';
export type AppearanceBackend = 'webgl2' | 'cpu';

const resolution = {
  draft: { maxDpr: .8, longSide: 800 },
  balanced: { maxDpr: 1.25, longSide: 1400 },
  high: { maxDpr: 2, longSide: 2200 },
};

export function appearanceResolution(width: number, height: number, dpr: number, quality: AppearanceQuality) {
  if (!(width > 0 && height > 0)) return { width: 0, height: 0 };
  const limits = resolution[quality];
  const scale = Math.min(dpr || 1, limits.maxDpr, limits.longSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

type GpuModule = typeof import('./gpu.js');
interface GpuTarget {
  canvas: HTMLCanvasElement;
  api?: GpuModule;
  lost: boolean;
  refresh?: () => void;
  cancel?: () => void;
  dispose: () => void;
}

const targets = new WeakMap<HTMLCanvasElement, GpuTarget>();
function gpuTarget(canvas: HTMLCanvasElement) {
  const cached = targets.get(canvas);
  if (cached) return cached;
  const offscreen = document.createElement('canvas');
  function lost(event: Event) {
    event.preventDefault();
    target.lost = true;
    target.refresh?.();
  }
  function restored() {
    target.lost = false;
    target.refresh?.();
  }
  const target: GpuTarget = { canvas: offscreen, lost: false, dispose() {
    target.cancel?.();
    offscreen.removeEventListener('webglcontextlost', lost);
    offscreen.removeEventListener('webglcontextrestored', restored);
    target.api?.disposeGpuAppearance(offscreen);
  } };
  offscreen.addEventListener('webglcontextlost', lost);
  offscreen.addEventListener('webglcontextrestored', restored);
  targets.set(canvas, target);
  return target;
}

export function releaseAppearanceRenderer(canvas: HTMLCanvasElement) {
  targets.get(canvas)?.dispose();
  targets.delete(canvas);
}

function gpuFrame(target: GpuTarget, screen: HTMLCanvasElement, scene: AppearanceScene, quality: AppearanceQuality,
  { scale = 1, rows }: { scale?: number; rows?: { top: number; height: number } }) {
  const width = Math.max(1, Math.round(screen.width * scale));
  const height = rows?.height ?? Math.max(1, Math.round(screen.height * scale));
  if (target.canvas.width !== width) target.canvas.width = width;
  if (target.canvas.height !== height) target.canvas.height = height;
  const context = screen.getContext('2d', { alpha: false });
  if (!context || target.lost || !target.api) return false;
  try {
    if (!target.api.renderGpuAppearance(target.canvas, scene, quality, rows && { top: rows.top, imageHeight: screen.height })) return false;
    if (rows) context.drawImage(target.canvas, 0, rows.top);
    else context.drawImage(target.canvas, 0, 0, screen.width, screen.height);
    return true;
  } catch {
    // GPU memory pressure or a reset during upload can invalidate this draw.
    return false;
  }
}

function previewFrame(target: GpuTarget, canvas: HTMLCanvasElement, scene: AppearanceScene) {
  if (target.lost || scene.settings.engine === 'cpu' || !target.api) return false;
  const coarse = Math.min(1, 420 / Math.max(canvas.width, canvas.height));
  return gpuFrame(target, canvas, scene, 'draft', { scale: scene.settings.quality === 'draft' ? 1 : coarse });
}

function settledGpuFrame(target: GpuTarget, canvas: HTMLCanvasElement, scene: AppearanceScene,
  requestFrame: (draw: () => void) => void, fallback: () => void) {
  const high = scene.settings.quality === 'high';
  const { width, height } = canvas;
  const scale = high ? Math.min(1, resolution.balanced.longSide / Math.max(width, height)) : 1;
  if (!gpuFrame(target, canvas, scene, 'balanced', { scale })) { fallback(); return; }
  if (!high) { canvas.dataset.renderedQuality = 'balanced'; return; }
  // Keep the entire balanced frame on screen until every high-quality row
  // belongs to this view. A cancelled job never shows a half-refined image.
  const staging = document.createElement('canvas');
  staging.width = width;
  staging.height = height;
  // CAD rays can cross many triangles. Limit both the rays and the temporary
  // drawing buffer per frame so a new view can replace this job quickly.
  const pixels = scene.settings.shape === 'cad' ? 16_384 : 65_536;
  const count = Math.max(1, Math.floor(pixels / width));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) { fallback(); return; }
  let top = 0;
  function refine() {
    if (canvas.width !== width || canvas.height !== height) return;
    const rowCount = Math.min(count, height - top);
    if (!gpuFrame(target, staging, scene, 'high', { rows: { top, height: rowCount } })) { fallback(); return; }
    top += rowCount;
    if (top < height) requestFrame(refine);
    else {
      context!.drawImage(staging, 0, 0);
      canvas.dataset.renderedQuality = 'high';
    }
  }
  requestFrame(refine);
}

async function prepareBackend(target: GpuTarget, scene: AppearanceScene, current: () => boolean) {
  if (scene.settings.engine !== 'auto' || target.lost) return false;
  try {
    const api = target.api ?? await import('./gpu.js');
    if (!current()) return false;
    target.api = api;
    return await api.prepareGpuAppearance(target.canvas, scene);
  } catch {
    return false;
  }
}

export function presentScene(canvas: HTMLCanvasElement, scene: AppearanceScene, cpu: () => () => void,
  onBackend?: (backend: AppearanceBackend) => void): () => void {
  const target = gpuTarget(canvas);
  target.cancel?.();
  let generation = 0;
  let frame = 0, idle = 0;
  let stopCpu: (() => void) | undefined;
  function cancelFrames() {
    cancelAnimationFrame(frame);
    window.clearTimeout(idle);
  }
  function fallback() {
    if (stopCpu) return;
    onBackend?.('cpu');
    stopCpu = cpu();
  }
  function requestFrame(draw: () => void) {
    frame = requestAnimationFrame(draw);
  }
  function render() {
    if (!previewFrame(target, canvas, scene)) { fallback(); return; }
    stopCpu?.();
    stopCpu = undefined;
    onBackend?.('webgl2');
    if (scene.settings.quality === 'draft' && !scene.environmentPending) canvas.dataset.renderedQuality = 'draft';
    else if (!scene.environmentPending) {
      // Dragging replaces this job before the expensive full-resolution draw.
      idle = window.setTimeout(() => {
        requestFrame(() => settledGpuFrame(target, canvas, scene, requestFrame, fallback));
      }, 75);
    }
  }
  function prepare() {
    delete canvas.dataset.renderedQuality;
    const revision = ++generation;
    const current = () => revision === generation;
    cancelFrames();
    // Warm programs resolve before the next frame. A driver still compiling
    // a program leaves the progressive CPU image active until it can draw.
    frame = requestAnimationFrame(fallback);
    void prepareBackend(target, scene, current).then(ready => {
      if (!ready || !current()) return;
      cancelFrames();
      frame = requestAnimationFrame(render);
    });
  }
  function cancel() {
    if (target.cancel !== cancel) return;
    delete canvas.dataset.renderedQuality;
    generation++;
    cancelFrames();
    stopCpu?.();
    target.refresh = undefined;
    target.cancel = undefined;
  }
  target.cancel = cancel;
  target.refresh = prepare;
  prepare();
  return cancel;
}
