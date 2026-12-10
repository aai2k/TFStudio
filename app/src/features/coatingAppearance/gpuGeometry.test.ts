import { expect, it } from 'vitest';
import { asphereProfiles, surfaceSag } from './asphere.js';
import { geometryIssue, lensRadius, type GeometrySettings } from './geometry.js';
import { gpuGeometry, gpuShaderKind } from './gpuGeometry.js';

const asphere: GeometrySettings = {
    shape: 'asphere', diameterMm: 20, thicknessMm: 6, frontRadiusMm: 25, backRadiusMm: -30,
};

it('uses the spherical GPU path for an asphere with zero extra terms', () => {
    const settings = { ...asphere, frontConic: 0, backA6Mm5: 0, frontHigherTerms: [0, 0] };
    expect(gpuGeometry(settings)).toEqual(gpuGeometry({ ...asphere, shape: 'custom' }));
    expect(gpuGeometry(settings)?.kind).toBe('sphere');
    expect(gpuGeometry(settings)).toBe(gpuGeometry(settings));
    expect(gpuGeometry({ ...settings, shape: 'cad' })?.kind).toBe('cad');
});

it('uses analytic conic curvature and the CPU rim convention for pure conics', () => {
    const settings = { ...asphere, frontConic: -1, backConic: -2 };
    const plan = gpuGeometry(settings);
    expect(plan?.kind).toBe('conic');
    if (plan?.kind !== 'conic') throw new Error('Expected analytic conic geometry');
    expect(plan.curvature).toEqual([1 / 25, -1 / 30]);
    expect(plan.axialCurvature).toEqual([0, 1 / 30]);
    const [front, back] = asphereProfiles(settings)!;
    expect(plan.rim).toEqual([-3 - surfaceSag(back, 1), 3 - surfaceSag(front, 1)]);
    expect(plan.radius).toBe(lensRadius(settings));
});

it('packs each face independently in aperture units through A20', () => {
    const aperture = asphere.diameterMm / 2;
    const settings = { ...asphere, frontA4Mm3: .25 / aperture ** 4,
        backA6Mm5: -.25 / aperture ** 6, backHigherTerms: [-.5 / aperture ** 8, 0, 0, 0, 0, 0, .75 / aperture ** 20] };
    const plan = gpuGeometry(settings);
    if (plan?.kind !== 'polynomial') throw new Error('Expected polynomial geometry');
    expect(plan.order).toEqual([1, 2]);
    expect(plan.front.coefficients[2]).toBe(Math.fround(.25 / aperture));
    expect(plan.back.coefficients[3]).toBe(Math.fround(-.25 / aperture));
    expect(plan.higher).toEqual(new Float32Array([0, 0, 0, 0, 0, 0, 0, -.5 / aperture, 0, 0, 0, 0, 0, .75 / aperture]));
    expect(gpuShaderKind(plan)).toBe('higher-polynomial');
    expect(gpuShaderKind(gpuGeometry({ ...asphere, frontA4Mm3: settings.frontA4Mm3 })!)).toBe('polynomial');
    expect(gpuGeometry({ ...asphere, frontHigherTerms: settings.backHigherTerms })).toMatchObject({ order: [2, 0] });
});

it('leaves thin and near-vertical prescriptions on the CPU', () => {
    const plane = { ...asphere, shape: 'flat', thicknessMm: 1e-5 } as const;
    const thinInside = { ...asphere, frontRadiusMm: 0, backRadiusMm: 0,
        frontA4Mm3: 1e-4, frontA6Mm5: -1e-6, thicknessMm: 4 / 27 + 1e-5 };
    const verticalRim = { ...asphere, frontRadiusMm: 20, frontConic: 3, backRadiusMm: 0 };
    for (const settings of [plane, thinInside, verticalRim]) {
        expect(geometryIssue(settings)).toBeNull();
        expect(gpuGeometry(settings)).toBeNull();
    }
});
