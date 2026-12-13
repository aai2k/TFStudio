import { describe, expect, it, vi } from 'vitest';
import { makeDefaultDesign } from '../../utils/io/newDesign.js';
import { appearanceWavelengths } from './illuminants.js';
import { appearanceColorimetry, buildAppearanceRequest, integrateAppearance, PLATE_ENGINE_MISMATCH, sampleOpticalTable } from './optics.js';
import { traceSurface } from './transport.js';
import { sampleBulkTransmission, tabulateBulkTransmission } from './bulkTransmission.js';
import type { AppearanceIlluminant, AppearanceObserver } from './optics.js';

describe('angles and spectra in the coating appearance window', () => {
    it('requires a plate response in each requested direction before displaying the rear return', () => {
        const sample = makeDefaultDesign();
        const request = buildAppearanceRequest(sample, [], 3);
        const { lambdas: lambda, thetas } = request.payload.params;
        const series = thetas.map(theta => ({ theta, R: lambda.map(() => .04), T: lambda.map(() => .96) }));
        const legacy = request.payload.designs.map(() => ({ lambda, series }));
        const plateRows = series.map(s => ({ ...s, Rs: s.R, Rp: s.R, Ts: s.T, Tp: s.T,
            roundTripS: lambda.map(() => .0016), roundTripP: lambda.map(() => .0016) }));
        const tagged = legacy.map((s, i) => request.payload.evalModes[i] === 'platePaths'
            ? { ...s, mode: 'platePaths', series: plateRows } : s);
        const read = (results: typeof legacy) => integrateAppearance(sample, request, results, 'D65', '2');
        expect(() => read(legacy)).toThrow(PLATE_ENGINE_MISMATCH);
        expect(() => read(tagged.map(s => ({ ...s, series })))).toThrow(PLATE_ENGINE_MISMATCH);
        expect(() => read(tagged.map((s, i) => i === request.plateIndex! + 1 ? legacy[i]! : s))).toThrow(PLATE_ENGINE_MISMATCH);
        expect(read(tagged).plate!.back.reflection[0]).toBeCloseTo(.04, 6);
    });

    it('keeps complementary beams neutral even when their individual colors lie outside sRGB', () => {
        const sample = makeDefaultDesign();
        const request = buildAppearanceRequest(sample, [], 3);
        const { designs, evalModes, params: { lambdas: lambda, thetas } } = request.payload;
        const R = lambda.map(nm => Number(nm >= 500 && nm < 560)), T = R.map(r => 1 - r);
        const zero = lambda.map(() => 0);
        const series = thetas.map(theta => ({ theta, R, T }));
        const paths = thetas.map(theta => ({ theta, R: zero, T, Rs: zero, Rp: zero, Ts: T, Tp: T,
            roundTripS: zero, roundTripP: zero }));
        const spectra = designs.map((_, i) => ({ lambda, mode: evalModes[i],
            series: evalModes[i] === 'platePaths' ? paths : series }));
        const { primary, exits, counts } = integrateAppearance(sample, request, spectra, 'D65', '2').plate!.front;
        expect(counts[0]).toBe(2);
        expect(primary[0]).toBeLessThan(0);
        expect(exits[0]![0]).toBeGreaterThan(1);
        for (let i = 0; i < 3; i++) expect(primary[i]! + exits[0]![i]!).toBeCloseTo(1, 6);
    });

    it('sends each stack in the order light meets it, including a symmetric rear coating', () => {
        const layers = [{ material: 'MgF2', thickness: 97 }, { material: 'SiO2', thickness: 60 }];
        const sample = { ...makeDefaultDesign(), surfaceMode: 'symmetric', frontLayers: layers,
            exitMedium: 'H2O', backLayers: [{ material: 'unused', thickness: 70 }], cone: { enabled: true } };
        const { payload, faceIndices, plateIndex } = buildAppearanceRequest(sample, [], 3);
        const face = (slot: number, reverse = false) => payload.designs[faceIndices[slot]! + Number(reverse)]!;
        expect(face(1).frontLayers).toEqual(layers);
        expect(face(1).incidentMedium).toBe('H2O');
        expect(face(1, true).frontLayers).toEqual([...layers].reverse());
        expect(face(1, true).substrate?.material).toBe('H2O');
        expect(face(1, true).incidentMedium).toBe('BK7');
        expect(face(2).frontLayers).toEqual([]);
        expect(face(0)).not.toHaveProperty('cone');
        expect(payload.designs[plateIndex!]?.substrate?.thickness).toBe(3);
        expect(payload.designs[plateIndex! + 1]?.incidentMedium).toBe('H2O');
        expect(payload.evalModes.slice(plateIndex!)).toEqual(['platePaths', 'platePaths']);
    });

    it('retains the assigned coating material definitions and the medium of the receiving side', () => {
        const sample = makeDefaultDesign();
        const source = { ...sample, incidentMedium: 'Water', frontLayers: [{ material: 'coat:H', thickness: 81 }],
            materials: { 'coat:H': { formulaNum: -1, tabData: [[380, 2, 0], [780, 2, 0]] } } };
        const { payload, faceIndices } = buildAppearanceRequest(sample, [source]);
        const assigned = payload.designs[faceIndices[3]!]!;
        expect(assigned.materials).toEqual(source.materials);
        expect(assigned.incidentMedium).toBe('Water');
        expect(assigned.substrate?.material).toBe('BK7');
        expect(faceIndices.slice(0, 3)).toEqual([0, 0, 0]);
    });

    it('rejects infrared-only films on either side or a STEP face, including on an ideal absorber', () => {
        const sample = makeDefaultDesign();
        const film = { material: 'test:Ge', thickness: 1500 };
        const coated = { ...sample, frontLayers: [film], materials: {
            'test:Ge': { formulaNum: -1, tabData: [[1900, 4, 0], [18000, 4, 0]] },
        } };
        const rear = { ...coated, frontLayers: [], backLayers: [film], surfaceMode: 'both_independent' };
        for (const body of ['transparent', 'black'] as const) {
            expect(() => buildAppearanceRequest(coated, [], 1, body)).toThrow('NO_VISIBLE_DATA');
            expect(() => buildAppearanceRequest(rear, [], 1, body)).toThrow('NO_VISIBLE_DATA');
            expect(() => buildAppearanceRequest(sample, [coated], undefined, body)).toThrow('NO_VISIBLE_DATA');
        }
    });

    it('checks the actual backing and keeps partially covered stacks usable', () => {
        const ir = { ...makeDefaultDesign(), substrate: { material: 'test:ir', thickness: 1 },
            materials: { 'test:ir': { formulaNum: -1, tabData: [[1900, 4, 0], [18000, 4, 0]] } } };
        expect(() => buildAppearanceRequest(ir)).toThrow('NO_VISIBLE_DATA');
        expect(() => buildAppearanceRequest(ir, [], 1, 'black')).not.toThrow();
        const partial = { ...ir, materials: { 'test:ir': { formulaNum: -1, tabData: [[400, 2, 0], [1000, 2, 0]] } } };
        expect(() => buildAppearanceRequest(partial)).not.toThrow();
    });

    it('interpolates linear powers and clamps grazing rays to the last computed incidence', () => {
        const table = new Float32Array(273);
        table.set([0, 0.1, 0.2, 1, 0.9, 0.8], 3 * 89);
        const midpoint = sampleOpticalTable(table, 89.495);
        midpoint.forEach(v => expect(v).toBeCloseTo(0.5, 6));
        expect(sampleOpticalTable(table, 90)[0]).toBe(1);
        expect(sampleOpticalTable(table, -1)).toEqual([0, 0, 0]);
    });

    it('uses the sample glass for ray bending and extinction across a millimetre of substrate', () => {
        const material = 'test:neutral-density';
        const tabData = [380, 780].map(nm => [nm, 1.62, Math.log(2) * nm / (4 * Math.PI * 1e6)]);
        const sample = { ...makeDefaultDesign(), substrate: { material, thickness: 4 },
            materials: { [material]: { formulaNum: -1, tabData } } };
        const request = buildAppearanceRequest(sample);
        const { lambdas: lambda, thetas } = request.payload.params;
        const series = thetas.map(theta => ({ theta, R: lambda.map(() => 0.04), T: lambda.map(() => 0.96) }));
        const results = request.payload.designs.map(() => ({ lambda, series }));
        const optics = integrateAppearance(sample, request, results, 'LED-B3', '2');
        expect(optics.front.substrateIor).toBe(1.62);
        sampleBulkTransmission(optics.bulkTransmission, 1).forEach(v => expect(v).toBeCloseTo(0.5, 4));
        sampleBulkTransmission(optics.bulkTransmission, 4).forEach(v => expect(v).toBeCloseTo(0.5 ** 4, 4));
        expect(optics.plate).toBeUndefined();
    });

    it('traces only the exterior reflection from the ideal absorber', () => {
        const sample = { ...makeDefaultDesign(), exitMedium: 'H2O' };
        const request = buildAppearanceRequest(sample, [], 3, 'black');
        const { designs, evalModes, params: { lambdas: lambda, thetas } } = request.payload;
        expect(designs.map(face => face.substrate!.material)).toEqual(['Air', 'H2O']);
        expect(evalModes).toEqual(['front', 'front']);
        expect(request.plateIndex).toBeNull();
        const series = thetas.map(theta => ({ theta, R: lambda.map(() => .25), T: lambda.map(() => .70) }));
        const optics = integrateAppearance(sample, request, designs.map(() => ({ lambda, series })), 'D65', '2');
        expect(optics.plate).toBeUndefined();
        expect(optics.bulkTransmission).toBeUndefined();
        for (const face of [optics.front, optics.back, optics.bare]) {
            expect(face.outside.transmission.every(v => v === 0)).toBe(true);
            expect(face.inside.reflection.every(v => v === 0)).toBe(true);
            expect(face.inside.transmission.every(v => v === 0)).toBe(true);
            const intersect = vi.fn(() => null);
            const radiance = traceSurface({
                intersect, epsilon: .001, coating: () => face, radiance: () => [1, 1, 1],
                reflectionOnly: false,
            }, [0, 0, -1], { point: [0, 0, 0], normal: [0, 0, 1], distance: 1, faceId: 'front' });
            expect(radiance).toEqual([.25, .25, .25]);
            expect(intersect).not.toHaveBeenCalled();
        }
    });

    it('retains the transmission of a short absorbing path and a clear band', () => {
        const table = tabulateBulkTransmission([550, 550, 550], [1, 0.00001, 0], v => [v[0]!, v[1]!, v[2]!]);
        expect(sampleBulkTransmission(table, 1)[0]).toBe(0);
        const distanceMm = 1e-5;
        const [strong, weak, clear] = sampleBulkTransmission(table, distanceMm);
        const opticalDepth = 4 * Math.PI * 10 / 550;
        expect(strong).toBeCloseTo(Math.exp(-opticalDepth), 4);
        expect(weak).toBeCloseTo(Math.exp(-opticalDepth * 0.00001), 6);
        expect(clear).toBe(1);
    });

    // Independent 1 nm trapezoids over the CIE tables, Bradford adaptation and
    // an RGB matrix derived from the IEC 61966-2-1 primaries. Values are linear.
    const cases: [AppearanceIlluminant, AppearanceObserver, number[]][] = [
        ['D65', '2', [0.65900124, 0.32228145, 0.12003988]],
        ['LED-B3', '2', [0.67396109, 0.36078106, 0.11279237]],
        ['A', '10', [0.65687858, 0.34777933, 0.10974207]],
    ];
    it.each(cases)('integrates a color-selective reflectance under %s, observer %s°', (source, observer, expected) => {
        const curve = appearanceWavelengths.map(nm => 0.15 + 0.5 * Math.exp(-0.5 * ((nm - 595) / 32) ** 2));
        const integrate = appearanceColorimetry(source, observer);
        integrate(curve).forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 4));
        expect(integrate(curve.map(() => 1))).toEqual([1, 1, 1]);
        expect(() => integrate(curve.slice(1))).toThrow();
    });
});
