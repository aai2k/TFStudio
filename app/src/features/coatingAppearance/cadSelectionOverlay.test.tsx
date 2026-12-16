import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { packCadModel } from './cadModel.js';
import { normalToFace, selectedFaceTarget } from './cadFaceView.js';
import { buildCadSelectionMask, paintCadSelection } from './cadSelectionMask.js';
import { CadSelectionOverlay } from './cadSelectionOverlay.js';
import { createAppearancePicker, defaultAppearanceSettings, type AppearanceScene } from './renderer.js';

const width = 160, height = 120;
const size = { width, height };
const settings = { ...defaultAppearanceSettings, shape: 'cad', yawDeg: 0, pitchDeg: 0, rollDeg: 0, sampleTiltDeg: 0, zoom: 1 } as const;

function rectangle(left: number, right: number, z: number) {
    return {
        name: 'face',
        attributes: { position: { array: [left, -2, z, right, -2, z, right, 2, z, left, 2, z] } },
        index: { array: [0, 1, 2, 0, 2, 3] },
        brep_faces: [{ first: 0, last: 1 }],
    };
}

const model = packCadModel('faces.step', { success: true, meshes: [
    rectangle(-3, -1, 0), rectangle(-1, 1, 0), rectangle(1, 3, 0), rectangle(-3, 3, -1),
] });

function imageData(w: number, h: number): ImageData {
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4), colorSpace: 'srgb' };
}

function opacity(image: ImageData, x: number, y = 60) {
    return image.data[(y * image.width + x) * 4 + 3];
}

function finishMask(work: ReturnType<typeof buildCadSelectionMask>) {
    let result = work.next();
    while (!result.done) result = work.next();
    return result.value;
}

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('tints visible selected faces and draws both sides of their shared border', () => {
    const mask = finishMask(buildCadSelectionMask(model, settings, size));
    const image = imageData(width, height);
    paintCadSelection(image, mask, model, new Set(['0:0', '1:0', '3:0']));

    expect([53, 66, 67, 79, 106, 0].map(x => opacity(image, x))).toEqual([71, 255, 255, 71, 0, 0]);

    const rearOnly = imageData(width, height);
    paintCadSelection(rearOnly, mask, model, new Set(['3:0']));
    expect(rearOnly.data.some(value => value !== 0)).toBe(false);
});

function picker(view: AppearanceScene['settings']) {
    const table = { reflection: new Float32Array(273), transmission: new Float32Array(273) };
    const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
    const optics: AppearanceScene['optics'] = { front: face, back: face, bare: face, extra: [] };
    return createAppearancePicker({ settings: view, cad: model, optics }, width, height);
}

it('centers both the picker and the selected face mask on an off-center STEP face', () => {
    const target = selectedFaceTarget(model, { ids: new Set(['2:0']), active: 2, anchor: 2 })!;
    expect(target.cadPivotMm).toEqual([expect.closeTo(2, 12), 0, .5]);
    const view = { ...settings, sampleTiltDeg: 37, zoom: 3, ...normalToFace(target, 37) };
    const hit = picker(view)(width / 2, height / 2)!;
    expect(hit.faceId).toBe('2:0');
    expect(hit.angleDeg).toBeCloseTo(0, 5);
    const mask = finishMask(buildCadSelectionMask(model, view, size));
    const image = imageData(width, height);
    paintCadSelection(image, mask, model, new Set(['2:0']));
    expect(opacity(image, width / 2)).toBe(71);
});

it('uses the same visible faces as the optical picker under perspective, roll and pan', () => {
    const view = { ...settings, yawDeg: 32, pitchDeg: 17, rollDeg: -28, sampleTiltDeg: 13, zoom: 1.7, panX: -.08, panY: .06 };
    const pick = picker(view);
    const mask = finishMask(buildCadSelectionMask(model, view, size));

    for (const { id } of model.faces) {
        const image = imageData(width, height);
        paintCadSelection(image, mask, model, new Set([id]));
        for (let y = 0; y < height; y += 7) {
            for (let x = 0; x < width; x += 7) {
                expect(opacity(image, x, y)! > 0).toBe(pick(x + .5, y + .5)?.faceId === id);
            }
        }
    }
});

it('keeps highlighting across viewport crops and supports any face index', () => {
    const meshes = Array.from({ length: 130 }, (_, i) => rectangle(-3, 3, -129 + i));
    const tallModel = packCadModel('stack.step', { success: true, meshes });
    const view = { ...settings, zoom: 50 };
    const mask = finishMask(buildCadSelectionMask(tallModel, view, size));
    const image = imageData(width, height);
    paintCadSelection(image, mask, tallModel, new Set(meshes.map((_, i) => `${i}:0`)));
    expect(opacity(image, width / 2, 0)).toBe(71);
    expect(opacity(image, width / 2, height - 1)).toBe(71);
    const front = imageData(width, height);
    paintCadSelection(front, mask, tallModel, new Set(['129:0']));
    expect(opacity(front, width / 2)).toBe(71);
});

it('repaints a cached view on selection changes, hides stale masks and cancels superseded views', () => {
    vi.useFakeTimers();
    const requestFrame = vi.fn((callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 1));
    const cancelFrame = vi.fn((handle: number) => window.clearTimeout(handle));
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal('cancelAnimationFrame', cancelFrame);
    const putImageData = vi.fn<(image: ImageData, x: number, y: number) => void>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        { createImageData: imageData, putImageData } as unknown as CanvasRenderingContext2D,
    );
    const props = { model, settings, width, height, selected: new Set<string>() };
    const { container, rerender } = render(<CadSelectionOverlay {...props}/>);
    const overlay = container.querySelector('canvas')!;
    expect(overlay.style.pointerEvents).toBe('none');
    act(() => vi.runAllTimers());
    expect(putImageData).not.toHaveBeenCalled();

    requestFrame.mockClear();
    rerender(<CadSelectionOverlay {...props} settings={{ ...settings, lampIntensity: 1 }} selected={new Set(['0:0'])}/>);
    expect(opacity(putImageData.mock.lastCall![0], 53)).toBe(71);
    rerender(<CadSelectionOverlay {...props} selected={new Set(['2:0'])}/>);
    expect(opacity(putImageData.mock.lastCall![0], 53)).toBe(0);
    expect(opacity(putImageData.mock.lastCall![0], 106)).toBe(71);
    rerender(<CadSelectionOverlay {...props}/>);
    expect(overlay.style.visibility).toBe('hidden');
    expect(requestFrame).not.toHaveBeenCalled();

    rerender(<CadSelectionOverlay {...props} settings={{ ...settings, yawDeg: 90 }} selected={new Set(['3:0'])}/>);
    expect(overlay.style.visibility).toBe('hidden');
    const superseded = requestFrame.mock.lastCall!;
    const handle = requestFrame.mock.results.at(-1)!.value;
    rerender(<CadSelectionOverlay {...props} settings={{ ...settings, yawDeg: 180 }} selected={new Set(['3:0'])}/>);
    expect(requestFrame.mock.lastCall).not.toBe(superseded);
    expect(cancelFrame).toHaveBeenLastCalledWith(handle);
    act(() => vi.runAllTimers());
    expect(overlay.style.visibility).toBe('visible');
    expect(opacity(putImageData.mock.lastCall![0], width / 2)).toBe(71);
    expect(putImageData).toHaveBeenCalledTimes(3);
});
