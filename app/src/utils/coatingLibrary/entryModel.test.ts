import { expect, it } from 'vitest';
import { designRangeCoverage } from '../materials/materialRange.js';
import { BUILTIN_COATINGS } from './builtin/index.js';
import { entryDesign, entrySpectrumRequest, makeCoatingEntry, requestedPreviewRange } from './entryModel.js';
import { validateEntry } from './validateEntry.js';

it('covers every built-in design band without plotting outside the native material data', () => {
    for (const entry of BUILTIN_COATINGS) {
        expect(validateEntry(entry), entry.id).toEqual([]);
        const request = entrySpectrumRequest(entry);
        expect(request, entry.id).not.toBeNull();
        const { lambdaStart, lambdaEnd } = request!.params;
        expect(lambdaStart, entry.id).toBeLessThanOrEqual(entry.band[0]!);
        expect(lambdaEnd, entry.id).toBeGreaterThanOrEqual(entry.band[1]!);
        const coverage = designRangeCoverage(entryDesign(entry), [lambdaStart, lambdaEnd], 'front');
        expect(coverage.offenders, entry.id).toEqual([]);
    }
});

it.each([
    { id: 'ar-vcoat-532-ta2o5-mgf2', requested: [480, 590], clipped: [500, 590] },
    { id: 'sp-640-tio2-sio2-21l', requested: [400, 830], clipped: [400, 826.56] },
    { id: 'bp-905-nb2o5-sio2-17l', requested: [755, 1055], clipped: [755, 1000] },
    { id: 'bp-940-nb2o5-sio2-17l', requested: [790, 1090], clipped: [790, 1000] },
    { id: 'polarizer-plate-532-56-ta2o5-sio2-21l', requested: [480, 600], clipped: [500, 600] },
])('clips the explicit preview of $id without changing its saved span', ({ id, requested, clipped }) => {
    const entry = BUILTIN_COATINGS.find(candidate => candidate.id === id)!;
    const { lambdaStart, lambdaEnd } = entrySpectrumRequest(entry)!.params;
    expect([lambdaStart, lambdaEnd]).toEqual(clipped);
    expect(requestedPreviewRange(entry)).toEqual(requested);
});

it('skips a saved coating whose film and substrate have no common range', () => {
    const entry = makeCoatingEntry({
        name: 'IR film', substrate: 'BK7', band: [3000, 4000],
        layers: [{ material: 'lab:Film', thickness: 100 }],
        materials: { 'lab:Film': { formulaNum: -1, tabData: [[3000, 2, 0], [4000, 1.8, 0]] } },
    });
    expect(entrySpectrumRequest(entry)).toBeNull();
});

it('skips a preview when only the padding outside the design band is supported', () => {
    const entry = makeCoatingEntry({
        name: 'UV coating', substrate: 'BK7', band: [243, 253], preview: [210, 350],
        layers: [{ material: 'SiO2', thickness: 100 }],
    });
    expect(entrySpectrumRequest(entry)).toBeNull();
});
