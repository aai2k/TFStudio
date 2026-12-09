import { expect, it } from 'vitest';
import { markRowEdges, sampleRow, smoothRowEdges, type Sampler } from './imageSampling.js';

it('averages subpixel coverage in linear light only on the two sides of an edge', () => {
  const image = { width: 3, height: 1, data: new Uint8ClampedArray(12) } as ImageData;
  let rays = 0;
  const sample: Sampler = x => { rays++; return x < 1.375 ? [0, 0, 0] : [1, 1, 1]; };
  const mask = new Uint8Array(3);
  sampleRow(image, 0, [1, 1], sample, 0);
  markRowEdges(image, mask, 0);
  expect([...mask]).toEqual([1, 1, 0]);
  smoothRowEdges(image, mask, 0, sample, { exposure: 0, samples: 8 });
  const partial = Math.round(255 * (1.055 * (5 / 8) ** (1 / 2.4) - .055));
  expect([...image.data]).toEqual([0, 0, 0, 255, partial, partial, partial, 255, 255, 255, 255, 255]);
  expect(rays).toBe(3 + 2 * 8);
});
