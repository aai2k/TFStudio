import { expect, it } from 'vitest';
import { encodeAppearancePixel, markRowEdges, sampleHighRow, sampleRow, smoothRowEdges, type Sampler } from './imageSampling.js';

it('averages subpixel coverage in linear light only on the two sides of an edge', () => {
  const image = { width: 3, height: 1, data: new Uint8ClampedArray(12) } as ImageData;
  let rays = 0;
  const sample: Sampler = x => { rays++; return x < 1.375 ? [0, 0, 0] : [1, 1, 1]; };
  const mask = new Uint8Array(3);
  sampleRow(image, 0, [1, 1], sample, 0);
  markRowEdges(image, mask, 0);
  expect([...mask]).toEqual([1, 1, 0]);
  smoothRowEdges(image, mask, 0, sample, 0);
  const partial = Math.round(255 * (1.055 * (3 / 4) ** (1 / 2.4) - .055));
  expect([...image.data]).toEqual([0, 0, 0, 255, partial, partial, partial, 255, 255, 255, 255, 255]);
  expect(rays).toBe(3 + 2 * 4);
});

it('resolves a thin reflection inside a pixel even when all pixel centers miss it', () => {
  const image = { width: 3, height: 1, data: new Uint8ClampedArray(12) } as ImageData;
  const sample: Sampler = x => x >= 1.0625 && x < 1.1875 ? [1, 1, 1] : [0, 0, 0];
  sampleRow(image, 0, [1, 1], sample, 0);
  const mask = new Uint8Array(3);
  markRowEdges(image, mask, 0);
  expect([...mask]).toEqual([0, 0, 0]);
  sampleHighRow(image, 0, [1, 2], sample, 0);
  const highlight = encodeAppearancePixel([.125, .125, .125], 0);
  expect([...image.data]).toEqual([0, 0, 0, 255, ...highlight, 255, 0, 0, 0, 255]);
});
