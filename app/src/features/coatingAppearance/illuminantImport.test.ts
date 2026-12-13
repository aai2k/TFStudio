import { describe, expect, it } from 'vitest';
import { illuminantSPD } from '../../utils/physics/colorimetry/tables.js';
import { appearanceColorimetry, INVALID_ILLUMINANT_WHITE } from './optics.js';
import { emptyTable } from '../../components/windows/dataExchange/curveEditor/curveTable.js';
import { tableFromText } from '../../components/windows/dataExchange/curveEditor/tableText.js';
import { illuminantFromTable } from './illuminantImport.js';
import { appearanceWavelengths, appearanceSource, type StandardIlluminant } from './illuminants.js';

function parseIlluminantFile(text: string, name: string) {
    const read = tableFromText(text, emptyTable('weight'), name);
    if (!read.table) throw new Error('Missing spectrum table');
    return illuminantFromTable(read.table);
}

describe('Appearance illuminant files', () => {
    it('resolves the CIE FL11 lines between the former 5 nm samples', () => {
        const lamp = appearanceSource('FL11');
        if (typeof lamp !== 'function') throw new Error('Expected the FL11 power table');
        expect(lamp(436)).toBeCloseTo(150.8507165, 6);
        expect(lamp(546)).toBeCloseTo(109.3171858, 6);
    });

    it.each([
        'wavelength (nm),relative SPD\n780,5e1\n380,1e2',
        '# Lamp spectrum\nwavelength_um\tSPD\n0.78\t0.5\n0.38\t1.0',
        'Wavelength [µm];SPD\n0,78;0,5\n0,38;1,0',
        '// Lamp spectrum\nlambda (µm) SPD\n0.780 0.500\n0.380 1.000',
        '780 0.5\n380 1.0',
        '0.38,1\n0.78,0.5',
        'Wavelength (nm),power,other\n380,1,7\n780,0.5,8',
    ])('resolves and interpolates a relative power table (%s)', text => {
        const source = parseIlluminantFile(text, 'lamp.dat');
        expect(source.name).toBe('lamp.dat');
        expect(source.power).toHaveLength(401);
        expect(source.power[0]).toBe(1);
        expect(source.power[200]).toBe(.75);
        expect(source.power[400]).toBe(.5);
    });

    it('uses the editor unit for the grid and preserves the original, unnormalized points', () => {
        const lamp = parseIlluminantFile('Energy (eV);Power\n1.5;2\n3.5;1', 'lamp.csv');
        expect(lamp.table.rows).toEqual([[1.5, 2], [3.5, 1]]);
        expect(lamp.table.xUnit).toBe('eV');
        expect(lamp.power.at(-1)).toBe(1);
        expect(lamp.power[0]).toBeLessThan(1);
    });

    it.each([
        { rows: [[380, 1], [380, 2], [780, 1]], code: 'illuminantFileFormat' },
        { rows: [[NaN, 1], [380, 2], [780, 1]], code: 'illuminantFileFormat' },
        { rows: [[380, 1], [-780, 1]], code: 'illuminantFileFormat' },
        { rows: [[380, 1], [500, NaN], [780, 1]], code: 'illuminantFileFormat' },
        { rows: [[380, 1], [780, Infinity]], code: 'illuminantFileFormat' },
        { rows: [[380, -1], [780, 1]], code: 'illuminantFilePower' },
        { rows: [[380, 0], [780, 0]], code: 'illuminantFilePower' },
        { rows: [[400, 1], [780, 1]], code: 'illuminantFileRange' },
        { rows: [[380, 1], [779, 1]], code: 'illuminantFileRange' },
    ])('validates edited data on Apply ($rows)', ({ rows, code }) => {
        const table = { ...emptyTable('weight'), rows, source: 'lamp.csv' };
        expect(() => illuminantFromTable(table)).toThrow(code);
    });

    it('keeps a spectral line between grid nodes and preserves its centroid', () => {
        const { power } = parseIlluminantFile('380,0\n502.2,0\n502.4,1\n502.6,0\n780,0', 'line.csv');
        expect(power.filter(v => v > 0)).toHaveLength(2);
        expect(power[appearanceWavelengths.indexOf(502)]).toBe(1);
        expect(power[appearanceWavelengths.indexOf(503)]).toBeCloseTo(2 / 3, 12);
    });

    it.each(['1e-300', '1', '1e300'])('weights lines by their areas at scale %s, including uneven spacing', scale => {
        const { power } = parseIlluminantFile([
            '370,0', '501,0', '502,' + scale, '504,0', '609,0', '610,' + scale, '611,0', '795,0',
        ].join('\n'), 'lines.csv');
        const at = (nm: number) => power[appearanceWavelengths.indexOf(nm)]!;
        expect(at(502) + at(503)).toBeCloseTo(1.5 * at(610), 12);
        expect(at(610)).toBe(1);
    });

    it('keeps a flat spectrum flat at the edges and ignores out-of-band lines', () => {
        const text = '370,1e15\n380,1\n381,1\n643.5,1\n779,1\n780,1\n790,1e15';
        const { power } = parseIlluminantFile(text, 'constant.csv');
        power.forEach(v => expect(v).toBeCloseTo(1, 12));
    });

    it.each(['2', '10'] as const)('uses the same colorimetry as a built-in spectrum for the %s° observer', observer => {
        const sample = appearanceWavelengths.map(nm => .25 + .5 * Math.exp(-((nm - 565) ** 2) / 2100));
        const text = appearanceWavelengths.map(nm => [nm, 1e240 * illuminantSPD('D50', nm)].join(',')).join('\n');
        const source = parseIlluminantFile(text, 'D50.csv');
        const color = appearanceColorimetry(source, observer);
        color(sample).forEach((value, i) => expect(value).toBeCloseTo(appearanceColorimetry('D50', observer)(sample)[i]!, 12));
        color(sample.map(() => .5)).forEach(value => expect(value).toBeCloseTo(.5, 12));
    });

    it('rejects a selected source without a visible white', () => {
        const source = { name: 'dark', power: appearanceWavelengths.map(() => 0) };
        expect(() => appearanceColorimetry(source, '2')).toThrow(INVALID_ILLUMINANT_WHITE);
    });
});

it('distinguishes the CIE sources for a selective coating and adapts neutrals under both observers', () => {
    const sources: StandardIlluminant[] = ['D50', 'D65', 'A', 'E', 'FL2', 'FL7', 'FL11', 'LED-B1', 'LED-B3', 'LED-B5'];
    const selective = appearanceWavelengths.map(nm => .3 + .3 * Math.exp(-((nm - 450) ** 2) / 850));
    const neutral = appearanceWavelengths.map(() => .5);
    for (const observer of ['2', '10'] as const) {
        const colors = sources.map(source => {
            const color = appearanceColorimetry(source, observer);
            color(neutral).forEach(value => expect(value).toBeCloseTo(.5, 12));
            return color(selective).map(value => value.toFixed(5)).join(',');
        });
        expect(new Set(colors).size).toBe(sources.length);
    }
});
