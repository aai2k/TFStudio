import { expect, it } from 'vitest';
import { computeReadOnlyCurves, sampleIndexCurve } from './readOnlySampling.js';

it('includes the exact last wavelength in both chart grids even with fractional steps', () => {
    const getNK = (nm: number) => [nm, 0];
    const draft = sampleIndexCurve(getNK, 400, 2500, 250);
    const builtin = computeReadOnlyCurves({ getNK, lambdaMin: 0.3, lambdaMax: 2.5 });
    expect(draft.lambdas).toHaveLength(251);
    expect(builtin.lambdas).toHaveLength(301);
    for (const curve of [draft, builtin]) {
        expect(curve.ns).toEqual(curve.lambdas);
        expect(curve.lambdas.at(-1)).toBe(2500);
        expect(curve.lambdas.filter(nm => nm >= 2500)).toEqual([2500]);
    }
});
