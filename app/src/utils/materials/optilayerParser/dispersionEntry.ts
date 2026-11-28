import { NTYPE_TO_FORMULA, D_LINE_NM } from './constants.js';
import { buildKTable } from './kTable.js';
import { createTabulatedNKSampler, TABULATED_INTERPOLATION } from '../pchip.js';
type Base = { name: string; formulaNum?: number; coefficients: number[]; kTable: Array<{ lam_um: number; k: number }>;
    tabData?: number[][]; interp?: string };
type Context = { d: { nFormulaCoef?: number[] }; nType: number; name: string; wl: number[] | null; nArr: number[] | null; kArr: number[] | null; hasTable: boolean };

// A table in which no row holds a number for both the wavelength and n gives
// no index to compute with, so the file is refused as one with no n column is.
function requireIndex<T extends Base>(base: T) {
    if (!createTabulatedNKSampler(base.tabData)) throw new Error(`OptiLayer table "${base.name}" has no n data`);
    return base;
}

// Pure tabulated material → TFStudio tabular form (formulaNum -1).
function buildTabulatedEntry<T extends Base>(base: T, { name, wl, nArr, kArr }: Pick<Context, 'name' | 'wl' | 'nArr' | 'kArr'>) {
    if (!nArr || !nArr.length) throw new Error(`OptiLayer table "${name}" has no n data`);
    if (wl && wl.length === nArr.length) {
        base.tabData = wl.map((w, i) => [w, nArr[i]!, kArr ? (kArr[i] || 0) : 0]);
    } else {
        // Non-dispersive single value.
        base.tabData = [[Math.round(D_LINE_NM), nArr[0]!, kArr ? (kArr[0] || 0) : 0]];
    }
    base.formulaNum = -1;
    base.interp = TABULATED_INTERPOLATION;
    return requireIndex(base);
}

/** Embed the OptiLayer sampled table verbatim (unknown/unrouted dispersion family). */
export function tableFallback<T extends Base>(base: T, wl: number[], nArr: number[], kArr: number[] | null) {
    base.formulaNum = -1;
    base.coefficients = [];
    base.kTable = [];
    base.tabData = wl.map((w, i) => [w, nArr[i]!, kArr ? (kArr[i] || 0) : 0]);
    base.interp = TABULATED_INTERPOLATION;
    return requireIndex(base);
}

// Analytic dispersion family. n comes from the formula; k (which has no
// formula in any shipped file) is taken from the embedded sampled table.
function buildFormulaEntry<T extends Base>(base: T, formulaNum: number, { d, nType, name, wl, nArr, kArr, hasTable }: Context) {
    const coef = Array.isArray(d.nFormulaCoef) ? d.nFormulaCoef.slice() : [];
    if (!coef.length) {
        if (hasTable) return tableFallback(base, wl!, nArr!, kArr);
        throw new Error(`OptiLayer material "${name}" (nType ${nType}) has no coefficients`);
    }
    base.formulaNum = formulaNum;
    base.coefficients = coef;
    base.kTable = buildKTable(wl, kArr);
    if (base.kTable.length) base.interp = TABULATED_INTERPOLATION;
    return base;
}

/**
 * Route an OptiLayer document to its dispersion representation and fill in
 * `base` accordingly (tabulated / analytic-formula / embedded-table fallback).
 * @throws {Error} when the dispersion model is unsupported and no table is present,
 *   or the table it would use holds no n
 */
export function buildDispersionEntry<T extends Base>(base: T, ctx: Context) {
    const { nType, name, wl, nArr, kArr, hasTable } = ctx;
    const formulaNum = NTYPE_TO_FORMULA[nType];

    if (nType === 0) return buildTabulatedEntry(base, { name, wl, nArr, kArr });
    if (formulaNum != null) return buildFormulaEntry(base, formulaNum, ctx);
    if (hasTable) return tableFallback(base, wl!, nArr!, kArr);

    throw new Error(
        `Unsupported OptiLayer dispersion model (nType=${nType}) in "${name}" ` +
        `and no embedded data table to fall back on`);
}
