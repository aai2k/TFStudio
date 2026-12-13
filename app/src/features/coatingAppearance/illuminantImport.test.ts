import { describe, expect, it } from 'vitest';
import { illuminantSPD } from '../../utils/physics/colorimetry/tables.js';
import { appearanceColorimetry, INVALID_ILLUMINANT_WHITE } from './optics.js';
import { parseIlluminantFile } from './illuminantImport.js';
import { appearanceWavelengths, type StandardIlluminant } from './illuminants.js';

describe('Appearance illuminant files', () => {
    it.each([
        'wavelength (nm),relative SPD\n780,5e1\n380,1e2',
        '# Lamp spectrum\nwavelength_um\tSPD\n0.78\t0.5\n0.38\t1.0',
        'Wavelength [µm];SPD\n0,78;0,5\n0,38;1,0',
        '// Lamp spectrum\nlambda (µm) SPD\n0.780 0.500\n0.380 1.000',
        '780 0.5\n380 1.0',
    ])('resolves and interpolates a relative power table (%s)', text => {
        const source = parseIlluminantFile(text, 'lamp.dat');
        expect(source.name).toBe('lamp.dat');
        expect(source.power).toHaveLength(81);
        expect(source.power[0]).toBe(1);
        expect(source.power[40]).toBe(.75);
        expect(source.power[80]).toBe(.5);
    });

    it.each([
        ['380,1\n500,2\n780,1,2', 'illuminantFileFormat'],
        ['380,1\n380,2\n780,1', 'illuminantFileFormat'],
        ['NaN,1\n380,2\n780,1', 'illuminantFileFormat'],
        ['380,1\n-780,1', 'illuminantFileFormat'],
        ['380,1\n500,NaN\n780,1', 'illuminantFilePower'],
        ['380,1\n780,Infinity', 'illuminantFilePower'],
        ['380,1\n780,1e309', 'illuminantFilePower'],
        ['380,-1\n780,1', 'illuminantFilePower'],
        ['380,0\n780,0', 'illuminantFilePower'],
        ['400,1\n780,1', 'illuminantFileRange'],
        ['380,1\n779,1', 'illuminantFileRange'],
        ['0.38,1\n0.78,1', 'illuminantFileRange'],
        ['Wavelength (Å),SPD\n3800,1\n7800,1', 'illuminantFileUnits'],
        ['Wavelength (eV);SPD\n1.5;2\n3.5;1', 'illuminantFileUnits'],
    ])('rejects invalid data (%s)', (text, code) => {
        expect(() => parseIlluminantFile(text, 'lamp.csv')).toThrow(code);
    });

    it('keeps a spectral line between grid nodes and preserves its centroid', () => {
        const { power } = parseIlluminantFile('380,0\n501,0\n502,1\n503,0\n780,0', 'line.csv');
        expect(power.filter(v => v > 0)).toHaveLength(2);
        expect(power[appearanceWavelengths.indexOf(500)]).toBe(1);
        expect(power[appearanceWavelengths.indexOf(505)]).toBeCloseTo(2 / 3, 12);
    });

    it.each(['1e-300', '1', '1e300'])('weights lines by their areas at scale %s, including uneven spacing', scale => {
        const { power } = parseIlluminantFile([
            '370,0', '501,0', '502,' + scale, '504,0', '609,0', '610,' + scale, '611,0', '795,0',
        ].join('\n'), 'lines.csv');
        const at = (nm: number) => power[appearanceWavelengths.indexOf(nm)]!;
        expect(at(500) + at(505)).toBeCloseTo(1.5 * at(610), 12);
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
