import { describe, expect, it } from 'vitest';
import { createEnvironment } from './environment.js';
import { sampleRadianceMap } from './environmentMaps.js';
import { decodeRadiancePanorama, importPanorama, packSrgbPanorama } from './panoramaImport.js';
import { rotationAbout } from './orbit.js';
import { createAppearanceSampler, defaultAppearanceSettings, type AppearanceScene } from './renderer.js';
import { unit } from './rays.js';

function hdr(resolution: string, pixels: number[], format = '32-bit_rle_rgbe') {
  const header = new TextEncoder().encode(`#?RADIANCE\r\nFORMAT=${format}\r\n\r\n${resolution}\r\n`);
  const bytes = new Uint8Array(header.length + pixels.length);
  bytes.set(header);
  bytes.set(pixels, header.length);
  return bytes;
}

describe('panorama import', () => {
  it('decodes Radiance channel RLE and preserves values above white', () => {
    const scanline = [2, 2, 0, 8, 136, 128, 136, 64, 136, 32, 136, 130];
    const map = decodeRadiancePanorama(hdr('-Y 4 +X 8', [...scanline, ...scanline, ...scanline, ...scanline]));
    expect(sampleRadianceMap(map, .5, .5)).toEqual([128.5 / 64, 64.5 / 64, 32.5 / 64]);
  });

  it('accepts flat and legacy repeat data and applies the declared axis order', () => {
    const red = [128, 0, 0, 129], blue = [0, 0, 128, 129], black = [0, 0, 0, 0];
    // Columns from right to left, each from bottom to top.
    const map = decodeRadiancePanorama(hdr('-X 4 +Y 2', [...blue, 1, 1, 1, 1, ...black, ...black,
      ...black, ...black, ...black, ...red]));
    expect(sampleRadianceMap(map, .125, .25)[0]).toBeGreaterThan(1);
    expect(sampleRadianceMap(map, .125, .75)).toEqual([0, 0, 0]);
    expect(sampleRadianceMap(map, .875, .75)[2]).toBeGreaterThan(1);
  });

  it('applies one exposure to extremely bright pixels', () => {
    const map = decodeRadiancePanorama(hdr('-Y 1 +X 2', [255, 255, 255, 151, 255, 255, 255, 150]));
    expect(sampleRadianceMap(map, .25, .5)).toEqual([65408, 65408, 65408]);
    expect(sampleRadianceMap(map, .75, .5)).toEqual([32704, 32704, 32704]);
  });

  it('rejects invalid dimensions, unsupported color data and broken scanlines', async () => {
    expect(() => decodeRadiancePanorama(hdr('-Y 1 +X 3', []))).toThrow('panoramaAspect');
    expect(() => decodeRadiancePanorama(hdr('-Y 4096 +X 8192', []))).toThrow('panoramaDimensions');
    expect(() => decodeRadiancePanorama(hdr('-Y 1 +X 2', [], '32-bit_rle_xyze'))).toThrow('panoramaFormat');
    expect(() => decodeRadiancePanorama(hdr('-Y 4 +X 8', [2, 2, 0, 8, 137, 0]))).toThrow('panoramaReadError');
    expect(() => decodeRadiancePanorama(hdr('-Y 1 +X 2', [1, 1, 1, 1]))).toThrow('panoramaReadError');
    await expect(importPanorama({ size: 41 * 1024 * 1024, name: 'large.hdr' } as File)).rejects.toThrow('panoramaSize');
  });

  it('converts tagged display pixels to linear light before filtering', () => {
    const map = packSrgbPanorama({
      width: 2, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255, 255, 0, 0, 0]), colorSpace: 'srgb',
    });
    expect(sampleRadianceMap(map, .25, .5)[0]).toBeCloseTo(.21586, 3);
    expect(sampleRadianceMap(map, .5, .5)[0]).toBeCloseTo(.21586 / 2, 3);
    expect(sampleRadianceMap(map, 0, .5)).toEqual(sampleRadianceMap(map, 1, .5));
  });
});

const view = { ...defaultAppearanceSettings, sampleTiltDeg: 0, yawDeg: 0, pitchDeg: 0, lampIntensity: 0 };
const room = { ...view, surround: 'customRoom', roomColors: { walls: '#ff0000', floor: '#00ff00', ceiling: '#0000ff' } } as const;
const origin = [0, 0, 0] as const;

function optics(reflectance: number, transmittance: number): AppearanceScene['optics'] {
  const table = { reflection: new Float32Array(91 * 3).fill(reflectance),
    transmission: new Float32Array(91 * 3).fill(transmittance) };
  const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
  return { front: face, back: face, bare: face, extra: [] };
}

describe('surround radiance', () => {
  it('uses the wall, floor and ceiling according to world direction and ray origin', () => {
    const radiance = createEnvironment(room, [...origin], 1);
    expect(radiance([...origin], [1, 0, 0])).toEqual([1, 0, 0]);
    expect(radiance([...origin], [0, -1, 0])).toEqual([0, 1, 0]);
    expect(radiance([...origin], [0, 1, 0])).toEqual([0, 0, 1]);
    const direction = unit([0, .9, 1]);
    expect(radiance([...origin], direction)).toEqual([1, 0, 0]);
    expect(radiance([0, 1, 0], direction)).toEqual([0, 0, 1]);
    const tilted = createEnvironment({ ...room, sampleTiltDeg: 35 }, [...origin], 1);
    expect(tilted([...origin], rotationAbout('x', 35)([0, 1, 0]))).toEqual([0, 0, 1]);
  });

  it('uses the imported panorama for reflection, transmission and rays around the plate', () => {
    const row = [0, 0, 255, 255, 255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255];
    const environment = packSrgbPanorama({ width: 4, height: 2, data: new Uint8ClampedArray([...row, ...row]), colorSpace: 'srgb' });
    const settings = { ...view, surround: 'panorama', zoom: .5 } as const;
    const mirror = createAppearanceSampler({ settings, optics: optics(1, 0), environment }, 100, 100);
    const clear = createAppearanceSampler({ settings, optics: optics(0, 1), environment }, 100, 100);
    expect(mirror(50, 50)).toEqual([1, 0, 0]);
    expect(clear(50, 50)).toEqual([0, 0, 1]);
    expect(mirror(2, 50)).toEqual([0, 0, 1]);

    const background = { width: 1, height: 1, data: new Uint8ClampedArray([0, 255, 0, 255]), colorSpace: 'srgb' } as ImageData;
    const withCard = createAppearanceSampler({ settings, optics: optics(0, 1), environment, background }, 100, 100);
    expect(withCard(50, 50)).toEqual([0, 1, 0]);
    expect(withCard(2, 50)).toEqual([0, 0, 1]);
  });
});
