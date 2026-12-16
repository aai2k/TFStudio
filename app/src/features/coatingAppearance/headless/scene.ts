import type { SavedDesign } from '../../../utils/io/newDesign.js';
import { BUILTIN_COATINGS } from '../../../utils/coatingLibrary/builtin/index.js';
import { coatingSources } from '../../coatingChooser/coatingSources.js';
import { analyticFaceIds, assignedFaceOptics, hasGroundPlateFace, isFaceFinish, prepareFaceCoatings,
    sampleInMedium } from '../coatingSourcesFaces.js';
import type { CadModel } from '../cadModel.js';
import type { RadianceMap } from '../environmentMaps.js';
import { buildAppearanceRequest, integrateAppearance, type AppearanceSpectrum } from '../optics.js';
import { createAppearanceSampler, type AppearanceScene } from '../renderer.js';
import { markRowEdges, sampleHighRow, sampleRow, smoothRowEdges, type PixelBuffer } from '../imageSampling.js';
import { isRecord, type renderOptions } from './options.js';

type Options = ReturnType<typeof renderOptions>;

export function listAppearanceCoatings() {
    return BUILTIN_COATINGS.map(({ id, name }) => ({ id, name }));
}

function resolveFace(key: string, cad?: CadModel) {
    if (!cad && analyticFaceIds.includes(key)) return key;
    if (cad && /^[1-9]\d*$/.test(key)) {
        const face = cad.faces[Number(key) - 1];
        if (face) return face.id;
    }
    const names = cad ? `1 to ${cad.faces.length}` : analyticFaceIds.join(', ');
    throw new Error(`Invalid face '${key}'. Expected ${names}.`);
}

function coatings(design: SavedDesign, assignments: unknown = {}, cad?: CadModel) {
    if (!isRecord(assignments)) throw new Error('assignments must map face names or numbers to coatings.');
    const sources = new Map(coatingSources(design, BUILTIN_COATINGS, [], []).map(item => [item.id, item]));
    const selected: Record<string, string> = {};
    for (const [face, name] of Object.entries(assignments)) {
        if (typeof name !== 'string') throw new Error(`Expected a coating ID for face ${face}.`);
        const id = sources.has(name) || isFaceFinish(name) ? name : 'builtin/' + name;
        if (!sources.has(id) && !isFaceFinish(id)) throw new Error(`Unknown coating '${name}'. See listAppearanceCoatings.`);
        selected[resolveFace(face, cad)] = id;
    }
    return prepareFaceCoatings(design, id => sources.get(id), selected, cad ?? null);
}

// Both the desktop and headless paths use the same material transfer, spectral
// requests, path integration and CPU sampler. Rust evaluates the two-sided stacks.
export function prepareRender(design: SavedDesign, options: Options, assignments?: unknown, cad?: CadModel) {
    const { settings, body, illuminant, observer } = options;
    const selected = coatings(sampleInMedium(design, options.exteriorMedium), assignments, cad);
    const plate = settings.shape === 'flat' && !hasGroundPlateFace(selected.groundFaces) ? settings.thicknessMm : undefined;
    const request = buildAppearanceRequest(selected.design, selected.extras, plate, body);
    function scene(spectra: AppearanceSpectrum[], environment?: RadianceMap): AppearanceScene {
        const optics = integrateAppearance(selected.design, request, spectra, illuminant, observer);
        return { settings, optics, environment, cad, groundFaces: selected.groundFaces, blackenedFaces: selected.blackenedFaces,
            faceOptics: assignedFaceOptics(selected, optics) };
    }
    return { payload: request.payload, scene };
}

export function renderPixels(scene: AppearanceScene, width: number, height: number): PixelBuffer {
    const sample = createAppearanceSampler(scene, width, height);
    const { quality, exposureEv } = scene.settings;
    const frame = { width, height, data: new Uint8ClampedArray(width * height * 4) };
    const mask = quality === 'balanced' ? new Uint8Array(width * height) : null;
    for (let y = 0; y < height; y++) {
        if (quality === 'high') sampleHighRow(frame, y, [0, width], sample, exposureEv);
        else sampleRow(frame, y, [1, 1], sample, exposureEv);
        if (mask) markRowEdges(frame, mask, y);
    }
    if (mask) {
        for (let y = 0; y < height; y++) smoothRowEdges(frame, mask, y, sample, exposureEv);
    }
    return frame;
}
