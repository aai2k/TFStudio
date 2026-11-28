import { describe, expect, it } from 'vitest';
import { buildJcampDx } from './jcampDx.ts';
import { makeMeasuredCurve } from './spectrumTable.ts';
import { jcampCurves, readSpectrumText } from '../../components/windows/dataExchange/spectrumExchange/importedCurves.ts';
import { measuredExportDocument } from '../../components/windows/dataExchange/spectrumExchange/model.ts';

describe('JCAMP-DX measurement conditions', () => {
    const spectrum = { title: 'Sample', quantity: 'R', x: [450, 550, 650], y: [0.04, 0.05, 0.06] };

    it('reopens each measured LINK block with its own conditions', () => {
        const curves = [
            makeMeasuredCurve({ ...spectrum, aoi: 35, pol: 's' }),
            makeMeasuredCurve({ ...spectrum, quantity: 'T', aoi: 0, pol: 'p' }),
            makeMeasuredCurve({ ...spectrum, aoi: 42.12345678901234, pol: 'avg' }),
            makeMeasuredCurve(spectrum),
        ];
        const { text } = measuredExportDocument({ name: 'Sample', measuredCurves: curves }, 'jcamp');
        expect(text).toContain('##DATA TYPE=LINK\r\n##BLOCKS=4');
        expect(text).toContain('##$TFSTUDIO AOI DEG=3.5E+01');
        const { jcamp } = readSpectrumText(text);
        expect(jcamp).toBeDefined();
        const reopened = jcampCurves(jcamp!, 'sample.dx', { aoi: 15, pol: 's' });
        expect(reopened.map(({ aoi, pol, quantity, x, y }) => [aoi, pol, quantity, x, y])).toEqual([
            [35, 's', 'R', spectrum.x, spectrum.y],
            [0, 'p', 'T', spectrum.x, spectrum.y],
            [42.12345678901234, 'avg', 'R', spectrum.x, spectrum.y],
            [15, 's', 'R', spectrum.x, spectrum.y],
        ]);
    });

    it('keeps the original default bytes and falls back for invalid private labels', () => {
        const original = buildJcampDx([spectrum]);
        expect(buildJcampDx([{ ...spectrum, aoi: 0, pol: 'avg' }])).toBe(original);
        expect(original).not.toContain('##$');
        const text = original.replace('##XYDATA', '##$TFSTUDIO AOI DEG=90\r\n##$TFSTUDIO POLARIZATION=c\r\n##XYDATA');
        const { jcamp } = readSpectrumText(text);
        expect(jcamp).toBeDefined();
        expect(jcampCurves(jcamp!, 'sample.dx', { aoi: 12, pol: 'p' })[0]).toMatchObject({ aoi: 12, pol: 'p' });
    });
});
