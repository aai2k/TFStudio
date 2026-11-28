/**
 * Material Editor — live n/k samplers built from a draft (for the preview chart).
 *
 * Pure functions, no React/DOM. A draft is either tabular (λ/n/k rows) or
 * formula-based (a dispersion formula + optional λ/k table); each type gets its
 * own sampler, unified behind buildNKFromDraft.
 */

import { evalN } from '../../../../utils/materials/dispersionFormulas.js';
import {
    createKInterpolator,
    createTabulatedNKSampler,
    interpolationRuleOf,
} from '../../../../utils/materials/pchip.js';
import { evaluateDispersionFit } from '../../../../utils/materials/dispersionFits.js';
import { parseNumber, parseNumberStrict } from '../../../../utils/misc/numberParsing.ts';
type Row = { lam: string; n: string; k: string };
type Draft = { type: string; interp?: string; lambdaMinNm: string; lambdaMaxNm: string; rows: Row[]; formulaNum: number; coeffs: string[];
    kRows: Array<{ lam: string; k: string }>; dispersionFit?: { active?: boolean; rangeNm: [number, number]; [key: string]: unknown } | null };

// The form reads a draft's table on every keystroke anywhere in it, and a
// table of tens of thousands of rows takes a tenth of a second to read, so what
// is read off it is kept per rows array and read again only when the rows
// change. A draft's rows are replaced, never edited in place.
const tableReads = new WeakMap<object, Map<string, unknown>>();

/** `read(rows)`, computed once for each rows array and `key`. */
export function readOnce<RowType, Value>(rows: RowType[] | null | undefined, key: string, read: (rows: RowType[]) => Value): Value {
    if (!Array.isArray(rows)) return read([]);
    if (!tableReads.has(rows)) tableReads.set(rows, new Map());
    const kept = tableReads.get(rows)!;
    if (!kept.has(key)) kept.set(key, read(rows));
    return kept.get(key) as Value;
}

/**
 * The stated validity range in nm, the fallback for a material whose own data
 * does not say where it starts and ends, and the span the form's chart and
 * sampled table cover. Any positive wavelength is taken; an entry that is not
 * one gives the default, and an end not above the start is put 100 nm past it.
 */
export function draftRangeNm(draft: Pick<Draft, 'lambdaMinNm' | 'lambdaMaxNm'>): [number, number] {
    // A typo such as 550..5 is no wavelength and gives the default, as an
    // empty box does, rather than being read as 5505.
    const nm = (text: string, fallback: number) => {
        const value = parseNumberStrict(text);
        return value > 0 ? value : fallback;
    };
    const lambdaMin = nm(draft.lambdaMinNm, 300);
    const lambdaMax = nm(draft.lambdaMaxNm, 2500);
    return [lambdaMin, lambdaMax > lambdaMin ? lambdaMax : lambdaMin + 100];
}

/** A table's cells as numbers, [λ nm, n, k] per row, NaN where a cell does not parse. */
export function parsedRows(rows: Row[]) {
    return readOnce(rows, 'parsed', table =>
        table.map((r): [number, number, number] => [parseNumberStrict(r.lam), parseNumberStrict(r.n), parseNumber(r.k)]));
}

function readTable(rows: Row[], rule: string) {
    const data = parsedRows(rows)
        .filter(r => isFinite(r[0]) && isFinite(r[1]) && r[0] > 0)
        .sort((a, b) => a[0] - b[0]);
    return createTabulatedNKSampler(data, rule);
}

// Interpolator over a [λ, n, k] table (λ in nm) under the draft's rule.
// Clamps to the endpoints outside the range. Returns null when there is no
// usable data.
function makeTabularSampler(draft: Draft) {
    const rule = interpolationRuleOf(draft);
    return readOnce(draft.rows, `sampler:${rule}`, rows => readTable(rows, rule));
}

// Interpolator over a sorted {lam_um, k} table (λ in µm) under the draft's
// rule. Clamps outside, and never goes below zero.
function makeKInterpolator(kTable: Array<{ lam_um: number; k: number }>, draft: Draft) {
    return createKInterpolator(kTable.map(row => [row.lam_um, row.k]), interpolationRuleOf(draft)) || (() => 0);
}

// Whether the formula gives a usable index at either end of the draft's range
// or in its middle. One that gives none, as while its coefficients are still
// empty, has nothing to preview. Checked inside the range rather than at one
// fixed wavelength, which an infrared material's formula need not reach.
function formulaHasIndex(draft: Draft, coefficients: number[]) {
    const [low, high] = draftRangeNm(draft);
    return [low, Math.sqrt(low * high), high].some((lambdaNm) => {
        const n = evalN(draft.formulaNum, coefficients, lambdaNm / 1000);
        return isFinite(n) && n > 0;
    });
}

// Formula-mode sampler: dispersion formula for n + optional λ/k table for k.
// Returns null when the formula gives no usable index in the draft's range.
function makeFormulaSampler(draft: Draft) {
    const coefficients = draft.coeffs.map(parseNumber);
    const kTable = draft.kRows
        .map(r => ({ lam_um: parseNumber(r.lam) / 1000, k: parseNumber(r.k) }))
        .filter(r => r.lam_um > 0)
        .sort((a, b) => a.lam_um - b.lam_um);
    const interpK = makeKInterpolator(kTable, draft);
    try {
        if (!formulaHasIndex(draft, coefficients)) return null;
    } catch (_) { return null; }
    // A wavelength where the formula has no finite value is left without one,
    // so the chart and the preview table leave it out.
    return (lam_nm: number): [number, number] => {
        const lum = lam_nm / 1000;
        const n = evalN(draft.formulaNum, coefficients, lum);
        return [isFinite(n) ? Math.max(0, n) : NaN, interpK(lum)];
    };
}

export function buildNKFromDraft(draft: Draft) {
    const base = draft.type === 'tabular'
        ? makeTabularSampler(draft)
        : makeFormulaSampler(draft);
    if (!base || draft.type !== 'tabular' || !draft.dispersionFit?.active) return base;
    return (wavelengthNm: number) => {
        const [low, high] = draft.dispersionFit!.rangeNm;
        return wavelengthNm >= low && wavelengthNm <= high
            ? evaluateDispersionFit(draft.dispersionFit, wavelengthNm)
            : base(wavelengthNm);
    };
}
