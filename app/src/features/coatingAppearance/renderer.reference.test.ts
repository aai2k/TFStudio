import { describe, expect, it } from 'vitest';
import reference from './mitsuba-reference.json';
import type { AppearanceOptics } from './optics';
import { createAppearanceSampler, defaultAppearanceSettings, type AppearanceScene } from './renderer';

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
});
