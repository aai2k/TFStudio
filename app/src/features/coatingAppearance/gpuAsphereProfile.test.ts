import { describe, expect, it } from 'vitest';
import { asphereProfiles, surfaceSag, type AsphereProfile } from './asphere.js';
import { gpuAsphereProfile } from './gpuAsphereProfile.js';

const plane: AsphereProfile = { curvature: 0, conicFactor: 1, radicandCoefficient: 0, a4: 0, a6: 0 };

describe('WebGL even-asphere profiles', () => {
    it('uploads aperture-normalized terms and encloses the sag of a nonmonotone A20 profile', () => {
        const aperture = 8;
        const order = [8, 10, 12, 14, 16, 18, 20];
        const rimTerms = [.09, -.12, .06, -.15, .12, -.18, .24];
        const [profile] = asphereProfiles({
            shape: 'asphere', diameterMm: 2 * aperture, thicknessMm: 4, frontRadiusMm: 16, backRadiusMm: 0,
            frontConic: -.75, frontA4Mm3: -.0035, frontA6Mm5: .0001,
            frontHigherTerms: rimTerms.map((term, i) => term / aperture ** order[i]!),
        })!;
        const parameters = gpuAsphereProfile(aperture, profile)!;
        expect(parameters.coefficients).toEqual([.5, .0625, Math.fround(profile.a4 / 8), Math.fround(profile.a6 / 8)]);
        expect(Array.from(parameters.higher)).toEqual(rimTerms.map(value => Math.fround(value / aperture)));
        for (let i = 0; i <= 256; ++i) {
            const sag = surfaceSag(profile, i / 256) / aperture;
            expect(sag).toBeGreaterThanOrEqual(parameters.sagBounds[0]);
            expect(sag).toBeLessThanOrEqual(parameters.sagBounds[1]);
        }
    });

    it('pads missing A8 through A20 with zeros and retains higher-only profiles', () => {
        expect(gpuAsphereProfile(2, { ...plane, a4: .5 })?.higher).toEqual(new Float32Array(7));
        expect(gpuAsphereProfile(2, { ...plane, higher: [.5] })).toMatchObject({
            coefficients: [0, 0, 0, 0], higher: new Float32Array([.25, 0, 0, 0, 0, 0, 0]),
        });
    });

    it('uses the CPU for a vertical or poorly resolved rim and ill-conditioned high terms', () => {
        const nearRim = { ...plane, curvature: 1, radicandCoefficient: .99, a4: .1 };
        expect(gpuAsphereProfile(1, nearRim)).not.toBeNull();
        expect(gpuAsphereProfile(1, { ...nearRim, radicandCoefficient: 1 })).toBeNull();
        expect(gpuAsphereProfile(1, { ...nearRim, radicandCoefficient: 1 - 2 ** -20 })).toBeNull();
        expect(gpuAsphereProfile(1, { ...plane, higher: [40, -40] })).toBeNull();
        expect(gpuAsphereProfile(1, { ...plane, higher: [2 ** -130] })).toBeNull();
    });
});
