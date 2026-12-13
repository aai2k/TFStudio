import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { initSync, analyze } from './generated/tf_app_lib.js';
import { buildAppearanceRequest, integrateAppearance, sampleOpticalTable } from '../src/features/coatingAppearance/optics.js';
import { sampleBulkTransmission } from '../src/features/coatingAppearance/bulkTransmission.js';
import { createLensIntersector } from '../src/features/coatingAppearance/geometry.js';
import { defaultAppearanceSettings } from '../src/features/coatingAppearance/renderer.js';
import type { Vec3 } from '../src/features/coatingAppearance/rays.js';
import { traceSurface } from '../src/features/coatingAppearance/transport.js';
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

// Single-film Airy reflectance for s and p, integrated at 0.25 nm under D65
// with Colour 0.4.7. A 5 nm grid produces a spurious green peak at 54°.
it('resolves rapid spectral oscillations without false angular bands', () => {
    const film = { ...sample, frontLayers: [{ material: 'test:H', thickness: 13800 }],
        materials: { ...sample.materials, 'test:H': constantIndex(2.4) } };
    const request = buildAppearanceRequest(film);
    const { front } = integrateAppearance(film, request, evaluate(request), 'D65', '2');
    const expected = [[.222776, .222751, .222738], [.224456, .224440, .224451], [.226283, .226289, .226301]];
    expected.forEach((rgb, i) => {
        const actual = sampleOpticalTable(front.outside.reflection, 53 + i);
        actual.forEach((v, j) => expect(Math.abs(v - rgb[j]!)).toBeLessThan(.001));
    });
});

it('matches Byrnes from each side of an asymmetric absorbing coating and across bare glass', () => {
    const optics = calculate();
    expect(optics.front.substrateIor).toBe(1.5);
    expect(optics.bulkTransmission).toBeUndefined();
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

// Byrnes tmm 0.2.0, coh_tmm at 5 nm under D65, integrated with Colour 0.4.7.
// For identical lossless faces each polarization contributes (1-R)^2 R^j
// at exit j, starting with j=0 on the far face (Macleod 5e, Eq. 2.165, p. 61).
it('preserves the separate colors of later beams and light balance in a two-sided mirror', () => {
    const pair = [{ material: 'test:H', thickness: 530 / (4 * 2.3) }, { material: 'test:L', thickness: 530 / (4 * 1.45) }];
    const mirror = { ...sample, surfaceMode: 'symmetric', frontLayers: Array(5).fill(pair).flat(),
        materials: { ...sample.materials, 'test:H': constantIndex(2.3), 'test:L': constantIndex(1.45) } };
    const request = buildAppearanceRequest(mirror, [], 3);
    const optics = integrateAppearance(mirror, request, evaluate(request), 'D65', '2');
    const intersect = createLensIntersector({ ...defaultAppearanceSettings, diameterMm: 300, thicknessMm: 3 });
    const angle = 70 * Math.PI / 180;
    const dir: Vec3 = [Math.sin(angle), 0, -Math.cos(angle)];
    const entry = intersect([-100 * dir[0], 0, -100 * dir[2]], dir, 1e-8)!;
    function beam(number?: number) {
        let index = 0;
        return traceSurface({ intersect, epsilon: 1e-8, plate: optics.plate, reflectionOnly: false,
            coating: id => id === 'front' ? optics.front : optics.back,
            radiance: () => number === undefined || index++ === number ? [1, 1, 1] : [0, 0, 0],
        }, dir, entry);
    }
    // At 70° the 32 transmitted and returned beams still fit on this plate.
    const near = (actual: Vec3, expected: Vec3) =>
        actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 4));
    near(beam(3), [.0189122, .0160537, .0264782]);
    near(beam(4), [.0101805, .0059891, .0176749]);
    near(beam(), [1.000704, .996276, .999151]);
});

const metal = {
    ...sample, exitMedium: 'test:W', materials: { ...sample.materials, 'test:G': constantIndex(.25, 3.8), 'test:W': constantIndex(1.33) },
};
const bareRear = { ...metal, incidentMedium: metal.exitMedium, frontLayers: [] };

// Byrnes coh_tmm, averaged over s and p at 42 degrees and 420, 550 and 700 nm.
it.each([
    ['transparent', [0.8897978374, 0.9214227327, 0.8980294740], [0.9163752241, 0.9157283344, 0.9161467549]],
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
    if (body === 'black') expect(optics.plate).toBeUndefined();
    else expect(optics.plate!.front.transmission.every(value => value === 0)).toBe(true);
    for (const [face, ambient] of [[optics.bare, 1], [optics.extra[0]!, 1.33]] as const) {
        // Macleod, 5th ed., Eq. 2.79, p. 31. Fresnel normal-incidence power for n + ik.
        const bareReflectance = body === 'black' ? 0 : ((ambient - .25) ** 2 + 3.8 ** 2) / ((ambient + .25) ** 2 + 3.8 ** 2);
        rgbNear(face.outside.reflection, 0, [bareReflectance, bareReflectance, bareReflectance]);
        if (body === 'black') expect(face.outside.reflection.every(v => Math.abs(v) < 1e-12)).toBe(true);
    }
});

it('evaluates a purely imaginary substrate without a propagating bulk ray', () => {
    const reflector = { ...metal, materials: { ...metal.materials, 'test:G': constantIndex(0, 3.8) } };
    const request = buildAppearanceRequest(reflector, [], 3);
    const optics = integrateAppearance(reflector, request, evaluate(request), 'D65', '2');
    // Macleod, 5th ed., Eq. 2.79, p. 31. At normal incidence the two admittances are in quadrature.
    rgbNear(optics.bare.outside.reflection, 0, [1, 1, 1]);
    expect(optics.bare.outside.transmission.every(value => value === 0)).toBe(true);
    expect(optics.bare.inside.transmission.every(value => value === 0)).toBe(true);
});

it.each(['builtin:Al', 'builtin:Ge', 'builtin:BK7'] as const)('uses the real %s in flat and curved optics', material => {
    const part = { ...sample, substrate: { material, thickness: 1 } };
    const request = buildAppearanceRequest(part, [], 1);
    const optics = integrateAppearance(part, request, evaluate(request), 'D65', '2');
    expect(optics.front.inside.reflection.every(Number.isFinite)).toBe(true);
    const flat = sampleOpticalTable(optics.plate!.front.transmission, 30);
    const curved = sampleBulkTransmission(optics.bulkTransmission, 1);
    if (material === 'builtin:BK7') {
        expect(Math.min(...flat)).toBeGreaterThan(.5);
        expect(Math.min(...curved)).toBeGreaterThan(.99);
    } else {
        expect(flat).toEqual([0, 0, 0]);
        expect(curved).toEqual([0, 0, 0]);
        expect(Math.min(...sampleBulkTransmission(optics.bulkTransmission, .00002))).toBeGreaterThan(0);
    }
});

it('passes light through partly absorbing substrates and dims it with thickness', () => {
    const absorber = { ...sample, materials: { ...sample.materials, 'test:G': constantIndex(1.5, .00003) } };
    const transmissions = [1, 2].map(distance => {
        const request = buildAppearanceRequest(absorber, [], distance);
        const optics = integrateAppearance(absorber, request, evaluate(request), 'D65', '2');
        return [
            sampleOpticalTable(optics.plate!.front.transmission, 0)[1],
            sampleBulkTransmission(optics.bulkTransmission, distance)[1],
        ];
    });
    for (const [i, thick] of transmissions[1]!.entries()) {
        expect(thick).toBeGreaterThan(0);
        expect(thick).toBeLessThan(transmissions[0]![i]!);
    }
});

it.each(['flat', 'b6'] as const)('traces transmission through a short aluminum path on a %s part', shape => {
    const thicknessMm = .00002;
    const part = { ...sample, substrate: { material: 'builtin:Al', thickness: thicknessMm }, frontLayers: [], backLayers: [] };
    const request = buildAppearanceRequest(part, [], shape === 'flat' ? thicknessMm : undefined);
    const optics = integrateAppearance(part, request, evaluate(request), 'D65', '2');
    const intersect = createLensIntersector({ ...defaultAppearanceSettings, diameterMm: 10, shape, thicknessMm });
    const origin: Vec3 = [0, 0, 1], direction: Vec3 = [0, 0, -1];
    const entry = intersect(origin, direction, 0)!;
    const transmitted = traceSurface({
        intersect, epsilon: 1e-8, bulkTransmission: optics.bulkTransmission, plate: optics.plate,
        radiance: (_point, ray) => ray[2] < 0 ? [1, 1, 1] : [0, 0, 0],
        coating: id => id === 'front' ? optics.front : optics.back, reflectionOnly: false,
    }, direction, entry);
    expect(Math.min(...transmitted)).toBeGreaterThan(0.01);
    expect(Math.max(...transmitted)).toBeLessThan(1);
});
