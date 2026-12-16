import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WindowVisibilityProvider } from '../../components/windows/windowVisibility.js';
import en from '../../constants/locales/en.js';
import { AppearanceViewport } from './appearanceViewport.js';
import { appearanceZoomLimits, panAppearanceView, zoomAppearanceAt, type AppearanceView } from './camera.js';
import { packCadModel } from './cadModel.js';
import { normalToFace, selectedFaceTarget } from './cadFaceView.js';
import type { FacePick } from './cadFaceSelection.js';
import { directionFrame } from './orbit.js';
import { createAppearancePicker, createAppearanceSampler, defaultAppearanceSettings, pickAppearanceFace, type AppearanceScene } from './renderer.js';

vi.mock('./renderer.js', async original => ({
    ...await original<typeof import('./renderer.js')>(), renderAppearance: vi.fn(),
}));
vi.mock('./cadSelectionOverlay.js', () => ({ CadSelectionOverlay: () => null }));

const width = 480, height = 360;
const size = { width, height };
const scene: AppearanceScene = {
    settings: { ...defaultAppearanceSettings, shape: 'cad', yawDeg: 0, pitchDeg: 0, rollDeg: 0, sampleTiltDeg: 0, zoom: 1,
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
        return { front: face, back: face, bare: face, extra: [] };
    })(),
};
const flat: AppearanceScene = { ...scene, cad: null, settings: { ...scene.settings, shape: 'flat' } };

it.each([
    [0, 0, 0, 'front', 0],
    [0, 40, 60, 'front', 20],
    [180, 0, 0, 'back', 0],
    [90, 0, 0, 'rim', 0],
] as const)('measures at the center for camera azimuth %d, elevation %d and sample tilt %d', (yawDeg, pitchDeg, sampleTiltDeg, faceId, angle) => {
    const pick = createAppearancePicker({ ...flat, settings: { ...flat.settings, yawDeg, pitchDeg, sampleTiltDeg } }, width, height);
    const hit = pick(width / 2, height / 2);
    expect(hit?.faceId).toBe(faceId);
    expect(hit?.angleDeg).toBeCloseTo(angle, 9);
});

it('uses the perspective ray and the local normal on a curved face', () => {
    const flatPick = createAppearancePicker(flat, width, height);
    const settings = { ...flat.settings, shape: 'custom' as const, thicknessMm: 8, frontRadiusMm: 90, backRadiusMm: 0 };
    const curvedPick = createAppearancePicker({ ...flat, settings }, width, height);
    const x = width / 2 + 60, y = height / 2;
    const rayAngle = Math.atan((60 / height) * (2.7 / 3.6));
    const sphereCenterDistance = 3.6 * (settings.diameterMm / 2) + settings.frontRadiusMm - settings.thicknessMm / 2;
    const normalAngle = Math.asin(sphereCenterDistance * Math.sin(rayAngle) / settings.frontRadiusMm);
    expect(flatPick(x, y)?.angleDeg).toBeCloseTo(rayAngle * 180 / Math.PI, 9);
    expect(curvedPick(x, y)?.faceId).toBe('front');
    expect(curvedPick(x, y)?.angleDeg).toBeCloseTo(normalAngle * 180 / Math.PI, 9);
    expect(curvedPick(0, 0)).toBeNull();
});

function movedScene(view: Partial<AppearanceView>): AppearanceScene {
    return { ...scene, settings: { ...scene.settings, ...view } };
}

it.each([['0:0', 166], ['0:1', 308]])('keeps CAD face %s under its cursor after panning and zooming', (id, x) => {
    const y = 180, dx = 27, dy = -35;
    const pick = (s: AppearanceScene, offsetX: number, offsetY: number) =>
        pickAppearanceFace(s, width, height, x + offsetX, y + offsetY);

    expect(pick(scene, 0, 0)).toBe(id);
    const offAxisAngle = Math.atan(Math.abs(x - width / 2) * 2.7 / (height * 3.6)) * 180 / Math.PI;
    expect(createAppearancePicker(scene, width, height)(x, y)?.angleDeg).toBeCloseTo(offAxisAngle, 9);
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

function mountViewport(fixture = scene) {
    const setView = vi.fn<(change: Partial<AppearanceView>) => void>();
    const onFace = vi.fn();
    function Viewport({ visible = true, valid = true }) {
        const [view, update] = useState<AppearanceView>(fixture.settings);
        const shown = valid ? { ...fixture, settings: { ...fixture.settings, ...view } } : null;
        return <WindowVisibilityProvider visible={visible}>
            <AppearanceViewport scene={shown} view={view} axis="free"
                setView={change => { setView(change); update(previous => ({ ...previous, ...change })); }}
                onFace={onFace} highlights={new Set()} onBackend={() => {}} label="Preview" help={en.coatingAppearance.orbitHelp} message={null} error={!valid}
                words={en.coatingAppearance}/>
        </WindowVisibilityProvider>;
    }
    const { rerender } = render(<Viewport/>);
    const canvas = screen.getByLabelText<HTMLCanvasElement>('Preview');
    canvas.setPointerCapture = vi.fn();
    return { canvas, setView, onFace, show: (visible: boolean, valid = true) => rerender(<Viewport visible={visible} valid={valid}/>) };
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
    expect(onFace).toHaveBeenCalledWith('0:0', 'pick', expect.objectContaining({ normal: [0, 0, 1] }));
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
    expect(onFace).toHaveBeenCalledWith('0:0', 'pick', expect.objectContaining({ faceId: '0:0' }));
});

it('distinguishes modified clicks, empty space and Escape from pan gestures', () => {
    const { canvas, onFace, setView } = mountViewport();
    const point = { pointerId: 1, button: 0, isPrimary: true, clientX: 177, clientY: 203 };
    const click = (change: Partial<typeof point> & { ctrlKey?: boolean; shiftKey?: boolean; metaKey?: boolean }) => {
        fireEvent.pointerDown(canvas, { ...point, ...change });
        fireEvent.pointerUp(canvas, { ...point, ...change });
    };
    click({ shiftKey: true });
    click({ metaKey: true });
    click({ shiftKey: true, ctrlKey: true });
    click({ clientX: 12, clientY: 24, ctrlKey: true });
    click({ clientX: 12, clientY: 24 });
    click({ button: 1 });
    fireEvent.keyDown(canvas, { key: 'Escape' });
    expect(onFace.mock.calls.map(args => args.slice(0, 2))).toEqual([
        ['0:0', 'range'], ['0:0', 'toggle'], ['0:0', 'addRange'], [null, 'clear'], [null, 'clear'],
    ]);
    expect(setView).not.toHaveBeenCalled();
});

it('moves the part along a diagonal drag without selecting a STEP face', () => {
    const { canvas, setView, onFace } = mountViewport();
    const start = { button: 0, pointerId: 1, isPrimary: true, clientX: 177, clientY: 203 };
    const end = { ...start, clientX: 197, clientY: 183 };
    fireEvent.pointerDown(canvas, start);
    fireEvent.pointerMove(canvas, end);
    fireEvent.pointerUp(canvas, end);
    const { yawDeg, pitchDeg, rollDeg } = { ...scene.settings, ...setView.mock.lastCall?.[0] };
    const { right, up } = directionFrame(yawDeg, pitchDeg, 0, rollDeg);
    const offset = Math.sin(Math.hypot(9, 9) * Math.PI / 180) / Math.SQRT2;
    expect(right[2]).toBeCloseTo(offset, 12);
    expect(up[2]).toBeCloseTo(offset, 12);
    expect(onFace).not.toHaveBeenCalled();
});

it('picks the same STEP face on the opposite side of the screen after a half turn', () => {
    const { canvas, setView, onFace } = mountViewport();
    const point = { button: 0, pointerId: 1, isPrimary: true, clientX: 177, clientY: 203 };
    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerUp(canvas, point);
    expect(onFace).toHaveBeenLastCalledWith('0:0', 'pick', expect.anything());

    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerMove(canvas, { ...point, clientX: 260, clientY: 160 });
    const end = { ...point, clientX: point.clientX + 400 };
    fireEvent.pointerMove(canvas, end);
    fireEvent.pointerUp(canvas, end);
    const target = { ...point, clientX: 319 };
    fireEvent.pointerMove(canvas, target);
    expect(setView).toHaveBeenCalledTimes(2);
    expect(onFace).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(canvas, target);
    fireEvent.pointerUp(canvas, target);
    expect(onFace).toHaveBeenCalledTimes(2);
    expect(onFace).toHaveBeenLastCalledWith('0:0', 'pick', expect.anything());
});

it('centers a picked point on an offset face at normal incidence with the sample tilted', () => {
    const pick: FacePick = { point: [-4, 0, 3], normal: [0, 0, 1] };
    const target = selectedFaceTarget(scene.cad!, { ids: new Set(['0:0']), active: 0, anchor: 0, pick })!;
    const settings = { ...scene.settings, sampleTiltDeg: 47, zoom: 4, ...normalToFace(target, 47) };
    const hit = createAppearancePicker({ ...scene, settings }, width, height)(width / 2, height / 2)!;
    expect(hit.faceId).toBe('0:0');
    expect(hit.angleDeg).toBeCloseTo(0, 5);
    hit.point.forEach((value, i) => expect(value).toBeCloseTo(pick.point[i]!, 10));
});

it('probes the CAD face on hover and clears on a miss, leave, drag or camera change', () => {
    const { canvas, onFace } = mountViewport();
    expect(canvas.hasAttribute('title')).toBe(false);
    expect(canvas.getAttribute('aria-description')).toBe(en.coatingAppearance.orbitHelp);
    const point = { pointerId: 1, isPrimary: true, clientX: 177, clientY: 203 };
    const readout = 'Face 1 · Viewing angle 8.8°';
    fireEvent.pointerMove(canvas, point);
    expect(screen.getByText(readout)).toBeTruthy();
    expect(onFace).not.toHaveBeenCalled();
    fireEvent.pointerMove(canvas, { ...point, clientX: 251 });
    expect(screen.queryByText(readout)).toBeNull();
    fireEvent.pointerMove(canvas, point);
    fireEvent.pointerLeave(canvas, point);
    expect(screen.queryByText(readout)).toBeNull();
    fireEvent.pointerMove(canvas, point);
    fireEvent.pointerDown(canvas, { ...point, button: 0 });
    fireEvent.pointerMove(canvas, { ...point, clientX: 178 });
    expect(screen.queryByText(readout)).toBeNull();
    fireEvent.pointerCancel(canvas, point);
    fireEvent.pointerMove(canvas, point);
    expect(screen.getByText(readout)).toBeTruthy();
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    expect(screen.queryByText(readout)).toBeNull();
});

it('announces the center reading on Enter and clears it when the viewport is hidden or invalid', () => {
    const { canvas, onFace, setView, show } = mountViewport(flat);
    const enter = () => fireEvent.keyDown(canvas, { key: 'Enter' });
    const readout = 'Front face · Viewing angle 0°';
    enter();
    expect(screen.getByText(readout, { selector: '[aria-live="polite"]' })).toBeTruthy();
    expect(onFace).not.toHaveBeenCalled();
    expect(setView).not.toHaveBeenCalled();
    show(false);
    enter();
    expect(screen.queryByText(readout)).toBeNull();
    show(true);
    expect(screen.queryByText(readout)).toBeNull();
    enter();
    expect(screen.getByText(readout, { selector: '[aria-live="polite"]' })).toBeTruthy();
    show(true, false);
    enter();
    expect(screen.queryByText(readout)).toBeNull();
});
