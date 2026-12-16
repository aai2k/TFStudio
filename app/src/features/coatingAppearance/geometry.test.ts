import { describe, expect, it } from 'vitest';
import { createLensIntersector, geometryIssue, surfaceRadii } from './geometry.js';
import { refract, type Vec3 } from './rays.js';
import { createAppearanceSampler, defaultAppearanceSettings, pickAppearanceFace, type AppearanceScene } from './renderer.js';
import type { OpticalTable } from './optics.js';
import { tabulateBulkTransmission } from './bulkTransmission.js';

function rgbTable(reflection: Vec3, transmission: Vec3): OpticalTable {
  const values = (rgb: Vec3) => Float32Array.from({ length: 273 }, (_, i) => rgb[i % 3]!);
  return { reflection: values(reflection), transmission: values(transmission) };
}

const flat = { ...defaultAppearanceSettings, diameterMm: 60, thicknessMm: 6,
  sampleTiltDeg: 0, yawDeg: 0, pitchDeg: 0, rollDeg: 0, zoom: 1 };
function clearScene(): AppearanceScene {
  const table = rgbTable([0, 0, 0], [1, 1, 1]);
  const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
  return {
    settings: { ...flat, surround: 'dark', lampIntensity: 0 },
    optics: { front: face, back: face, bare: face, extra: [] },
  };
}

describe('optical substrate geometry', () => {
  it('uses the 1.53 lens-clock convention on both faces', () => {
    expect(surfaceRadii({ ...flat, shape: 'b6', baseCurveD: 7 })).toEqual([530 / 6, 530 / 6]);
    expect(surfaceRadii({ ...flat, shape: 'b8', baseCurveD: 7 })).toEqual([66.25, 66.25]);
    expect(surfaceRadii({ ...flat, shape: 'base', baseCurveD: 6 })).toEqual([530 / 6, 530 / 6]);
    expect(surfaceRadii({ ...flat, shape: 'base', baseCurveD: 8 })).toEqual([66.25, 66.25]);
    expect(surfaceRadii({ ...flat, shape: 'base', baseCurveD: -5.3 })).toEqual([-100, -100]);
    expect(surfaceRadii({ ...flat, shape: 'base', baseCurveD: 0 })).toEqual([0, 0]);
    expect(geometryIssue({ ...flat, shape: 'base', baseCurveD: Infinity })).toBe('radius');
  });

  it('keeps only the spherical cap at the signed radius and closes the polished edge', () => {
    const lens = { ...flat, shape: 'custom' as const, frontRadiusMm: -50, backRadiusMm: 0 };
    const intersect = createLensIntersector(lens);
    // The 30-40-50 triangle places the front rim 10 mm above its vertex.
    const front = intersect([30, 0, 100], [0, 0, -1], 0);
    expect(front?.point[2]).toBeCloseTo(13, 10);
    expect(front?.normal[0]).toBeCloseTo(-.6, 10);
    expect(front?.normal[2]).toBeCloseTo(.8, 10);
    expect(intersect([60, 0, 8], [-1, 0, 0], 0)?.faceId).toBe('rim');
    expect(intersect([0, 0, -60], [0, 0, 1], 0)?.faceId).toBe('back');
  });

  it('rejects radii smaller than the aperture and faces that cross within it', () => {
    const lens = { ...flat, shape: 'custom' as const, frontRadiusMm: 25, backRadiusMm: 0 };
    expect(geometryIssue(lens)).toBe('radius');
    expect(geometryIssue({ ...lens, frontRadiusMm: 50 })).toBe('intersection');
    expect(geometryIssue({ ...lens, frontRadiusMm: 200 })).toBeNull();
    expect(geometryIssue({ ...lens, thicknessMm: NaN })).toBe('size');
  });

  it('refracts conjugate rays reversibly and recognizes total internal reflection', () => {
    const fromAir: Vec3 = [.6, 0, -.8];
    const internal = refract(fromAir, [0, 0, 1], 1 / 1.5)!;
    expect(internal[0]).toBeCloseTo(.4, 12);
    expect(refract(internal, [0, 0, 1], 1.5)![2]).toBeCloseTo(-.8, 12);
    expect(refract([.8, 0, -.6], [0, 0, 1], 1.5)).toBeNull();
  });
});

describe('coating transport', () => {
  it('reflects an overhead lamp into a downward-looking camera when the sample bisects the two directions', () => {
    const scene = clearScene();
    scene.settings = { ...scene.settings, sampleTiltDeg: 60, pitchDeg: 40, lampAzimuthDeg: 0,
      lampElevationDeg: 80, lampSizeDeg: 8, lampIntensity: 2, reflectionOnly: true };
    scene.optics.front.outside = rgbTable([.5, .5, .5], [0, 0, 0]);
    expect(createAppearanceSampler(scene, 100, 100)(50, 50)).toEqual([1, 1, 1]);
    scene.settings.sampleTiltDeg = 45;
    expect(createAppearanceSampler(scene, 100, 100)(50, 50)).toEqual([.006, .006, .006]);
  });

  it('selects the visible entrance face when the camera orbits to the back', () => {
    const scene = clearScene();
    expect(pickAppearanceFace(scene, 100, 100, 50, 50)).toBe('front');
    scene.settings.yawDeg = 180;
    expect(pickAppearanceFace(scene, 100, 100, 50, 50)).toBe('back');
  });

  it('uses the integrated plate paths once and isolates the returned beam in reflection view', () => {
    const scene = clearScene();
    const first = rgbTable([.125, .25, .375], [.375, .25, .125]);
    const paths = { ...first, primary: new Float32Array(273), exits: [first.transmission, first.reflection],
      counts: new Uint8Array(91).fill(2) };
    scene.optics.plate = { front: paths, back: paths };
    const sampleCenter = () => createAppearanceSampler(scene, 100, 100)(50, 50);
    expect(sampleCenter()).toEqual([.006, .006, .006]);
    scene.settings.reflectionOnly = true;
    const reflected = sampleCenter();
    expect(reflected[0]).toBeCloseTo(.012 * .125, 12);
    expect(reflected[1]).toBeCloseTo(.012 * .25, 12);
    expect(reflected[2]).toBeCloseTo(.012 * .375, 12);
  });

  it.each(['flat', 'b6'] as const)('ends both transmitted and reflected paths at a blackened %s rear face', shape => {
    const scene = clearScene();
    scene.settings.shape = shape;
    const face = rgbTable([.125, .25, .375], [.875, .75, .625]);
    scene.optics.front.outside = face;
    if (shape === 'flat') {
      const paths = { ...face, primary: face.reflection, exits: [face.transmission, face.reflection],
        counts: new Uint8Array(91).fill(2) };
      scene.optics.plate = { front: paths, back: paths };
    }
    const center = () => createAppearanceSampler(scene, 100, 100)(50, 50);
    const primary = [.012 * .125, .012 * .25, .012 * .375];
    expect(center()[0]).toBeGreaterThan(primary[0]!);
    scene.blackenedFaces = new Set(['back']);
    expect(center()).toEqual(primary);
    scene.settings.reflectionOnly = true;
    expect(center()).toEqual(primary);
    scene.settings.yawDeg = 180;
    expect(center()).toEqual([0, 0, 0]);
  });

  it('attenuates the transmitted image with the actual distance inside the solid', () => {
    const scene = clearScene();
    scene.settings.shape = 'b6';
    const perMm = [.9, .8, .7];
    const k = perMm.map(power => -Math.log(power) * 550 / (4 * Math.PI * 1e6));
    scene.optics.bulkTransmission = tabulateBulkTransmission([550, 550, 550], k, v => [v[0]!, v[1]!, v[2]!]);
    const result = createAppearanceSampler(scene, 100, 100)(50, 50);
    expect(result[0]).toBeCloseTo(.012 * .9 ** 6, 6);
    expect(result[1]).toBeCloseTo(.012 * .8 ** 6, 6);
    expect(result[2]).toBeCloseTo(.012 * .7 ** 6, 6);
  });
});
