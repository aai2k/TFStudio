import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppearanceViewport } from './appearanceViewport.js';
import { appearanceZoomLimits, panAppearanceView, zoomAppearanceAt, type AppearanceView } from './camera.js';
import { packCadModel } from './cadModel.js';
import { createAppearanceSampler, defaultAppearanceSettings, pickAppearanceFace, type AppearanceScene } from './renderer.js';

vi.mock('./renderer.js', async original => ({
    ...await original<typeof import('./renderer.js')>(), renderAppearance: vi.fn(),
}));

const width = 480, height = 360;
const size = { width, height };
const scene: AppearanceScene = {
    settings: { ...defaultAppearanceSettings, shape: 'cad', yawDeg: 0, pitchDeg: 0, sampleTiltDeg: 0, zoom: 1,
        surround: 'dark', lampIntensity: 0 },
    cad: packCadModel('Two faces', {
        success: true, meshes: [{
            name: 'Faces at different distances',
            attributes: { position: { array: [-6, -3, 3, -2, -3, 3, -4, 3, 3, 2, -3, -3, 6, -3, -3, 4, 3, -3] } },
            index: { array: [0, 1, 2, 3, 4, 5] },
            brep_faces: [{ first: 0, last: 0 }, { first: 1, last: 1 }],
        }],
    }),
    optics: (() => {
        const table = { reflection: new Float32Array(273).fill(.5), transmission: new Float32Array(273) };
        const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
        return { front: face, back: face, bare: face, bulkTransmissionPerMm: [1, 1, 1], extra: [] };
    })(),
};

function movedScene(view: Partial<AppearanceView>): AppearanceScene {
    return { ...scene, settings: { ...scene.settings, ...view } };
}

it.each([['0:0', 166], ['0:1', 308]])('keeps CAD face %s under its cursor after panning and zooming', (id, x) => {
    const y = 180, dx = 27, dy = -35;
    const pick = (s: AppearanceScene, offsetX: number, offsetY: number) =>
        pickAppearanceFace(s, width, height, x + offsetX, y + offsetY);

    expect(pick(scene, 0, 0)).toBe(id);
    const panned = movedScene(panAppearanceView(scene.settings, dx, dy, size));
    expect(pick(panned, dx, dy)).toBe(id);
    const zoom = zoomAppearanceAt(panned.settings, 100, x + dx, y + dy, size);
    const zoomed = movedScene(zoom);
    expect(zoom.zoom).toBe(appearanceZoomLimits.max);
    expect(pick(zoomed, dx, dy)).toBe(id);
    expect(createAppearanceSampler(zoomed, width, height)(x + dx, y + dy)).toEqual([.006, .006, .006]);
    expect(pick(zoomed, 0, 0)).toBe(id);
});

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(11, 23, width, height));
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function mountViewport() {
    const setView = vi.fn<(change: Partial<AppearanceView>) => void>();
    const onFace = vi.fn();
    function Viewport() {
        const [view, update] = useState<AppearanceView>(scene.settings);
        return <AppearanceViewport scene={movedScene(view)} view={view} axis="free"
            setView={change => { setView(change); update(previous => ({ ...previous, ...change })); }}
            onFace={onFace} onBackend={() => {}} label="Preview" help="" message={null} error={false}/>;
    }
    render(<Viewport/>);
    const canvas = screen.getByLabelText<HTMLCanvasElement>('Preview');
    canvas.setPointerCapture = vi.fn();
    return { canvas, setView, onFace };
}

it.each([{ button: 1 }, { button: 0, shiftKey: true }])('pans by dragging without selecting a face (%j)', gesture => {
    const { canvas, setView, onFace } = mountViewport();
    const start = { ...gesture, pointerId: 1, isPrimary: true, clientX: 177, clientY: 203 };
    const end = { ...start, clientX: 207, clientY: 185 };
    fireEvent.pointerDown(canvas, start);
    fireEvent.pointerMove(canvas, end);
    fireEvent.pointerUp(canvas, end);
    expect(setView).toHaveBeenLastCalledWith({ panX: 30 / height, panY: 18 / height });
    expect(onFace).not.toHaveBeenCalled();
    fireEvent.pointerDown(canvas, { ...end, button: 0, shiftKey: false });
    fireEvent.pointerUp(canvas, { ...end, button: 0, shiftKey: false });
    expect(onFace).toHaveBeenCalledWith('0:0');
});

it('retains the picked face through a wheel event over a panned viewport', () => {
    const { canvas, setView, onFace } = mountViewport();
    fireEvent.keyDown(canvas, { key: 'ArrowRight', ctrlKey: true });
    const cursor = { clientX: 193, clientY: 203 };
    fireEvent.wheel(canvas, { ...cursor, deltaMode: WheelEvent.DOM_DELTA_LINE, deltaY: -10 });
    expect(setView.mock.lastCall?.[0].zoom).toBeGreaterThan(1);
    const click = { ...cursor, button: 0, pointerId: 1, isPrimary: true };
    fireEvent.pointerDown(canvas, click);
    fireEvent.pointerUp(canvas, click);
    expect(onFace).toHaveBeenCalledWith('0:0');
});

it('orbits with a plain left drag and keeps selection for clicks', () => {
    const { canvas, setView, onFace } = mountViewport();
    const start = { button: 0, pointerId: 1, isPrimary: true, clientX: 177, clientY: 203 };
    const end = { ...start, clientX: 197, clientY: 183 };
    fireEvent.pointerDown(canvas, start);
    fireEvent.pointerMove(canvas, end);
    fireEvent.pointerUp(canvas, end);
    expect(setView).toHaveBeenLastCalledWith({ yawDeg: 9, pitchDeg: -9 });
    expect(onFace).not.toHaveBeenCalled();
});
