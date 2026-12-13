import { describe, expect, it } from 'vitest';
import reference from './mitsuba-reference.json';
import type { AppearanceOptics } from './optics';
import { createAppearanceSampler, defaultAppearanceSettings, type AppearanceScene } from './renderer';
import { createEnvironment } from './environment';
import { createLensIntersector } from './geometry';
import { tabulateBulkTransmission } from './bulkTransmission';
import { traceSurface } from './transport';
import { groundPower } from './groundGlass';

// The reference comes from Mitsuba's scalar RGB path tracer in
// tools/coating-appearance-reference.py. The film coordinates are pixel centers.
const width = 48, height = 36;
const settings = {
  ...defaultAppearanceSettings, shape: 'flat', diameterMm: 70, thicknessMm: 3,
  sampleTiltDeg: 0, zoom: 1, yawDeg: 36, pitchDeg: 12, rollDeg: 0, surround: 'dark', exposureEv: 0,
  lampAzimuthDeg: -33, lampElevationDeg: -14, lampSizeDeg: 8, lampIntensity: 2,
  reflectionOnly: false,
} satisfies AppearanceScene['settings'];

function optics(reflectance: number, transmittance: number): AppearanceOptics {
  const table = {
    reflection: new Float32Array(91 * 3).fill(reflectance),
    transmission: new Float32Array(91 * 3).fill(transmittance),
  };
  const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
  return { front: face, back: face, bare: face, extra: [] };
}

function checkMirror(scene: AppearanceScene, rows: string[], left = 0, top = 0) {
  const sample = createAppearanceSampler(scene, width, height);
  const levels: Record<string, number> = { '.': 0.012, o: 0.006, '#': 1.0 };
  for (const [j, row] of rows.entries()) {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === ' ') continue; // Outside the clear aperture of the reference spherical cap.
      const rgb = sample(i + left + 0.5, j + top + 0.5);
      for (const channel of rgb) {
        expect(channel, `pixel (${i + left}, ${j + top})`).toBeCloseTo(levels[row[i]!]!, 6);
      }
    }
  }
}

describe('Mitsuba 3.9.0 image reference', () => {
  it('uses the rim coating for an edge-on ray entering and leaving the cylinder', () => {
    const edge = { ...settings, yawDeg: 90, pitchDeg: 0, lampIntensity: 0 };
    const clear = optics(0, 1).front;
    const absorbing = optics(0, 0).front;
    const through = (inside: typeof clear.inside) => {
      const scene = { settings: edge, optics: optics(0, 0), faceOptics: { rim: { ...clear, inside } } };
      return createAppearanceSampler(scene, width, height)(width / 2, height / 2);
    };
    expect(through(clear.inside)[0]).toBeCloseTo(.012, 8);
    expect(through(absorbing.inside)).toEqual([0, 0, 0]);
  });

  it('reproduces the oblique plate silhouette and rectangular lamp reflection', () => {
    checkMirror({ settings, optics: optics(0.5, 0) }, reference.plate);
  });

  it('reflects the panel across the spherical B6 front surface', () => {
    checkMirror({ settings: { ...settings, shape: 'b6' }, optics: optics(0.5, 0) },
      reference.b6Interior, 17, 11);
  });

  it('reflects an overhead lamp when the plate and camera have independent orientations', () => {
    const overhead = { ...settings, sampleTiltDeg: 60, yawDeg: 0, pitchDeg: 40,
      lampAzimuthDeg: 0, lampElevationDeg: 80 };
    checkMirror({ settings: overhead, optics: optics(0.5, 0) }, reference.overhead);
  });

  it('includes the rear reflection of an uncoated n=1.5 plate at normal incidence', () => {
    const sample = createAppearanceSampler({
      settings: { ...settings, yawDeg: 0, pitchDeg: 0, lampAzimuthDeg: 0, lampElevationDeg: 0, reflectionOnly: true },
      optics: optics(0.04, 0.96),
    }, width, height);
    // The reference pixel averages 100,000 independently sampled paths.
    for (const channel of sample(width / 2, height / 2)) {
      expect(channel).toBeCloseTo(reference.glassReflection, 2);
    }
  });

  it('refracts a background image through the two plate faces', () => {
    // The card interpolates from blue to red in linear light. Red encodes the
    // hit position measured by Mitsuba in the card's local UV coordinates.
    const pixels = new Uint8ClampedArray([0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255]);
    const background = { width: 2, height: 2, data: pixels, colorSpace: 'srgb' } as ImageData;
    const sample = createAppearanceSampler({ settings, optics: optics(0, 1), background }, width, height);
    for (const probe of reference.transmittedU) {
      const [x, y, u] = probe as [number, number, number];
      const [red, green, blue] = sample(x + 0.5, y + 0.5);
      // Mitsuba offsets each spawned ray origin to avoid self-intersection.
      // 5e-5 UV corresponds to 8.75 micrometers on this 175 mm card.
      expect(red).toBeCloseTo(u, 4);
      expect(green).toBe(0);
      expect(blue).toBeCloseTo(1 - u, 4);
    }
  });
});

describe('Ground glass preview', () => {
  const headOn = { ...settings, yawDeg: 0, pitchDeg: 0, lampElevationDeg: 0, lampSizeDeg: 19 };
  function center(scene: AppearanceScene) {
    return createAppearanceSampler(scene, width, height)(width / 2, height / 2)[0];
  }

  it('broadens the front reflection and preserves its weight under constant light', () => {
    const scene = { settings: { ...headOn, lampAzimuthDeg: 20, reflectionOnly: true }, optics: optics(.04, 0) };
    const ground = { ...scene, groundFaces: new Set(['front']) };
    expect(center(ground)).toBeGreaterThan(center(scene) + .001);
    const uniform = { ...scene.settings, lampIntensity: 0 };
    expect(center({ ...ground, settings: uniform })).toBeCloseTo(center({ ...scene, settings: uniform }), 10);
  });

  it.each(['front', 'back'])('softens a transmitted light source at the %s face', face => {
    const scene = { settings: { ...headOn, lampAzimuthDeg: 180 }, optics: optics(0, 1) };
    const ground = { ...scene, groundFaces: new Set([face]) };
    expect(center(ground)).toBeLessThan(center(scene) * .5);
    const offAxis = [155, 160, 165, 195, 200, 205].map(lampAzimuthDeg => ({ ...scene.settings, lampAzimuthDeg }));
    const gathered = (s: AppearanceScene) => offAxis.reduce((sum, settings) => sum + center({ ...s, settings }), 0);
    expect(gathered(ground)).toBeGreaterThan(gathered(scene) + .05);
  });

  it('softens a rear reflection seen through a polished front', () => {
    const scene = { settings: { ...headOn, lampAzimuthDeg: 0, reflectionOnly: true }, optics: optics(.04, .96) };
    const frontOnly = center({ ...scene, optics: optics(.04, 0) });
    const ground = center({ ...scene, groundFaces: new Set(['back']) });
    expect(ground).toBeGreaterThan(frontOnly);
    expect(ground).toBeLessThan(frontOnly + (center(scene) - frontOnly) * .5);
  });

  it.each(['front', 'back'])('suppresses sharp image detail with only the %s face ground', face => {
    const data = new Uint8ClampedArray(128 * 64 * 4);
    for (let i = 0; i < data.length; i += 4) {
      const tone = Math.floor((i / 4 % 128) / 4) % 2 ? 255 : 0;
      data.set([tone, tone, tone, 255], i);
    }
    const background = { width: 128, height: 64, data, colorSpace: 'srgb' } as ImageData;
    const scene = { settings: { ...headOn, lampIntensity: 0 }, optics: optics(.04, .96), background };
    const contrast = (input: AppearanceScene) => {
      const sample = createAppearanceSampler(input, width, height);
      const stripe = Array.from({ length: 19 }, (_, i) => sample(15 + i, height / 2)[0]);
      return Math.max(...stripe) - Math.min(...stripe);
    };
    expect(contrast(scene)).toBeGreaterThan(.8);
    expect(contrast({ ...scene, groundFaces: new Set([face]) })).toBeLessThan(contrast(scene) * .15);
  });

  it('keeps the first return from a small panel finite and continuous as it moves', () => {
    const groundFaces = new Set(['front']);
    const fixture = { ...headOn, lampSizeDeg: 4, reflectionOnly: true };
    const optical = optics(.04, 0);
    const baseline = center({ groundFaces, settings: { ...fixture, lampIntensity: 0 }, optics: optical });
    const levels = Array.from({ length: 21 }, (_, i) => center({
      groundFaces, settings: { ...fixture, lampAzimuthDeg: i / 2 }, optics: optical,
    }) - baseline);
    const peak = Math.max(...levels);
    expect(Math.min(...levels)).toBeGreaterThan(0);
    expect(peak).toBeLessThan(.001);
    for (let i = 1; i < levels.length; i++) expect(Math.abs(levels[i]! - levels[i - 1]!)).toBeLessThan(peak * .2);
  });

  it('keeps the visible grain attached to the part across viewport resolutions', () => {
    const scene = {
      settings: { ...headOn, lampAzimuthDeg: 25, reflectionOnly: true },
      optics: optics(.04, 0), groundFaces: new Set(['front']),
    };
    const small = createAppearanceSampler(scene, width, height);
    const large = createAppearanceSampler(scene, 2 * width, 2 * height);
    const patch = Array.from({ length: 10 }, (_, i) => {
      const x = width / 2 + i / 20, y = height / 2;
      const value = small(x, y)[0];
      expect(large(2 * x, 2 * y)[0]).toBeCloseTo(value, 9);
      return value;
    });
    expect(Math.max(...patch) - Math.min(...patch)).toBeGreaterThan(.0001);
  });

  it('averages power over projected solid angle and preserves interface loss', () => {
    const reflection = Float32Array.from({ length: 273 }, (_, i) => Math.floor(i / 3) / 90);
    const transmission = Float32Array.from(reflection, r => .75 * (1 - r));
    const power = groundPower({ reflection, transmission });
    for (const channel of [0, 1, 2] as const) {
      expect(power.reflection[channel]).toBeCloseTo(.5, 6);
      expect(power.transmission[channel]).toBeCloseTo(.375, 6);
    }
  });

  it('keeps the rear lamp behind an opaque card on a diffuse path', () => {
    const background = { width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255]),
      colorSpace: 'srgb' } as ImageData;
    const lamp = createEnvironment({ ...headOn, lampAzimuthDeg: 180 }, [0, 0, 0], 1, null, background);
    expect(lamp([0, 0, 0], [0, 0, -1], true)).toEqual([0, 0, 0]);
  });

  it('preserves matched-index detail and respects the body optical losses', () => {
    const intersect = createLensIntersector(headOn);
    const direction = [0, 0, -1] as const;
    const hit = intersect([0, 0, 10], [...direction], 1e-8)!;
    const bare = optics(.04, .96).bare;
    const matched = { ...optics(0, 1).bare, substrateIor: 1 };
    const ctx = { intersect, epsilon: 1e-8, reflectionOnly: false, groundFaces: new Set(['front']),
      radiance: (_origin: unknown, ray: number[]): [number, number, number] => [Math.abs(ray[2]!), 1, 1] };
    expect(traceSurface({ ...ctx, coating: () => matched }, [...direction], hit)).toEqual([1, 1, 1]);
    const black = optics(0, 0).bare;
    expect(traceSurface({ ...ctx, coating: () => black }, [...direction], hit)).toEqual([0, 0, 0]);

    const uniform = { ...ctx, coating: () => bare, radiance: (): [number, number, number] => [1, 1, 1] };
    const clear = traceSurface(uniform, [...direction], hit);
    const bulkTransmission = tabulateBulkTransmission([550], [.01], ([power]) => [power!, power!, power!]);
    const absorbing = traceSurface({ ...uniform, bulkTransmission }, [...direction], hit);
    for (const channel of [0, 1, 2] as const) {
      expect(clear[channel]).toBeLessThanOrEqual(1);
      expect(absorbing[channel]).toBeCloseTo(.04, 6);
      expect(absorbing[channel]).toBeLessThan(clear[channel]);
    }
  });
});
