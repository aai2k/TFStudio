import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppearanceScene } from './renderer.js';
import { appearanceResolution, presentScene, releaseAppearanceRenderer } from './presentation.js';

const gpu = vi.hoisted(() => ({ prepareGpuAppearance: vi.fn(), renderGpuAppearance: vi.fn(), disposeGpuAppearance: vi.fn() }));
vi.mock('./gpu.js', () => gpu);

const scene = { settings: { engine: 'auto', quality: 'high' } } as AppearanceScene;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => window.setTimeout(() => fn(performance.now()), 1));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  gpu.renderGpuAppearance.mockReset().mockReturnValue(true);
  gpu.prepareGpuAppearance.mockReset().mockResolvedValue(true);
  gpu.disposeGpuAppearance.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function nextFrame() {
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(2);
}

it('sets distinct pixel budgets for draft, balanced and high on high-DPI screens', () => {
  expect(appearanceResolution(1000, 800, 2, 'draft')).toEqual({ width: 800, height: 640 });
  expect(appearanceResolution(1000, 800, 2, 'balanced')).toEqual({ width: 1250, height: 1000 });
  expect(appearanceResolution(1000, 800, 2, 'high')).toEqual({ width: 2000, height: 1600 });
  expect(appearanceResolution(3000, 1500, 2, 'high')).toEqual({ width: 2200, height: 1100 });
});

it('cancels the expensive settled draw while moving and reuses the GPU context', async () => {
  const screen = document.createElement('canvas');
  const cpu = vi.fn(() => vi.fn()), status = vi.fn();
  const cancel = presentScene(screen, scene, cpu, status);
  await nextFrame();
  const surface = gpu.renderGpuAppearance.mock.calls[0]![0];
  expect(surface).not.toBe(screen);
  expect(status).toHaveBeenLastCalledWith('webgl2');
  cancel();
  presentScene(screen, scene, cpu, status);
  await nextFrame();
  await vi.advanceTimersByTimeAsync(80);
  expect(gpu.renderGpuAppearance.mock.calls.map(args => args[2])).toEqual(['draft', 'draft', 'balanced', 'high']);
  expect(gpu.renderGpuAppearance.mock.calls.every(args => args[0] === surface)).toBe(true);
  expect(cpu).not.toHaveBeenCalled();
  releaseAppearanceRenderer(screen);
  expect(gpu.disposeGpuAppearance).toHaveBeenCalledWith(surface);
});

it('fills the final image in bounded bands and cancels pending rows on a view change', async () => {
  const screen = document.createElement('canvas');
  screen.width = 1000;
  screen.height = 200;
  const draws = vi.fn();
  Object.defineProperty(screen, 'getContext', { value: () => ({ drawImage: draws }) });
  const bands: { top: number; height: number }[] = [];
  gpu.renderGpuAppearance.mockImplementation((canvas: HTMLCanvasElement, _scene, quality, rows) => {
    if (quality === 'high') {
      expect(canvas.width).toBe(screen.width);
      expect(rows.imageHeight).toBe(screen.height);
      bands.push({ top: rows.top, height: canvas.height });
    }
    return true;
  });
  const cpu = vi.fn(() => vi.fn());
  presentScene(screen, scene, cpu);
  await nextFrame();
  await vi.advanceTimersByTimeAsync(76);
  expect(bands).toEqual([{ top: 0, height: 65 }]);
  expect(screen.dataset.renderedQuality).toBeUndefined();
  expect(draws).toHaveBeenCalledTimes(2); // Draft and balanced only.
  presentScene(screen, scene, cpu);
  await nextFrame();
  await vi.advanceTimersByTimeAsync(85);
  expect(bands).toEqual([
    { top: 0, height: 65 }, { top: 0, height: 65 }, { top: 65, height: 65 },
    { top: 130, height: 65 }, { top: 195, height: 5 },
  ]);
  expect(screen.dataset.renderedQuality).toBe('high');
  expect(draws).toHaveBeenCalledTimes(5);
  expect(cpu).not.toHaveBeenCalled();
  releaseAppearanceRenderer(screen);
  expect(screen.dataset.renderedQuality).toBeUndefined();
});

it('does not spend a High pass or signal completion while the environment is loading', async () => {
  const screen = document.createElement('canvas');
  presentScene(screen, { ...scene, environmentPending: true }, vi.fn(() => vi.fn()));
  await nextFrame();
  await vi.advanceTimersByTimeAsync(110);
  expect(gpu.renderGpuAppearance.mock.calls.map(args => args[2])).toEqual(['draft']);
  expect(screen.dataset.renderedQuality).toBeUndefined();
  releaseAppearanceRenderer(screen);
});

it('falls back on context loss, restores GPU drawing and releases the active CPU job', async () => {
  const screen = document.createElement('canvas');
  const stop = vi.fn(), cpu = vi.fn(() => stop), status = vi.fn();
  presentScene(screen, scene, cpu, status);
  await nextFrame();
  const surface: HTMLCanvasElement = gpu.renderGpuAppearance.mock.calls[0]![0];
  const loss = new Event('webglcontextlost', { cancelable: true });
  surface.dispatchEvent(loss);
  await nextFrame();
  expect(loss.defaultPrevented).toBe(true);
  expect(status).toHaveBeenLastCalledWith('cpu');
  expect(cpu).toHaveBeenCalledTimes(1);
  surface.dispatchEvent(new Event('webglcontextrestored'));
  await nextFrame();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(gpu.prepareGpuAppearance).toHaveBeenCalledTimes(2);
  expect(status).toHaveBeenLastCalledWith('webgl2');
  releaseAppearanceRenderer(screen);
});

it('keeps one CPU preview while CAD compiles, then presents the prepared program', async () => {
  const screen = document.createElement('canvas');
  const cad: AppearanceScene = { ...scene, settings: { ...scene.settings, shape: 'cad' } };
  let finish!: (ready: boolean) => void;
  gpu.prepareGpuAppearance.mockReturnValueOnce(new Promise<boolean>(resolve => { finish = resolve; }));
  const stop = vi.fn(), cpu = vi.fn(() => stop), status = vi.fn();
  presentScene(screen, cad, cpu, status);
  await nextFrame();
  expect(gpu.prepareGpuAppearance.mock.calls[0]![1]).toBe(cad);
  expect(gpu.renderGpuAppearance).not.toHaveBeenCalled();
  expect(cpu).toHaveBeenCalledTimes(1);
  expect(status).toHaveBeenLastCalledWith('cpu');
  finish(true);
  await nextFrame();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(status).toHaveBeenLastCalledWith('webgl2');
  expect(cpu).toHaveBeenCalledTimes(1);
  releaseAppearanceRenderer(screen);
});

it('ignores a stale preparation completed after an engine or scene change', async () => {
  const screen = document.createElement('canvas');
  let finish!: (ready: boolean) => void;
  gpu.prepareGpuAppearance.mockReturnValueOnce(new Promise<boolean>(resolve => { finish = resolve; }));
  const stop = vi.fn(), cpu = vi.fn(() => stop), status = vi.fn();
  presentScene(screen, scene, cpu, status);
  await nextFrame();
  presentScene(screen, { ...scene, settings: { ...scene.settings, engine: 'cpu' } }, cpu, status);
  await nextFrame();
  finish(true);
  await nextFrame();
  expect(gpu.renderGpuAppearance).not.toHaveBeenCalled();
  expect(status).toHaveBeenLastCalledWith('cpu');
  expect(stop).toHaveBeenCalledTimes(1);
  releaseAppearanceRenderer(screen);
});

it('uses the CPU when a scene exceeds GPU capabilities and respects explicit CPU choice', async () => {
  const screen = document.createElement('canvas');
  gpu.renderGpuAppearance.mockReturnValue(false);
  const cpu = vi.fn(() => vi.fn()), status = vi.fn();
  presentScene(screen, scene, cpu, status);
  await nextFrame();
  expect(status).toHaveBeenLastCalledWith('cpu');
  presentScene(screen, { ...scene, settings: { ...scene.settings, engine: 'cpu' } }, cpu, status);
  await nextFrame();
  expect(gpu.renderGpuAppearance).toHaveBeenCalledTimes(1);
  expect(cpu).toHaveBeenCalledTimes(2);
  releaseAppearanceRenderer(screen);
});
