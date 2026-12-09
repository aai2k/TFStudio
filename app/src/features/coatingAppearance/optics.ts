import { designMaterialLookup } from '../../utils/materials/designMaterials.js';
import { indexAt } from '../../utils/materials/materialIndexAt.js';
import { effectiveBackLayers } from '../../utils/physics/optimizer.js';
import { tristimulusWeights } from '../../utils/physics/colorimetry/colorSpaces.js';
import { xyzToLinearSRGB } from '../../utils/physics/colorimetry/srgb.js';
import { interp } from '../../utils/physics/colorimetry/tables.js';
import { LED_B3 } from './opticsLedB3.js';
import type { SavedDesign, SavedLayer } from '../../utils/io/newDesign.js';

export type AppearanceIlluminant = 'D65' | 'A' | 'LED-B3';
export type AppearanceObserver = '2' | '10';
export type AppearanceBody = 'transparent' | 'opaque' | 'black';
export type LinearRgb = [number, number, number];
export type OpticalTable = { reflection: Float32Array; transmission: Float32Array };
export type OpticalResponse = {
    outsideIor: number; substrateIor: number; outside: OpticalTable; inside: OpticalTable;
};
export type AppearanceOptics = {
    front: OpticalResponse; back: OpticalResponse; bare: OpticalResponse; extra: OpticalResponse[];
    bulkTransmissionPerMm: LinearRgb;
    /** For this plate only, reflection is the first rear return, transmission the first transmitted beam. */
    plate?: { front: OpticalTable; back: OpticalTable };
};
export type AppearanceSpectrum = { mode?: string; lambda: number[]; series: {theta: number; R: number[]; T: number[]}[] };
export const PLATE_ENGINE_MISMATCH = 'PLATE_ENGINE_MISMATCH';

const wavelengths = Array.from({ length: 81 }, (_, i) => 380 + i * 5);
const lastAngle = 89.99;
const angles = Array.from({ length: 91 }, (_, i) => Math.min(i, lastAngle));
const ledTable = LED_B3.map((power, i) => [wavelengths[i]!, power]);

/** Linear RGB triplets at 0, 1, ..., 89 and 89.99 degrees from the local normal. */
export function sampleOpticalTable(values: Float32Array, angleDeg: number): LinearRgb {
    const theta = Math.max(0, Math.min(lastAngle, angleDeg));
    const lower = Math.floor(theta);
    const t = (theta - lower) / (angles[lower + 1]! - lower);
    const a = 3 * lower;
    const channel = (i: number) => values[a + i]! + t * (values[a + i + 3]! - values[a + i]!);
    return [channel(0), channel(1), channel(2)];
}

function faceDesign(source: SavedDesign, layers: SavedLayer[], outside: string, inside: string): SavedDesign {
    return {
        id: source.id, frontLayers: layers, backLayers: [],
        incidentMedium: outside, exitMedium: outside, substrate: { material: inside, thickness: 1 },
        materials: source.materials,
    };
}

function reverseFace(face: SavedDesign) {
    return faceDesign(face, [...face.frontLayers].reverse(), face.substrate!.material, face.incidentMedium!);
}

function plateDesign(front: SavedDesign, back: SavedDesign, thickness: number): SavedDesign {
    return {
        ...front, substrate: { material: front.substrate!.material, thickness },
        exitMedium: back.incidentMedium, backLayers: [...back.frontLayers].reverse(), surfaceMode: 'both_independent',
    };
}

/** Each face is a coherent stack. A transparent parallel plate also supports whole-part paths. */
export function buildAppearanceRequest(sample: SavedDesign, extra: readonly SavedDesign[] = [], plateThicknessMm?: number,
    body: AppearanceBody = 'transparent') {
    const substrate = sample.substrate?.material;
    if (!substrate && body !== 'black') throw new Error('The design has no substrate material.');
    const transparent = body === 'transparent';
    const incident = sample.incidentMedium || 'Air', exit = sample.exitMedium || 'Air';
    // Match the backing to the exterior medium to remove the bare interface reflection.
    const surface = (source: SavedDesign, layers: SavedLayer[], outside: string) =>
        faceDesign(source, layers, outside, body === 'black' ? outside : substrate!);
    const front = surface(sample, sample.frontLayers, incident);
    const back = surface(sample, [...effectiveBackLayers(sample)].reverse(), exit);
    const faces = [front, back, surface(sample, [], incident),
        ...extra.map(source => surface(source, source.frontLayers, source.incidentMedium || incident))];
    const designs: SavedDesign[] = [];
    const evalModes: string[] = [];
    const seen = new Map<string, number>();
    const faceIndices = faces.map(face => {
        const key = JSON.stringify([face.frontLayers, face.incidentMedium, face.substrate!.material, face.materials]);
        const existing = seen.get(key);
        if (existing !== undefined) return existing;
        const index = designs.length;
        seen.set(key, index);
        designs.push(face);
        evalModes.push('front');
        if (transparent) {
            designs.push(reverseFace(face));
            evalModes.push('front');
        }
        return index;
    });
    let plateIndex: number | null = null;
    if (transparent && plateThicknessMm !== undefined) {
        if (!Number.isFinite(plateThicknessMm) || plateThicknessMm <= 0) throw new Error('Invalid plate thickness.');
        plateIndex = designs.length;
        designs.push(plateDesign(front, back, plateThicknessMm), plateDesign(back, front, plateThicknessMm));
        evalModes.push('platePaths', 'platePaths');
    }
    return { payload: { designs, evalModes, params: { lambdas: wavelengths, thetas: angles } }, faceIndices, plateIndex, body };
}

function weightedSum(weights: Float64Array, values: number[]) {
    return weights.reduce((sum, weight, i) => sum + weight * values[i]!, 0);
}

/** Macleod, 5th ed., Eqs. 12.1 to 12.3, p. 459. Integrate ratios before display encoding. */
export function appearanceColorimetry(source: AppearanceIlluminant, observer: AppearanceObserver) {
    const spd = source === 'LED-B3' ? (nm: number) => interp(ledTable, nm, 1) : source;
    const { x, y, z } = tristimulusWeights(wavelengths, observer, spd);
    const integrate = (values: number[]) => ({ X: weightedSum(x, values), Y: weightedSum(y, values), Z: weightedSum(z, values) });
    const white = integrate(wavelengths.map(() => 1));
    const reference = xyzToLinearSRGB(white, white);
    return (values: number[]): LinearRgb => {
        if (values.length !== wavelengths.length || !values.every(Number.isFinite)) throw new Error('Invalid visible spectrum.');
        const rgb = xyzToLinearSRGB(integrate(values), white);
        return rgb.map((v, i) => Math.max(0, Math.min(1, v / reference[i]!))) as LinearRgb;
    };
}

function angleTable(spectrum: AppearanceSpectrum, color: ReturnType<typeof appearanceColorimetry>, transparent: boolean): OpticalTable {
    if (spectrum?.series.length !== angles.length || spectrum.lambda.length !== wavelengths.length ||
        !spectrum.lambda.every((nm, i) => nm === wavelengths[i])) throw new Error('Unexpected optical sampling grid.');
    const reflection = new Float32Array(angles.length * 3);
    const transmission = new Float32Array(reflection.length);
    spectrum.series.forEach((row, i) => {
        if (row.theta !== angles[i]) throw new Error('Unexpected optical incidence angle.');
        reflection.set(color(row.R), i * 3);
        if (transparent) transmission.set(color(row.T), i * 3);
    });
    return { reflection, transmission };
}

/** Geometry uses d-line indices. General ray paths use RGB bulk transmission relative to a 1 mm path. */
export function integrateAppearance(sample: SavedDesign, request: ReturnType<typeof buildAppearanceRequest>,
    spectra: AppearanceSpectrum[], source: AppearanceIlluminant, observer: AppearanceObserver): AppearanceOptics {
    const color = appearanceColorimetry(source, observer);
    const transparent = request.body === 'transparent';
    if (spectra.length !== request.payload.designs.length) throw new Error('Missing coating spectra.');
    const tables = spectra.map((s, i) => {
        if (request.payload.evalModes[i] === 'platePaths' && s?.mode !== 'platePaths') {
            throw new Error(PLATE_ENGINE_MISMATCH);
        }
        return angleTable(s, color, transparent);
    });
    let substrateIor: number | null = null;
    let bulkTransmissionPerMm: LinearRgb = [0, 0, 0];
    if (transparent) {
        const substrateId = sample.substrate!.material;
        const substrate = designMaterialLookup(sample)(substrateId);
        substrateIor = indexAt(substrate, 587.5618, substrateId);
        // Macleod, 5th ed., Eq. 2.37, p. 18. One millimetre is 10^6 nm.
        bulkTransmissionPerMm = color(wavelengths.map(nm => Math.exp(-4 * Math.PI * substrate.getNK(nm)[1] * 1e6 / nm)));
    }
    const faces = request.faceIndices.map(i => {
        const face = request.payload.designs[i]!;
        const medium = face.incidentMedium!;
        const outsideIor = indexAt(designMaterialLookup(face)(medium), 587.5618, medium);
        const outside = tables[i]!;
        const inside = transparent ? tables[i + 1]! : {
            reflection: new Float32Array(outside.reflection.length),
            transmission: new Float32Array(outside.transmission.length),
        };
        return { outsideIor, substrateIor: substrateIor ?? outsideIor, outside, inside };
    });
    const plate = request.plateIndex;
    return { front: faces[0]!, back: faces[1]!, bare: faces[2]!, extra: faces.slice(3), bulkTransmissionPerMm,
        ...(plate === null ? {} : { plate: { front: tables[plate]!, back: tables[plate + 1]! } }) };
}
