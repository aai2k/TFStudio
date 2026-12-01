import { expect, it } from 'vitest';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { parseSpectrumTable } from '../../../../utils/io/spectrumTable.js';
import { ellipsometryColumnCurves, ellipsometryFileConditions } from './importedCurves.js';
import { calculatedDocument } from './model.js';

it.each([['azzam', [60, 70]], ['reversed', [300, 290]]] as const)(
    'round-trips the %s convention in a calculated ellipsometry CSV', (deltaConvention, delta) => {
        const csv = calculatedDocument(makeDefaultDesign(), { thetaDeg: 60, side: 'back', deltaConvention },
            { x: [500, 600], psi: [42, 43], delta: [...delta] });
        const parsed = parseSpectrumTable(csv.text);
        expect(parsed.ok).toBe(true);
        const stated = ellipsometryFileConditions(parsed);
        expect(stated).toMatchObject({ aoi: 60, side: 'back', deltaConvention });
        const curves = ellipsometryColumnCurves(parsed, { fileName: csv.fileName, xUnit: stated.xUnit,
            side: stated.side ?? 'front', aoi: stated.aoi ?? 0, deltaConvention: stated.deltaConvention ?? 'azzam' });
        expect(curves.find(curve => curve?.quantity === 'DEL')).toMatchObject({ aoi: 60, side: 'back', deltaConvention, y: delta });
    });
