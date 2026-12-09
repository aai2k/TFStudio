import { describe, expect, it } from 'vitest';
import { asphereProfiles, polynomialSlope, sagRange, slopeRange, surfaceSag } from './asphere.js';
import { createLensIntersector, geometryIssue, lensRadius, type GeometrySettings } from './geometry.js';
import type { Vec3 } from './rays.js';

describe('even asphere geometry', () => {
  const asphere: GeometrySettings = { shape: 'asphere', diameterMm: 60, thicknessMm: 6, frontRadiusMm: 0, backRadiusMm: 0 };

  it('reduces to the same cap and rim when k and all polynomial terms are zero', () => {
    const settings = { ...asphere, frontRadiusMm: -50, backRadiusMm: 200, frontHigherTerms: Array<number>(7).fill(0) };
    const curved = createLensIntersector(settings);
    const spherical = createLensIntersector({ ...settings, shape: 'custom' });
    const rays: [Vec3, Vec3][] = [[[6, 8, 100], [0, 0, -1]], [[6, 8, -100], [0, 0, 1]], [[60, 0, 8], [-1, 0, 0]]];
    for (const [origin, direction] of rays) {
      expect(curved(origin, direction, 0)).toEqual(spherical(origin, direction, 0));
    }
  });

  it('checks the conic domain across the aperture and traces a parabola past the base sphere radius', () => {
    const settings = { ...asphere, frontRadiusMm: -20, frontConic: -1 };
    expect(geometryIssue(settings)).toBeNull();
    expect(geometryIssue({ ...settings, frontConic: 0 })).toBe('radius');
    expect(geometryIssue({ ...settings, frontConic: NaN })).toBe('radius');
    const hit = createLensIntersector(settings)([15, 0, 100], [0, 0, -1], 0);
    expect(hit?.point[2]).toBeCloseTo(8.625, 10);
    expect(hit?.normal[0]).toBeCloseTo(-.6, 10);
    expect(hit?.normal[2]).toBeCloseTo(.8, 10);
  });

  it('matches independently calculated sag and normal for an oblique ray and signed rear face', () => {
    const settings = { ...asphere, diameterMm: 30, frontRadiusMm: 40, frontConic: -.5,
      frontA4Mm3: 3e-6, frontA6Mm5: -1e-8, backConic: -1, backA4Mm3: 1e-4 };
    const intersect = createLensIntersector(settings);
    // Decimal evaluation of the OpticStudio sag and its radial derivative at r = 10 mm.
    const z = 1.7200787401181102;
    const hit = intersect([-6, 8, z + 16], [.6, 0, -.8], 0);
    expect(hit?.faceId).toBe('front');
    expect(hit?.distance).toBeCloseTo(20, 10);
    expect(hit?.point[2]).toBeCloseTo(z, 10);
    expect(hit?.normal[0]).toBeCloseTo(.15098044921591835, 10);
    expect(hit?.normal[1]).toBeCloseTo(.20130726562122446, 10);
    expect(hit?.normal[2]).toBeCloseTo(.967822446920232, 10);
    // r^4 adds 1 mm of sag and 0.4 mm/mm to the slope at r = 10 mm.
    const rear = intersect([10, 0, -100], [0, 0, 1], 0);
    expect(rear?.faceId).toBe('back');
    expect(rear?.point[2]).toBeCloseTo(-4, 10);
    expect(rear?.normal[0]).toBeCloseTo(-.4 / Math.hypot(.4, 1), 10);
    expect(rear?.normal[2]).toBeCloseTo(-1 / Math.hypot(.4, 1), 10);
  });

  it('chooses the nearest in-aperture root even when the ray crosses the same surface four times', () => {
    const intersect = createLensIntersector({ ...asphere, diameterMm: 8.16, frontA4Mm3: -.168, frontA6Mm5: .01 });
    // At z = 5.048, the sag equation factors as (r² - 4)(r² - 16)(r² + 3.2) = 0.
    const origin: Vec3 = [5, 0, 5.048];
    const direction: Vec3 = [-1, 0, 0];
    for (const [minDistance, expected] of [[0, 1], [1.5, 3], [4, 7], [8, 9]] as const) {
      const hit = intersect(origin, direction, minDistance);
      expect(hit?.faceId).toBe('front');
      expect(hit?.distance).toBeCloseTo(expected, 10);
    }
    expect(intersect(origin, direction, 9.5)).toBeNull();
    expect(intersect([5, 0, 0], direction, 0)?.point[0]).toBeCloseTo(4.08, 10);
    expect(intersect([4.1, 0, 10], [0, 0, -1], 0)).toBeNull();
  });

  it('includes a vertical conic rim with a finite outward normal', () => {
    const intersect = createLensIntersector({ ...asphere, diameterMm: 20, frontRadiusMm: -10, frontA4Mm3: .0001 });
    const hit = intersect([10, 0, 100], [0, 0, -1], 0);
    expect(hit?.point[2]).toBeCloseTo(12, 10);
    expect(hit?.normal[0]).toBeCloseTo(-1, 10);
    expect(hit?.normal[1]).toBeCloseTo(0, 10);
    expect(hit?.normal[2]).toBeCloseTo(0, 10);
  });

  it('finds a grazing root and rejects a nearby ray above it', () => {
    const intersect = createLensIntersector({ ...asphere, diameterMm: 8, thicknessMm: 12,
      frontA4Mm3: -3 / 128, frontA6Mm5: 1 / 256 });
    // At r = 2 mm the sag has a stationary minimum of -1/8 mm.
    const hit = intersect([5, 0, 6.125], [-1, 0, 0], 0);
    expect(hit?.distance).toBeCloseTo(3, 5);
    expect(intersect([5, 0, 6.125 + 1e-10], [-1, 0, 0], 0)).toBeNull();
  });

  it('rejects interior overlap or contact even when the vertex and rim have positive thickness', () => {
    const settings = { ...asphere, diameterMm: 6, thicknessMm: 1, frontA4Mm3: .1875, frontA6Mm5: -.03125 };
    // The front sag reaches 1 mm at r = 2 mm and retreats to -7.59375 mm at the rim.
    expect(geometryIssue(settings)).toBe('intersection');
    expect(geometryIssue({ ...settings, thicknessMm: 1 - 1e-9 })).toBe('intersection');
    expect(geometryIssue({ ...settings, thicknessMm: 1 + 1e-9 })).toBeNull();
  });

  it('normalizes each order and bounds mixed-sign sag and slope over the aperture', () => {
    const terms = [2e-8, -3e-10, 4e-12, -5e-14, 6e-16, -7e-18, 8e-20];
    const profile = asphereProfiles({ ...asphere, diameterMm: 20, frontHigherTerms: terms })![0];
    expect(profile.higher).toEqual(terms.map((term, i) => term * 10 ** (8 + 2 * i)));
    const lo = .25, hi = .9;
    const [minSag, maxSag] = sagRange(profile, lo, hi);
    const [minSlope, maxSlope] = slopeRange(profile, lo, hi);
    for (const q of [lo, .4, .6, .8, hi]) {
      const r = 10 * Math.sqrt(q);
      const sag = terms.reduce((sum, term, i) => sum + term * r ** (8 + 2 * i), 0);
      const slope = terms.reduce((sum, term, i) => sum + (4 + i) * term * r ** (6 + 2 * i) * 100, 0);
      expect(surfaceSag(profile, q)).toBeCloseTo(sag, 12);
      expect(polynomialSlope(profile, q)).toBeCloseTo(slope, 12);
      expect(surfaceSag(profile, q)).toBeGreaterThanOrEqual(minSag);
      expect(surfaceSag(profile, q)).toBeLessThanOrEqual(maxSag);
      expect(polynomialSlope(profile, q)).toBeGreaterThanOrEqual(minSlope);
      expect(polynomialSlope(profile, q)).toBeLessThanOrEqual(maxSlope);
    }
    expect(geometryIssue({ ...asphere, frontHigherTerms: [NaN] })).toBe('radius');
  });

  it('traces A20 alone on each cap and includes its sag in the rim and lens radius', () => {
    const scale = 16 ** 20;
    const a20 = (value: number) => [0, 0, 0, 0, 0, 0, value / scale];
    const settings = { ...asphere, diameterMm: 32, frontHigherTerms: a20(-.5), backHigherTerms: a20(2) };
    const intersect = createLensIntersector(settings);
    const r = 15, f = r / 16;
    const z = 3 + .5 * f ** 20;
    const front = intersect([r - 6, 0, z + 8], [.6, 0, -.8], 0);
    expect(front?.faceId).toBe('front');
    expect(front?.distance).toBeCloseTo(10, 11);
    const frontSlope = (-10 / 16) * f ** 19;
    expect(front?.normal[0]).toBeCloseTo(frontSlope / Math.hypot(frontSlope, 1), 11);
    const rear = intersect([r, 0, -20], [0, 0, 1], 0);
    expect(rear?.faceId).toBe('back');
    expect(rear?.point[2]).toBeCloseTo(-3 - 2 * f ** 20, 11);
    const rearSlope = (40 / 16) * f ** 19;
    expect(rear?.normal[0]).toBeCloseTo(-rearSlope / Math.hypot(rearSlope, 1), 11);
    expect(intersect([20, 0, 3.25], [-1, 0, 0], 0)?.faceId).toBe('rim');
    expect(lensRadius({ ...settings, frontHigherTerms: a20(-20) })).toBe(23);
  });

  it('checks the interior gap using higher orders on both faces', () => {
    const settings = { ...asphere, diameterMm: 4, thicknessMm: 1,
      frontHigherTerms: [0, 0, 0, 0, 0, 5120 / 2 ** 18], backHigherTerms: [0, 0, 0, 0, 0, 0, 9216 / 2 ** 20] };
    // The sag difference 5120q^9 - 9216q^10 reaches 1 mm at q = 1/2.
    expect(geometryIssue(settings)).toBe('intersection');
    expect(geometryIssue({ ...settings, thicknessMm: 1 - 1e-9 })).toBe('intersection');
    expect(geometryIssue({ ...settings, thicknessMm: 1 + 1e-9 })).toBeNull();
  });
});
