import { describe, expect, it } from 'vitest';
import { getMaterialById } from './catalogManager.js';
import { makeGetNK } from './catalogManager/dispersion.js';
import { extrapolateMaterial, extensionSource, sourceBand, type Extension } from './materialExtrapolation.js';
import { materialRangeNm } from './materialRange.js';
import type { CatalogMaterial } from './catalogManager/state.js';

const request: Extension = { range: [400, 1600], fitTo: 600, fitFrom: 600, step: 25 };
const source = { formulaNum: -1, interp: 'linear', tabData: [[500, 1.54, 0], [600, 1.53, 0], [700, 1.52, .03]] };
function extend(input: CatalogMaterial, args = request) {
    const result = extrapolateMaterial(extensionSource(input)!, args);
    if (typeof result === 'string') throw new Error(result);
    return result;
}

describe('extrapolation of tabulated optical constants', () => {
    it('matches a known Cauchy law in either direction and includes non-grid endpoints once', () => {
        const original = [[500, 1.54, 0], [625, 1.5256, 0], [1000, 1.51, 0]];
        const result = extend({ ...source, tabData: original }, { ...request, range: [413, 1603], step: 50, fitTo: 625 });
        const rows = result.material.tabData!;
        expect(rows.filter(([w]) => w! >= 500 && w! <= 1000)).toEqual(original);
        expect(rows[0]![0]).toBe(413);
        expect(rows.at(-1)![0]).toBe(1603);
        for (const [w, n] of rows) expect(n).toBeCloseTo(1.5 + 10000 / (w! * w!), 12);
        expect(result.left!.rms).toBeLessThan(1e-14);
        expect(materialRangeNm(result.material)).toEqual([413, 1603]);
    });

    it('matches independent endpoint-constrained least squares and leaves the original samples alone', () => {
        const cases = [
            { data: [[500,1.955],[550,1.953],[600,1.952],[700,1.952],[750,1.951],[800,1.950],[850,1.950]], n: 1.948229556996651 },
            { data: [[650,1.45],[700,1.446],[900,1.437],[1000,1.434],[1100,1.432]], n: 1.426922604093016 },
        ];
        for (const { data, n } of cases) {
            const tabData = [[400, 1.99, 0], ...data.map(r => [...r, 0])];
            const before = structuredClone(tabData);
            const { material } = extend({ formulaNum: -1, tabData }, { ...request, fitFrom: data[0]![0]! });
            expect(material.tabData!.at(-1)![1]).toBeCloseTo(n, 12);
            expect(material.tabData!.slice(0, tabData.length)).toEqual(before);
            expect(tabData).toEqual(before);
            expect(material.extrapolatedFromNm).toEqual([400, data.at(-1)![0]]);
        }
    });

    it('checks a withheld wavelength against the published PMMA dispersion', () => {
        // Nyakuchena et al., PCCP 25 (2023), pp. 23141-23149. PMMA at 296 K,
        // https://refractiveindex.info/?shelf=organic&book=poly_methyl_methacrylate&page=Nyakuchena
        // The reference includes a lambda² term, so a two-term fit is approximate.
        const tabData = [[1100, 1.479004507746281], [1200, 1.4785685454222222],
            [1300, 1.4781884024455623], [1400, 1.4778455481877553]];
        const result = extend({ formulaNum: -1, tabData }, { ...request, range: [1100, 1650], fitFrom: 1100 });
        const estimate = result.preview.at(-1)![1];
        const reference = 1.4770780946789026;
        expect(estimate).toBeCloseTo(1.477309264421387, 12);
        expect(Math.abs(estimate - reference)).toBeLessThan(Math.abs(tabData.at(-1)![1]! - reference));
    });

    it('holds k at each end, preserves interpolation and warns of absorption', () => {
        const { material, right, left } = extend(source);
        expect(material.interp).toBe('linear');
        expect(right?.absorbing).toBe(true);
        expect(left?.absorbing).toBe(false);
        const sample = makeGetNK(material)!;
        expect(sample(400)[1]).toBe(0);
        expect(sample(1600)[1]).toBe(.03);
        expect(sample(650)).toEqual(makeGetNK(source)!(650));
    });

    it('rejects invalid ranges, steps, duplicate samples and fits with no independent data', () => {
        for (const [args, reason] of [
            [{ range: [500, 700] }, 'widen'], [{ range: [550, 1700] }, 'widen'], [{ range: [0, 800] }, 'widen'],
            [{ fitTo: 501 }, 'fitBand'], [{ fitFrom: 700 }, 'fitBand'], [{ step: 0 }, 'step'],
            [{ step: 1e-10 }, 'tooMany'], [{ step: NaN }, 'step'],
        ] as const) {
            expect(extrapolateMaterial(source, { ...request, ...args } as Extension)).toBe(reason);
        }
        expect(extrapolateMaterial({ formulaNum: -1, tabData: [[500, 1], [500, 2]] }, request)).toBe('invalidSource');
    });

    it('uses the original built-in table and never the cached source sampler for the new range', () => {
        const data = extensionSource(getMaterialById('TiO2')!)!;
        expect(data.getNK).toBeUndefined();
        expect(data.formulaNum).toBe(-1);
        const [low] = sourceBand(data);
        const result = extend(data, { ...request, range: [low, 1000], fitFrom: 700 });
        expect(result.material.tabData!.slice(0, data.tabData!.length)).toEqual(data.tabData);
    });
});

describe('extrapolation of native formulas', () => {
    it('retains the BK7 formula, wavelength units and extinction table when saved and reloaded', () => {
        const bk7 = getMaterialById('BK7')!;
        const { material } = extend(bk7, { ...request, range: [290, 3000] });
        expect(material.formulaNum).toBe(101);
        expect(material.tabData).toBeUndefined();
        expect(materialRangeNm(material)).toEqual([290, 3000]);
        const read = makeGetNK(JSON.parse(JSON.stringify(material)))!;
        for (const w of [290, 300, 555, 1530, 2500, 2900, 3000]) {
            expect(read(w)[0]).toBeCloseTo(bk7.getNK(w)[0], 13);
            expect(read(w)[1]).toBeCloseTo(bk7.getNK(w)[1], 13);
        }
    });

    it('handles a formula without a k table, and rejects a pole inside the extension', () => {
        const formula = { formulaNum: 2, coefficients: [1, 1, 0, 0, 0, 0], lambdaMin: 1.1, lambdaMax: 1.5, rangeDeclared: true };
        expect(extrapolateMaterial(formula, request)).toBe('invalidIndex');
        const result = extend(formula, { ...request, range: [1100, 1800] });
        expect(result.material.coefficients).toEqual(formula.coefficients);
        expect(result.material.kTable).toBeUndefined();
        expect(result.preview.at(-1)![2]).toBe(0);
        expect(extensionSource(getMaterialById('Air')!)).toBeNull();
    });
});
