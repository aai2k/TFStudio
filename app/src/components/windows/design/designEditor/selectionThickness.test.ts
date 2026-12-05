import { expect, it } from 'vitest';
import { editSelectedThicknesses, layerRangeText, parseLayerRange } from './layerRange.js';

const layers = [1.1, 2.2, 3.3, 4.4].map((thickness, i) => ({
    id: String(i), thickness, locked: i === 1, material: 'SiO2',
}));
const ids = new Set(['0', '1', '3']);
it.each([
    ['multiply', 2, [2.2, 2.2, 3.3, 8.8]],
    ['offset', -1, [1.1 - 1, 2.2, 3.3, 4.4 - 1]],
    ['set', 5, [5, 2.2, 3.3, 5]],
    ['round', 1, [1, 2.2, 3.3, 4]],
] as const)('applies %s to the unlocked selection and mirrors the result', (op, value, expected) => {
    const result = editSelectedThicknesses({ surfaceMode: 'symmetric', frontLayers: layers }, 'front', ids, op, value)!;
    expect(result.frontLayers!.map(x => x.thickness)).toEqual(expected);
    expect(result.backLayers!.map(x => x.thickness)).toEqual([...expected].reverse());
    expect(result.frontLayers![1]).toBe(layers[1]);
});
it('refuses numeric overflow and an operation that would change no layer', () => {
    expect(editSelectedThicknesses({ backLayers: layers }, 'back', ids, 'multiply', Number.MAX_VALUE)).toBeNull();
    expect(editSelectedThicknesses({ backLayers: layers }, 'back', ids, 'offset', -2)).toBeNull();
    expect(editSelectedThicknesses({ backLayers: layers }, 'back', ids, 'multiply', 1)).toBeNull();
});

it('uses the displayed numbering for mixed layer ranges and rejects an invalid whole edit', () => {
    const reversed = [...layers].reverse();
    const text = layerRangeText(reversed, ids);
    expect(text).toBe('1, 3-4');
    expect(parseLayerRange(text, reversed)).toEqual(ids);
    for (const invalid of ['1-5', '1,0', '2-1', '1-2,', '2.5']) expect(parseLayerRange(invalid, reversed)).toBeNull();
});
