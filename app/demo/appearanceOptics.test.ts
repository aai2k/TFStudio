import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { initSync, analyze } from './generated/tf_app_lib.js';
import { buildAppearanceRequest, integrateAppearance, sampleOpticalTable } from '../src/features/coatingAppearance/optics.js';
import type { AppearanceSpectrum } from '../src/features/coatingAppearance/optics.js';
import { embedDesignMaterials } from '../src/utils/materials/designMaterials.js';
import type { SavedDesign } from '../src/utils/io/newDesign.js';

beforeAll(async () => {
    initSync({ module: await readFile(new URL('./generated/tf_app_lib_bg.wasm', import.meta.url)) });
});

function constantIndex(n: number, k = 0) {
    return { formulaNum: -1, tabData: [[380, n, k], [780, n, k]] };
}
const sample: SavedDesign = {
    id: 'coated-slab', incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'test:G', thickness: 3 },
    frontLayers: [{ material: 'test:H', thickness: 71 }, { material: 'test:L', thickness: 88 }],
    backLayers: [{ material: 'test:L', thickness: 104 }], surfaceMode: 'both_independent',
    materials: { 'test:G': constantIndex(1.5), 'test:H': constantIndex(2.05, 0.03), 'test:L': constantIndex(1.38) },
};

function rgbNear(values: Float32Array, angle: number, reference: number[]) {
    sampleOpticalTable(values, angle).forEach((v, i) => expect(Math.abs(v - reference[i]!)).toBeLessThan(3e-5));
}

function evaluate(request: ReturnType<typeof buildAppearanceRequest>): AppearanceSpectrum[] {
    const payload = { ...request.payload, designs: request.payload.designs.map(embedDesignMaterials) };
    return JSON.parse(analyze('opticalSpectra', JSON.stringify(payload), () => {}));
}

// S. J. Byrnes, tmm 0.2.0 coh_tmm (arXiv:1603.02720). Each s and p beam
// crosses the stacks in ray order at conserved n sin(theta). Its powers are
// multiplied spectrally before averaging polarizations and integrating XYZ.
function calculate(plate?: number) {
    const request = buildAppearanceRequest(sample, [], plate);
    return integrateAppearance(sample, request, evaluate(request), 'D65', '2');
}

it('matches Byrnes from each side of an asymmetric absorbing coating and across bare glass', () => {
    const optics = calculate();
    expect(optics.front.substrateIor).toBe(1.5);
    expect(optics.bulkTransmissionPerMm).toEqual([1, 1, 1]);
    rgbNear(optics.front.outside.reflection, 0, [0.2673483, 0.2773758, 0.2284503]);
    rgbNear(optics.front.outside.transmission, 42, [0.7067566, 0.6824113, 0.6948486]);
    rgbNear(optics.front.inside.reflection, 30, [0.2492157, 0.2730170, 0.2613299]);
    rgbNear(optics.back.outside.reflection, 0, [0.01446174, 0.01416020, 0.01919391]);
    rgbNear(optics.bare.outside.reflection, 0, [0.04, 0.04, 0.04]);
    rgbNear(optics.bare.inside.reflection, 50, [1, 1, 1]);
});

it('matches the first transmitted beam and spatially separated first rear return in both viewing directions', () => {
    const { plate } = calculate(3);
    rgbNear(plate!.front.reflection, 0, [0.00706852, 0.00661425, 0.01014890]);
    rgbNear(plate!.front.reflection, 42, [0.00826181, 0.00644421, 0.00716920]);
    rgbNear(plate!.front.transmission, 42, [0.69336458, 0.67140464, 0.68300036]);
    rgbNear(plate!.back.reflection, 42, [0.23480663, 0.25800835, 0.23911817]);
    rgbNear(plate!.back.transmission, 42, [0.69336458, 0.67140464, 0.68300036]);
});

const metal = {
    ...sample, exitMedium: 'test:W', materials: { ...sample.materials, 'test:G': constantIndex(.25, 3.8), 'test:W': constantIndex(1.33) },
};
const bareRear = { ...metal, incidentMedium: metal.exitMedium, frontLayers: [] };

// Byrnes coh_tmm, averaged over s and p at 42 degrees and 420, 550 and 700 nm.
it.each([
    ['opaque', [0.8897978374, 0.9214227327, 0.8980294740], [0.9163752241, 0.9157283344, 0.9161467549]],
    ['black', [0.1375569331, 0.1868567687, 0.2720597607], [0.0021318353, 0.0019340309, 0.0014885304]],
] as const)('matches a coated %s backing from either exterior medium', (body, front, rear) => {
    const request = buildAppearanceRequest(metal, [bareRear], 3, body);
    const spectra = evaluate(request);
    const faceSpectra = request.faceIndices.map(i => spectra[i]!);
    for (const [spectrum, expected] of [[faceSpectra[0]!, front], [faceSpectra[1]!, rear]] as const) {
        const oblique = spectrum.series.find(row => row.theta === 42)!;
        [420, 550, 700].forEach((nm, i) => expect(oblique.R[spectrum.lambda.indexOf(nm)]).toBeCloseTo(expected[i]!, 9));
    }

    const optics = integrateAppearance(metal, request, spectra, 'D65', '2');
    expect(optics.plate).toBeUndefined();
    for (const [face, ambient] of [[optics.bare, 1], [optics.extra[0]!, 1.33]] as const) {
        // Macleod, 5th ed., Eq. 2.79, p. 31. Fresnel normal-incidence power for n + ik.
        const bareReflectance = body === 'black' ? 0 : ((ambient - .25) ** 2 + 3.8 ** 2) / ((ambient + .25) ** 2 + 3.8 ** 2);
        rgbNear(face.outside.reflection, 0, [bareReflectance, bareReflectance, bareReflectance]);
        if (body === 'black') expect(face.outside.reflection.every(v => Math.abs(v) < 1e-12)).toBe(true);
    }
});

it('evaluates a purely imaginary opaque substrate index without a real index for ray bending', () => {
    const reflector = { ...metal, materials: { ...metal.materials, 'test:G': constantIndex(0, 3.8) } };
    const request = buildAppearanceRequest(reflector, [], undefined, 'opaque');
    const optics = integrateAppearance(reflector, request, evaluate(request), 'D65', '2');
    // Macleod, 5th ed., Eq. 2.79, p. 31. At normal incidence the two admittances are in quadrature.
    rgbNear(optics.bare.outside.reflection, 0, [1, 1, 1]);
});
