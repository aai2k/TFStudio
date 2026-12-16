import { expect, it } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { materialRangeNm } from '../../../../utils/materials/materialRange.js';
import { draftToMaterial, emptyDraft, validateDraft } from './materialDraft.js';

const blank = { ...emptyDraft('test'), id: 'my_glass', name: 'My glass' };

it('starts a new material with one editable sample and no absorption', () => {
    expect(draftToMaterial(blank).tabData).toEqual([[400, 1.5, 0]]);
    expect(validateDraft(blank, [], en.materialEditor)).toBeNull();
    expect(emptyDraft('test').rows[0]).not.toBe(blank.rows[0]);
});

it('rejects tabulated materials with no usable wavelength and index pair', () => {
    const unusable = { ...blank, rows: [{ lam: '500', n: 'oops', k: '0' }] };
    expect(validateDraft(unusable, [], en.materialEditor)).toBe(en.materialEditor.validationNoNkRows);
    const valid = { ...blank, rows: [{ lam: '500', n: '1,5', k: '0' }] };
    expect(validateDraft(valid, [], en.materialEditor)).toBeNull();
    expect(draftToMaterial(valid).tabData).toEqual([[500, 1.5, 0]]);
});

it('keeps entered formula limits as a declared range and rejects reversed bounds', () => {
    const draft = { ...blank, type: 'formula', coeffs: ['1.5'], lambdaMinNm: '500', lambdaMaxNm: '600', rangeDeclared: true };
    expect(validateDraft(draft, [], en.materialEditor)).toBeNull();
    expect(materialRangeNm(draftToMaterial(draft))).toEqual([500, 600]);
    expect(validateDraft({ ...draft, lambdaMaxNm: '490' }, [], en.materialEditor)).toBe(en.materialEditor.validationWavelengthRange);
    expect(materialRangeNm(draftToMaterial({ ...draft, rangeDeclared: false }))).toBeNull();
});
