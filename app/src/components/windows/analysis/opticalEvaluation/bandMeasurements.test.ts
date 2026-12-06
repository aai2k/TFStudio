import { expect, it } from 'vitest';
import { crossingWidth, parseBand, parseLevels, sampledExtrema } from './bandMeasurements.js';

it('lists one point per plateau, skips gaps and leaves out one-sided endpoints', () => {
    const lambda = Array.from({ length: 10 }, (_, i) => 500 + i);
    const y = [0, 1, 1, 0.4, 0.2, 0.4, NaN, 0, 1, 1];
    expect(sampledExtrema(lambda, y, [500, 509])).toEqual([
        { nm: 501, value: 1, peak: true }, { nm: 504, value: 0.2, peak: false },
    ]);
    expect(sampledExtrema(lambda, y, [502, 507])).toHaveLength(1);
});

it('keeps strict band limits and decimal wavelengths entered by hand', () => {
    expect(parseBand(['500,15', '700.3'], [400, 800])).toEqual([500.15, 700.3]);
    expect(parseBand(['700', '500'], [400, 800])).toBeNull();
    expect(parseBand(['', '700'], [400, 800])).toBeNull();
    expect(parseBand(['399', '701'], [400, 800])).toBeNull();
    expect(parseBand(['0.5', '0.7'], [400, 800], 'um')).toEqual([500, 700]);
    expect(parseBand(['20000', '15000'], [400, 800], 'cm1')).toEqual([500, 1e7 / 15000]);
});

it('converts both crossings before measuring width in a reciprocal unit', () => {
    const crossing = { level: 0.5, value: 0.48, left: 500, right: 550, width: 50 };
    expect(crossingWidth(crossing, 'um')).toBeCloseTo(0.05, 12);
    expect(crossingWidth(crossing, 'cm1')).toBeCloseTo(1e7 / 500 - 1e7 / 550, 10);
    expect(crossingWidth({ ...crossing, left: null, width: null }, 'cm1')).toBeNull();
});

it('reads relative and absolute levels without silently clamping an entry', () => {
    expect(parseLevels('0.5, 0.1, 0.5', false)).toEqual([0.5, 0.1]);
    expect(parseLevels('0,05; 0,1', false)).toEqual([0.05, 0.1]);
    expect(parseLevels('0, 100', true)).toEqual([0, 100]);
    expect(parseLevels('0.5,', false)).toBeNull();
    expect(parseLevels('1.01', false)).toBeNull();
    expect(parseLevels('100.1', true)).toBeNull();
});
