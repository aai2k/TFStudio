import { describe, expect, it } from 'vitest';
import { parseSpectrumTable } from './tableParser.ts';
import { readSpectrumText, tableCurves } from '../../../components/windows/dataExchange/spectrumExchange/importedCurves.js';
import { ellipsometryColumnCurves } from '../../../components/windows/dataExchange/measuredEllipsometry/importedCurves.js';
import { looksLikeCosDelta } from '../../../components/windows/dataExchange/measuredEllipsometry/model.js';

describe('instrument table import', () => {
    it.each([
        ['# Filter 1550 nm\nWavelength (µm),Sample %T', 'um'],
        ['Wavelength (µm),Sample 1550 nm %T', 'um'],
        ['# Filter 1550 nm\nWave,Sample\n[µm],[%]', 'um'],
        ['# Filter 1550 nm\n[µm],%R', 'um'],
        ['# Wavelength unit: nm\nWave,Sample', 'nm'],
        ['# Wavelength unit: nm\n# Sample: 1.55 µm, run 3', 'nm'],
    ])('reads the wavelength unit from the axis before the rest of the header: %s', (header, unit) => {
        const table = parseSpectrumTable(`${header}\n1.549,18\n1.55,86\n1.551,21`);
        expect(table).toMatchObject({ xUnit: unit, columns: [{ xUnit: unit }] });
    });

    it.each([
        ['Wavelength (nm),T%\n# Filter 1.55 µm, transmission\n1549,18\n1550,86', 'nm', 'T'],
        ['# Wavelength (µm),%R\n# Filter 1550 nm, transmission\n1.549,18\n1.55,86', 'um', 'R'],
        ['Wave,R\n[µm],[%]\n# Filter 1550 nm, transmission\n1.549,18\n1.55,86', 'um', 'R'],
    ])('keeps the axis and quantity above a sample comment: %s', (csv, xUnit, quantity) => {
        const { table } = readSpectrumText(csv);
        expect(table).toMatchObject({ xUnit, columns: [{ xUnit, quantity, isPercent: true }] });
    });

    it('groups WVASE wavelength rows by angle and refuses an angle-only table', () => {
        const table = parseSpectrumTable('nm\t\tPsi\tDelta\n500\t60\t20\t160\n500\t70\t30\t170\n600\t60\t21\t161\n600\t70\t31\t171');
        expect(table.aois).toEqual([60, 70]);
        expect(table.columns.map(({ aoi, x, values }) => [aoi, x, values])).toEqual([
            [60, [500, 600], [20, 21]], [70, [500, 600], [30, 31]],
            [60, [500, 600], [160, 161]], [70, [500, 600], [170, 171]],
        ]);
        expect(parseSpectrumTable('Angle of Incidence,Psi,Delta\n60,20,160\n70,30,170').ok).toBe(false);
    });

    it('keeps the SENTECH angle and distinguishes degree Delta from ADAP cosine Delta', () => {
        const sentech = parseSpectrumTable('; WAVELENGTH 70.06000 70.06000\n500 20 160\n600 21 161');
        expect(sentech.aois).toEqual([70.06]);
        const adap = parseSpectrumTable('SE PSI DELTA\nAOI\t75.7\nSE 500 1 -0.25\nSE 600 1 0.25');
        const degree = parseSpectrumTable('Wavelength (nm)\tPsi (70°)\tDelta (70°)\n500\t20\t-0.25\n600\t21\t0.25');
        const conditions = { fileName: 'ellipsometry.txt', xUnit: 'nm', aoi: 70, side: 'front', deltaConvention: 'azzam' };
        const curves = ellipsometryColumnCurves(adap, conditions);
        expect(curves[0]?.y).toEqual([45, 45]);
        expect(looksLikeCosDelta(curves[1])).toBe(true);
        expect(looksLikeCosDelta(ellipsometryColumnCurves(degree, conditions)[1])).toBe(false);
    });

    it('reads small percentages from the data cells only in their own column', () => {
        const table = parseSpectrumTable('Wavelength (nm),T,R\n500,0.01%,0.8\n510,0.02 %,0.7');
        const curves = tableCurves(table, { fileName: 'low.csv', xUnit: 'nm', aoi: 0, pol: 'avg' });
        expect(curves[0]).toMatchObject({ yWasPercent: true, y: [0.0001, 0.0002] });
        expect(curves[1]).toMatchObject({ yWasPercent: false, y: [0.8, 0.7] });
    });

    it('leaves declared counts raw and imports the calibrated reflectance only', () => {
        const text = 'Wave;Sample;Reflectance\n[nm];[counts];[%]\n500;805;2.5\n600;825;3.5';
        const raw = parseSpectrumTable(text);
        expect(raw.columns[0]).toMatchObject({ rawCounts: true, values: [805, 825], quantity: null, isPercent: false });
        const { table } = readSpectrumText(text);
        expect(table?.columns.map(column => column.name)).toEqual(['Reflectance']);
        expect(readSpectrumText('Wave;Sample\n[nm];[counts]\n500;805\n600;825')).toEqual({ error: 'parse' });
    });
});
