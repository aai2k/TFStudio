import { designMaterialLookup } from '../../utils/materials/designMaterials.js';
import { designRangeCoverage } from '../../utils/materials/materialRange.js';
import { RANGE_MIN, RANGE_MAX } from '../../utils/physics/colorimetry/tables.js';
import { indexAt } from '../../utils/materials/materialIndexAt.js';
import { effectiveBackLayers } from '../../utils/physics/optimizer.js';
import { tristimulusWeights } from '../../utils/physics/colorimetry/colorSpaces.js';
import { xyzToLinearSRGB } from '../../utils/physics/colorimetry/srgb.js';
import { appearanceSource, appearanceWavelengths as wavelengths, type AppearanceIlluminant } from './illuminants.js';
import { tabulateBulkTransmission, type BulkTransmission } from './bulkTransmission.js';
import { plateBeams, PLATE_ENGINE_MISMATCH, type PlateBeams, type PlatePowers } from './plateBeams.js';
import type { SavedDesign, SavedLayer } from '../../utils/io/newDesign.js';

export type { AppearanceIlluminant } from './illuminants.js';
export type AppearanceObserver = '2' | '10';
export type AppearanceBody = 'transparent' | 'black';
export type LinearRgb = [number, number, number];
export type OpticalTable = { reflection: Float32Array; transmission: Float32Array };
export type OpticalResponse = {
    outsideIor: number; substrateIor: number; outside: OpticalTable; inside: OpticalTable;
};
export type AppearanceOptics = {
    front: OpticalResponse; back: OpticalResponse; bare: OpticalResponse; extra: OpticalResponse[];
    bulkTransmission?: BulkTransmission;
    plate?: { front: PlateBeams; back: PlateBeams };
};
type SpectrumRow = { theta: number; R: number[]; T: number[] } & Partial<PlatePowers>;
export type AppearanceSpectrum = { mode?: string; lambda: number[]; series: SpectrumRow[] };
export { PLATE_ENGINE_MISMATCH };
export const INVALID_ILLUMINANT_WHITE = 'INVALID_ILLUMINANT_WHITE';

export class NoVisibleDataError extends Error {
    constructor(readonly materials: string) { super('NO_VISIBLE_DATA'); }
}

// An infrared table held at its nearest endpoint cannot predict visible color.
// Check the receiving materials after transfer, including matched black backings.
function requireVisibleData(design: SavedDesign) {
    const { covered, offenders } = designRangeCoverage(design, [RANGE_MIN, RANGE_MAX]);
    if (!offenders.length) return;
    if (covered && covered[0] < RANGE_MAX && covered[1] > RANGE_MIN) return;
    throw new NoVisibleDataError(offenders.map(o => o.name).join(', '));
}

const lastAngle = 89.99;
const angles = Array.from({ length: 91 }, (_, i) => Math.min(i, lastAngle));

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

/** Each face is a coherent stack. A finite parallel plate also supports whole-part paths. */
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
        requireVisibleData(face);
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
        const plate = plateDesign(front, back, plateThicknessMm);
        requireVisibleData(plate);
        designs.push(plate, plateDesign(back, front, plateThicknessMm));
        evalModes.push('platePaths', 'platePaths');
    }
    const params = { lambdas: wavelengths, thetas: angles, faceRtOnly: true };
    return { payload: { designs, evalModes, params }, faceIndices, plateIndex, body };
}

function weightedSum(weights: Float64Array, values: number[]) {
    return weights.reduce((sum, weight, i) => sum + weight * values[i]!, 0);
}

/** Macleod, 5th ed., Eqs. 12.1 to 12.3, p. 459. Integrate ratios before display encoding. */
export function appearanceColorimetry(source: AppearanceIlluminant, observer: AppearanceObserver) {
    const { x, y, z } = tristimulusWeights(wavelengths, observer, appearanceSource(source));
    const integrate = (values: number[]) => ({ X: weightedSum(x, values), Y: weightedSum(y, values), Z: weightedSum(z, values) });
    const white = integrate(wavelengths.map(() => 1));
    const reference = xyzToLinearSRGB(white, white);
    if (!(white.Y > 0) || !reference.every(value => Number.isFinite(value) && value > 0)) {
        throw new Error(INVALID_ILLUMINANT_WHITE);
    }
    return (values: number[], upperLimit = 1, lowerLimit = 0): LinearRgb => {
        if (values.length !== wavelengths.length || !values.every(Number.isFinite)) throw new Error('Invalid visible spectrum.');
        const rgb = xyzToLinearSRGB(integrate(values), white);
        return rgb.map((v, i) => Math.max(lowerLimit, Math.min(upperLimit, v / reference[i]!))) as LinearRgb;
    };
}

function checkGrid(spectrum: AppearanceSpectrum) {
    if (spectrum?.series.length !== angles.length || spectrum.lambda.length !== wavelengths.length ||
        !spectrum.series.every((row, i) => row.theta === angles[i]) ||
        !spectrum.lambda.every((nm, i) => nm === wavelengths[i])) throw new Error('Unexpected optical sampling grid.');
}

function angleTable(spectrum: AppearanceSpectrum, color: ReturnType<typeof appearanceColorimetry>, transparent: boolean,
    noInternalPower?: boolean[]): OpticalTable {
    const reflection = new Float32Array(angles.length * 3);
    const transmission = new Float32Array(reflection.length);
    spectrum.series.forEach((row, i) => {
        const power = (values: number[]) => noInternalPower
            ? color(values.map((v, j) => noInternalPower[j] ? 0 : v), Infinity) : color(values);
        reflection.set(power(row.R), i * 3);
        if (transparent) transmission.set(power(row.T), i * 3);
    });
    return { reflection, transmission };
}

function finiteSubstrate(sample: SavedDesign, color: ReturnType<typeof appearanceColorimetry>) {
    const id = sample.substrate!.material;
    const material = designMaterialLookup(sample)(id);
    const spectra = wavelengths.map(nm => material.getNK(nm));
    const [n, k] = material.getNK(587.5618);
    // A purely imaginary index carries no normal flux. Use a propagating
    // wavelength for ray direction if the geometry reference lies in that band.
    const substrateIor = n === 0 && k > 0 ? spectra.find(([index]) => index > 0)?.[0]
        : indexAt(material, 587.5618, id);
    const noInternalPower = spectra.map(([index, extinction]) => index === 0 && extinction > 0);
    const bulkTransmission = tabulateBulkTransmission(wavelengths, spectra.map(([, extinction]) => extinction), color);
    return { substrateIor, noInternalPower, bulkTransmission };
}

/** Geometry uses d-line indices. General ray paths use the bulk transmission at their actual length. */
export function integrateAppearance(sample: SavedDesign, request: ReturnType<typeof buildAppearanceRequest>,
    spectra: AppearanceSpectrum[], source: AppearanceIlluminant, observer: AppearanceObserver): AppearanceOptics {
    const color = appearanceColorimetry(source, observer);
    const transparent = request.body === 'transparent';
    if (spectra.length !== request.payload.designs.length) throw new Error('Missing coating spectra.');
    const substrate = transparent ? finiteSubstrate(sample, color) : undefined;
    const internalFaces = new Set(request.faceIndices.map(i => i + 1));
    spectra.forEach(checkGrid);
    const tables = spectra.slice(0, request.plateIndex ?? spectra.length).map((s, i) => {
        // Reverse transmittance in an absorbing entrance medium is normalized
        // to the incident wave alone and can exceed one (Macleod Eq. 2.83).
        return angleTable(s, color, transparent, internalFaces.has(i) ? substrate?.noInternalPower : undefined);
    });
    const faces = request.faceIndices.map(i => {
        const face = request.payload.designs[i]!;
        const medium = face.incidentMedium!;
        const outsideIor = indexAt(designMaterialLookup(face)(medium), 587.5618, medium);
        const outside = tables[i]!;
        const inside = transparent ? tables[i + 1]! : {
            reflection: new Float32Array(outside.reflection.length),
            transmission: new Float32Array(outside.transmission.length),
        };
        return { outsideIor, substrateIor: substrate?.substrateIor ?? outsideIor, outside, inside };
    });
    const plate = request.plateIndex;
    const beams = (slot: number, index: number) => {
        const spectrum = spectra[index]!;
        if (spectrum.mode !== 'platePaths') throw new Error(PLATE_ENGINE_MISMATCH);
        // A single beam can fall outside sRGB while the sum is in gamut.
        return plateBeams(spectra[request.faceIndices[slot]!]!, spectrum, values => color(values, Infinity, -Infinity));
    };
    return { front: faces[0]!, back: faces[1]!, bare: faces[2]!, extra: faces.slice(3), bulkTransmission: substrate?.bulkTransmission,
        ...(plate === null ? {} : { plate: { front: beams(0, plate), back: beams(1, plate + 1) } }) };
}
