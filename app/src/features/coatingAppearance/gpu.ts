import type { AppearanceScene } from './renderer.js';
import type { CadModel } from './cadModel.js';
import { createGpuCad, type GpuCad } from './gpuCad.js';
import { linkGpuProgram, validateProgram, type GpuProgram } from './gpuProgram.js';
import { GpuTextures } from './gpuTextures.js';
import { sag, surfaceRadii } from './geometry.js';
import { directionFrame, radians } from './orbit.js';
import { getStudioMap } from './studio.js';

type GL = WebGL2RenderingContext;
type Quality = 'draft' | 'balanced' | 'high';
type Size = { width: number; height: number };
interface Device {
    gl: GL;
    textures: GpuTextures;
    programs: Map<boolean, GpuProgram | null>;
    model: CadModel | null;
    mesh: GpuCad | null;
    forget: () => void;
}

const devices = new WeakMap<HTMLCanvasElement, Device>();
const preparing = new WeakMap<GpuProgram, Promise<boolean>>();

function device(canvas: HTMLCanvasElement): Device | null {
    const current = devices.get(canvas);
    if (current) return current;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl || gl.isContextLost()) return null;
    function lost(event: Event) {
        event.preventDefault();
        canvas.removeEventListener('webglcontextlost', lost);
        devices.delete(canvas);
    }
    const result = { gl, programs: new Map<boolean, GpuProgram | null>(), textures: new GpuTextures(gl),
        model: null, mesh: null, forget: () => canvas.removeEventListener('webglcontextlost', lost) };
    canvas.addEventListener('webglcontextlost', lost);
    devices.set(canvas, result);
    return result;
}

export function disposeGpuAppearance(canvas: HTMLCanvasElement) {
    const d = devices.get(canvas);
    if (!d) return;
    d.forget();
    d.mesh?.dispose();
    d.textures.dispose();
    for (const program of d.programs.values()) if (program) d.gl.deleteProgram(program.program);
    devices.delete(canvas);
    d.gl.getExtension('WEBGL_lose_context')?.loseContext();
}

function getProgram(d: Device, cad: boolean) {
    if (!d.programs.has(cad)) {
        d.programs.set(cad, null);
        d.programs.set(cad, linkGpuProgram(d.gl, cad));
    }
    return d.programs.get(cad);
}

function validate(d: Device, cad: boolean, shader: GpuProgram) {
    try {
        validateProgram(d.gl, shader);
    } catch (error) {
        d.gl.deleteProgram(shader.program);
        d.programs.set(cad, null);
        throw error;
    }
}

async function awaitProgram(canvas: HTMLCanvasElement, d: Device, cad: boolean, shader: GpuProgram) {
    const parallel = d.gl.getExtension('KHR_parallel_shader_compile');
    while (parallel && !d.gl.getProgramParameter(shader.program, parallel.COMPLETION_STATUS_KHR)) {
        await new Promise(resolve => setTimeout(resolve, 32));
        if (devices.get(canvas) !== d || d.gl.isContextLost()) return false;
    }
    validate(d, cad, shader);
    return true;
}

/** Allows a CPU preview to remain interactive during first-use driver compilation. */
export async function prepareGpuAppearance(canvas: HTMLCanvasElement, scene: AppearanceScene): Promise<boolean> {
    try {
        const cad = scene.settings.shape === 'cad';
        const d = device(canvas);
        if (!d || d.gl.isContextLost() || (cad && !scene.cad)) return false;
        const shader = getProgram(d, cad);
        if (!shader) return false;
        if (shader.validated) return true;
        const job = preparing.get(shader) ?? awaitProgram(canvas, d, cad, shader);
        preparing.set(shader, job);
        return await job;
    } catch (error) {
        console.warn('Coating Appearance WebGL2:', error);
        return false;
    }
}

function sampleRadius(scene: AppearanceScene, cad: CadModel | null) {
    if (cad) return .5 * Math.hypot(...cad.bounds.max.map((v, i) => v - cad.bounds.min[i]!));
    return .5 * Math.max(scene.settings.diameterMm, scene.settings.thicknessMm);
}

function basis(az: number, el: number, tilt: number, roll = 0) {
    const frame = directionFrame(az, el, tilt, roll);
    return [...frame.right, ...frame.up, ...frame.forward];
}

function setupCamera(gl: GL, { location }: GpuProgram, scene: AppearanceScene, size: Size, radius: number) {
    const s = scene.settings;
    gl.uniformMatrix3fv(location('uCamera'), false, basis(s.yawDeg, s.pitchDeg, s.sampleTiltDeg, s.rollDeg));
    gl.uniformMatrix3fv(location('uLamp'), false, basis(s.lampAzimuthDeg, s.lampElevationDeg, s.sampleTiltDeg));
    gl.uniform2f(location('uSize'), size.width, size.height);
    gl.uniform1f(location('uRadius'), radius);
    gl.uniform1f(location('uEyeDistance'), 3.6 * radius);
    gl.uniform1f(location('uPixelMm'), 2.7 * radius / (Math.min(size.width, size.height) * s.zoom));
    // Intersections use highp float in a part-centered frame. Skip the originating surface.
    gl.uniform1f(location('uMinT'), radius * 2e-6);
    gl.uniform2f(location('uSampleTilt'), Math.cos(radians(s.sampleTiltDeg)), Math.sin(radians(s.sampleTiltDeg)));
    gl.uniform1f(location('uLampHalfWidth'), radius * 12 * Math.tan(radians(s.lampSizeDeg / 2)));
}

function setupLens(gl: GL, { location }: GpuProgram, scene: AppearanceScene) {
    const s = scene.settings;
    const aperture = s.diameterMm / 2, half = s.thicknessMm / 2;
    const [front, back] = surfaceRadii(s);
    gl.uniform1f(location('uHalfThickness'), half);
    gl.uniform1f(location('uAperture'), aperture);
    gl.uniform2f(location('uCurvature'), front === 0 ? 0 : 1 / front, back === 0 ? 0 : 1 / back);
    gl.uniform2f(location('uRim'), -half - sag(back, aperture), half - sag(front, aperture));
}

function setupTextures(d: Device, { location }: GpuProgram, scene: AppearanceScene) {
    const { gl, textures } = d;
    textures.optics(scene);
    textures.image(2, scene.environment);
    textures.image(3, scene.background);
    textures.image(4, scene.settings.surround === 'studio' || (scene.settings.surround === 'room' && !scene.environment) ? getStudioMap() : null, true);
    gl.uniform1i(location('uOptics'), 0);
    gl.uniform1i(location('uFaces'), 1);
    gl.uniform1i(location('uRoom'), 2);
    gl.uniform1i(location('uPicture'), 3);
    gl.uniform1i(location('uStudio'), 4);
    gl.uniform1i(location('uPlateRow'), scene.settings.shape === 'flat' ? textures.plateRow : -1);
    gl.uniform1f(location('uPictureAspect'), scene.background ? scene.background.width / scene.background.height : 0);
}

function setupScene(gl: GL, { location }: GpuProgram, scene: AppearanceScene, quality: Quality, cad: CadModel | null) {
    const s = scene.settings;
    const surround = s.surround === 'dark' ? 0 : s.surround === 'room' && scene.environment ? 2 : 1;
    const selected = scene.selectedFaceId ?? '';
    const id = cad ? cad.faces.findIndex(face => face.id === selected) : ['front', 'back', 'rim'].indexOf(selected);
    gl.uniform1i(location('uSurround'), surround);
    gl.uniform1i(location('uPanelMode'), { dark: 0, studio: 1, room: 2 }[s.surround]);
    gl.uniform1i(location('uSelectedFace'), id);
    gl.uniform1i(location('uOutlineRays'), id >= 0 ? 4 : 0);
    gl.uniform1i(location('uSamples'), { draft: 1, balanced: 2, high: 4 }[quality]);
    gl.uniform1i(location('uEncounters'), 8);
    gl.uniform1i(location('uReflectionOnly'), s.reflectionOnly ? 1 : 0);
    gl.uniform3fv(location('uBulk'), scene.optics.bulkTransmissionPerMm);
    gl.uniform1f(location('uLampIntensity'), s.lampIntensity);
    gl.uniform1f(location('uExposure'), 2 ** s.exposureEv);
}

function partProgram(d: Device, cad: CadModel | null) {
    const shader = getProgram(d, !!cad);
    if (!shader) return null;
    validate(d, !!cad, shader);
    d.gl.useProgram(shader.program);
    if (d.model !== cad) {
        d.mesh?.dispose();
        d.mesh = cad && createGpuCad(d.gl, cad);
        d.model = cad;
    }
    if (cad && !d.mesh) return null;
    d.mesh?.bind(shader.program, 5);
    return shader;
}

/** Draws immediately into the supplied WebGL canvas. False selects the CPU renderer. */
export function renderGpuAppearance(canvas: HTMLCanvasElement, scene: AppearanceScene, quality: Quality): boolean {
    try {
        const d = device(canvas);
        if (!d || d.gl.isContextLost() || !canvas.width || !canvas.height) return false;
        const { gl } = d;
        const cad = scene.settings.shape === 'cad' ? scene.cad ?? null : null;
        if (!cad && scene.settings.shape === 'cad') return false;
        const shader = partProgram(d, cad);
        if (!shader) return false;
        setupCamera(gl, shader, scene, canvas, sampleRadius(scene, cad));
        setupLens(gl, shader, scene);
        setupTextures(d, shader, scene);
        setupScene(gl, shader, scene, quality, cad);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.disable(gl.DITHER);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return !gl.isContextLost();
    } catch (error) {
        console.warn('Coating Appearance WebGL2:', error);
        return false;
    }
}
