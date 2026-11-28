/**
 * Conversion of a fetched RII material to a catalogManager-compatible entry.
 */

import { RII_RAW_BASE } from './fetch.js';
import { riiCatalogFormula } from './formulas.js';
import { sampleMaterial } from './sampling.js';
import { TABULATED_INTERPOLATION } from '../pchip.js';
import type { RiiMaterial } from './cache.js';

/**
 * The comment a material from a refractiveindex.info page carries: the page's
 * comment and its reference, each in full, on separate lines.
 */
export function riiMaterialComment(mat: RiiMaterial) {
    return [mat.comments, mat.references].filter(Boolean).join('\n');
}

// A table page is stored as its rows, over the span they cover.
function tableData(samples: Array<[number, number, number]>) {
    return {
        formulaNum: -1,       // tabulated in catalogManager convention
        interp: TABULATED_INTERPOLATION,
        coefficients: [],
        lambdaMin: samples[0]![0] / 1000,
        lambdaMax: samples[samples.length - 1]![0] / 1000,
        kTable: [],
        tabData: samples,     // [[lam_nm, n, k], ...]
    };
}

// A formula page is stored as its formula: the page's coefficients under the
// catalog's number for that formula, over the range the page states, with the
// page's k table beside it in µm. A k table of zeros only is left out: k is 0
// either way, and its ends would give the material a range the table says
// nothing about.
function formulaData(mat: RiiMaterial) {
    const [lowNm, highNm] = mat.wavelengthRange!;
    const kTable = mat.tableK?.some(([, k]) => k !== 0)
        ? mat.tableK.map(([lamNm, k]) => ({ lam_um: lamNm / 1000, k }))
        : [];
    return {
        formulaNum: riiCatalogFormula(mat.riiFormulaNum),
        ...(kTable.length ? { interp: TABULATED_INTERPOLATION } : {}),
        coefficients: [...mat.formulaCoeffs!],
        lambdaMin: lowNm / 1000,
        lambdaMax: highNm / 1000,
        kTable,
        tabData: [],
    };
}

// The id a page's material gets: the page's path in the database, which no
// other page has, with every character other than letters, digits, '-' and '_'
// made '_' ('main/TiO2/nk/Devore-o.yml' gives 'main_TiO2_nk_Devore-o'). Names
// would not do: the n(α) and n(β) pages of one book differ only in a Greek
// letter. A page with no path falls back to its book and page names.
function entryId(mat: RiiMaterial, pageName: string, bookName: string) {
    if (mat.dataPath) return String(mat.dataPath).replace(/\.ya?ml$/i, '').replace(/[^\w-]+/g, '_');
    return (bookName + '_' + pageName).replace(/\s+/g, '_').replace(/[^\w-]/g, '');
}

/**
 * Convert a fetched RII material to a catalogManager-compatible entry.
 * The entry can be added to a catalog with source='refractiveindex'.
 *
 * Returns a material entry object (not a full catalog; the caller adds it to
 * one), or null for a page with no n,k samples. Sampling the page first
 * also raises the sampler's errors, for a formula the database does not define
 * and for one with no real n anywhere in its range.
 */
export function riiToMaterialEntry(mat: RiiMaterial, pageName: string, bookName: string) {
    const samples = sampleMaterial(mat);
    if (samples.length === 0) return null;

    return {
        id: entryId(mat, pageName, bookName),
        name: bookName + ' (' + pageName + ')',
        ...(mat.tableNK ? tableData(samples) : formulaData(mat)),
        rangeDeclared: true,    // the page's own range, not a fallback
        nd: null, vd: null, density: null,
        comment: riiMaterialComment(mat),
        color: null,
        group: null,
        sourceUrl: RII_RAW_BASE + '/data/' + mat.dataPath,
        dataPath: mat.dataPath,
        fetchedDate: new Date().toISOString().slice(0, 10),
    };
}
