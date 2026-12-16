/**
 * Material Editor — draft model and pure converters.
 *
 * A "draft" is the editable form state for a user-catalog material. These
 * helpers convert between a stored material object and a draft, and validate
 * a draft. All functions here are pure (no React, no DOM) and unit-tested.
 * The live getNK(λ) sampler used for the preview chart lives in nkSamplers.js
 * (re-exported here since callers import it alongside the draft converters).
 *
 * A user material is one of two mutually-exclusive types:
 *   tabular   — wavelength / n / k table (formulaNum === -1)
 *   formula   — a dispersion formula from dispersionFormulas.js + optional k table
 */

import { anchoredFitRange } from '../../../../utils/materials/dispersionFitRange.js';
import { builtinMaterialRows } from '../../../../utils/materials/catalogManager/builtinCatalog.js';
import { interpolationRuleOf, TABULATED_INTERPOLATION } from '../../../../utils/materials/pchip.js';
import { FORMULA_LATEX } from '../../../../utils/materials/dispersionFormulas.js';
import {
    emptyMechanicalDraft, mechanicalFromDraft, mechanicalToDraft, validateMechanical,
} from './mechanicalDraft.js';
import { parseNumber, parseNumberStrict } from '../../../../utils/misc/numberParsing.ts';
import type en from '../../../../constants/locales/en.js';
type Row = { _key?: number; lam: string; n: string; k: string };
type KRow = { _key?: number; lam: string; k: string };
type Fit = { rangeNm: [number, number]; active?: boolean; complex?: { kind?: string }; n?: { kind?: string }; [key: string]: unknown };
export type MaterialDraft = { catalogId: string; isNew: boolean; id: string; name: string; color: string; lambdaMinNm: string; lambdaMaxNm: string; type: string; interp: string; rows: Row[]; formulaNum: number; coeffs: string[]; coeffSlots: number; kRows: KRow[]; dispersionFit: Fit | null; fitModel: string; fitTerms?: number; fitRangeMinNm: string; fitRangeMaxNm: string; mechanical: Record<string, string>; _rowSeq: number; originalId?: string; extrapolatedFromNm?: number[]; dataPath?: string | null; sourceUrl?: string | null; comment?: string; rangeDeclared?: boolean; isRii?: boolean };
type Sampler = ((nm: number) => [number, number]) & { tabData?: number[][]; rangeNm?: [number, number]; interp?: string };
type Material = { id?: string; originalId?: string; extrapolatedFromNm?: number[]; name?: string; formulaNum?: number; getNK?: Sampler; tabData?: number[][]; kTable?: { lam_um: number; k: number }[]; coefficients?: number[]; dispersionFit?: Fit | null; dataPath?: string | null; sourceUrl?: string | null; comment?: string; rangeDeclared?: boolean; color?: string; lambdaMin?: number; lambdaMax?: number; interp?: string; mechanical?: Record<string, unknown> | null };

import { originalBand } from '../../../../utils/materials/materialExtrapolation.js';
export { buildNKFromDraft, draftRangeNm } from './nkSamplers.js';
import { buildNKFromDraft, draftRangeNm, parsedRows, readOnce } from './nkSamplers.js';

/**
 * Fit models worth offering for a table.
 *
 * The metal models describe free carriers and interband absorption. A table with
 * no absorption in it gives them nothing to fit, and a Lorentz oscillator asked
 * to explain k = 0 only finds a resonance between two samples.
 */
export function fitModelsForRows(rows: Row[] | null | undefined) {
    const absorbing = (rows || []).some(row => parseNumberStrict(row.k) > 0);
    return absorbing
        ? ['cauchy', 'sellmeier', 'drude', 'drude-lorentz']
        : ['cauchy', 'sellmeier'];
}

/** The chosen fit model, or the first one still on offer for this table. */
export function effectiveFitModel(draft: MaterialDraft) {
    const models = fitModelsForRows(draft.rows);
    return models.includes(draft.fitModel) ? draft.fitModel : models[0];
}

// What the form reads off a table on every keystroke goes through readOnce, so
// a long table is walked once per edit of it rather than once per keystroke.

/** The table as the fitter reads it: [λ nm, n, k] rows, half-typed ones dropped. */
export function fitRows(draft: MaterialDraft) {
    return readOnce(draft.rows, 'fitRows', rows => parsedRows(rows).filter(row => row.every(Number.isFinite)));
}

/** The wavelengths of `fitRows`, in nm. */
export function fitWavelengths(draft: MaterialDraft) {
    return readOnce(draft.rows, 'fitWavelengths', () => fitRows(draft).map(row => row[0]));
}

/** How many rows have k below zero. */
export function negativeKRowCount(rows: Row[] | null | undefined) {
    return readOnce(rows, 'negativeK', table => table.filter(row => parseNumberStrict(row.k) < 0).length);
}

/**
 * The wavelengths a draft's table covers, in nm, or null while it has none.
 *
 * Walked rather than spread into Math.min: a table with more rows than the
 * engine takes arguments is a stack overflow, and some published tables are
 * already thousands of rows long.
 */
export function tableRangeNm(rows: Row[] | null | undefined) {
    return readOnce(rows, 'range', table => {
        let low = Infinity;
        let high = -Infinity;
        for (const [wavelength] of parsedRows(table)) {
            if (!Number.isFinite(wavelength)) continue;
            low = Math.min(low, wavelength);
            high = Math.max(high, wavelength);
        }
        return low <= high ? [low, high] : null;
    });
}

/**
 * The band the fit covers, which is not the material's stated validity range.
 *
 * A table can hold far more than any one dispersion model describes, so the fit
 * gets its own band and keeps it: `rangeNm` travels with the fit and comes back
 * on the next load. Until one is set, the band offered is the one the design is
 * evaluated over, where the table reaches that far, since that is where the fit
 * has to be right; the whole table is the fallback and the worst case.
 *
 * Each edge is taken on its own, so filling one box keeps the other's offer
 * rather than throwing the typed edge away, and both are held inside the table:
 * a model asked for wavelengths its data never covered is worth less than the
 * last row of the table, which is what is read there instead.
 */
export function fitRangeNm(draft: MaterialDraft, workingNm: number[] | null | undefined) {
    const table = tableRangeNm(draft.rows);
    if (!table) return null;
    const offered = (workingNm
        && anchoredFitRange(fitWavelengths(draft), workingNm)) || table;
    const typed = [parseNumberStrict(draft.fitRangeMinNm), parseNumberStrict(draft.fitRangeMaxNm)];
    const low = Math.max(table[0]!, Number.isFinite(typed[0]) ? typed[0]! : offered[0]!);
    const high = Math.min(table[1]!, Number.isFinite(typed[1]) ? typed[1]! : offered[1]!);
    return [Math.min(low, high), Math.max(low, high)];
}

// ── Preset dot colors for user materials ──────────────────────────────────────

// Saturated and widely spaced in hue so two materials never read as the same
// dot. The first eight are the row offered in the editor.
export const PRESET_COLORS = [
    '#e6194b','#f58231','#e8a600','#2fa84f','#00968a',
    '#00a5c8','#2c7be5','#8e2fc0','#d6289b','#a0522d',
    '#7f9c00','#c0392b','#0f6fd1','#12a150','#5c6b7a',
];

export function nextPresetColor(current: string) {
    const idx = PRESET_COLORS.indexOf(current);
    return PRESET_COLORS[(idx + 1) % PRESET_COLORS.length];
}

/**
 * Stable fingerprint of a draft's user-visible content, used to tell an edited
 * draft from the one that was loaded. Row identity keys and the key counter are
 * excluded: they are React bookkeeping, not data the user typed.
 */
export function draftFingerprint(draft: MaterialDraft | null | undefined) {
    if (!draft) return '';
    const { rows, kRows, ...rest } = draft;
    return `${JSON.stringify(rest, withoutRowKeys)}|${tablePrint(rows)}|${tablePrint(kRows)}`;
}

const withoutRowKeys = (key: string, value: unknown) => ((key === '_key' || key === '_rowSeq') ? undefined : value);

// A table's part of the fingerprint, written once per rows array: the draft is
// compared with its saved copy on every keystroke, and writing out a table of
// tens of thousands of rows takes tens of milliseconds.
const tablePrint = (rows: Row[] | KRow[]) => readOnce<Row | KRow, string>(rows, 'print', table => JSON.stringify(table, withoutRowKeys));

// ── Draft ↔ material converters ───────────────────────────────────────────────

export function emptyDraft(catalogId: string): MaterialDraft {
    return {
        catalogId,
        isNew: true,
        id: '',
        name: '',
        color: 'auto',
        lambdaMinNm: '300',
        lambdaMaxNm: '2500',
        type: 'tabular',
        interp: TABULATED_INTERPOLATION,
        rows: [{ _key: 1, lam: '400', n: '1.5', k: '0' }],
        formulaNum: 2,
        coeffs: Array(10).fill(''),
        coeffSlots: seriesSlotCount(2, []),
        kRows: [],
        dispersionFit: null,
        fitModel: 'cauchy',
        fitTerms: 3,
        fitRangeMinNm: '',
        fitRangeMaxNm: '',
        mechanical: emptyMechanicalDraft(),
        _rowSeq: 1,
    };
}

function padCoeffs(arr: number[] | string[]) {
    const r = arr.map(String);
    while (r.length < 10) r.push('');
    return r;
}

// An open-ended series (Cauchy, general Sellmeier) has as many terms as it
// carries, so the empty fields after the last filled one are not terms. Whole
// terms only: a Sellmeier pair with one zero half stays a pair.
export function trimSeriesCoefficients(formulaNum: number, coefficients: number[]) {
    const info = FORMULA_LATEX[formulaNum];
    if (!info?.termSize) return coefficients;
    const base = info.coeffNames.length;
    let end = coefficients.length;
    while (end > base && !(Math.abs(coefficients[end - 1]!) > 0)) end--;
    end = base + Math.ceil((end - base) / info.termSize) * info.termSize;
    return coefficients.slice(0, end);
}

// Coefficient fields a formula shows: a fixed formula its own list, an
// open-ended series its base terms plus every whole term the values carry.
export function seriesSlotCount(formulaNum: number, coefficients: number[] | null | undefined) {
    const info = FORMULA_LATEX[formulaNum];
    if (!info) return 6;
    const base = info.coeffNames.length;
    if (!info.termSize) return base;
    return Math.max(base, trimSeriesCoefficients(formulaNum, coefficients || []).length);
}

// Fields the form shows for a draft. The draft's own count survives a field
// being emptied for retyping; a value beyond it is never hidden.
export function coefficientSlots(draft: MaterialDraft) {
    return Math.max(draft.coeffSlots ?? 0, seriesSlotCount(draft.formulaNum, (draft.coeffs || []).map(parseNumber)));
}

// Switch a formula draft to another formula. Slots beyond the new formula's
// own list are cleared, so values typed for one formula never become extra
// terms of an open-ended series.
export function withFormula(draft: MaterialDraft, formulaNum: number) {
    const info = FORMULA_LATEX[formulaNum];
    const base = info ? info.coeffNames.length : 6;
    return { ...draft, formulaNum, coeffSlots: base, coeffs: padCoeffs(draft.coeffs.slice(0, base)) };
}

// One more term of an open-ended series (a pair for Sellmeier), shown empty.
export function withAddedTerm(draft: MaterialDraft) {
    const info = FORMULA_LATEX[draft.formulaNum];
    if (!info?.termSize) return draft;
    const coeffSlots = coefficientSlots(draft) + info.termSize;
    const coeffs = draft.coeffs.slice();
    while (coeffs.length < coeffSlots) coeffs.push('');
    return { ...draft, coeffSlots, coeffs };
}

// A built-in as draft rows. formulaNum === 0 means "built-in JS function": no
// stored formula or table, so a copy for a user catalog needs rows. A table
// built-in brings its own rows as they are; a function's samples are shown to
// 6 decimals in n and 8 in k.
function sampleBuiltinRows(mat: Material & { getNK: Sampler }, startSeq: number) {
    let seq = startSeq;
    const shown: (value: number, places: number) => number = mat.getNK.tabData ? (value: number) => value : (value: number, places: number) => +value.toFixed(places);
    const rows = builtinMaterialRows(mat).map(([lam, n, k]) =>
        ({ _key: seq++, lam: String(lam), n: String(shown(n!, 6)), k: String(shown(k!, 8)) }));
    return { rows, seq };
}

export function materialToDraft(catalogId: string, mat: Material): MaterialDraft {
    const isTab = mat.formulaNum === -1;
    const isBuiltin = mat.formulaNum === 0 && typeof mat.getNK === 'function';

    // The draft keeps the stored ID whatever characters it holds (a Zemax name
    // with a dot, an old refractiveindex.info ID with colons): designs refer to
    // the material by it, so saving must not move the material to another ID.
    // A catalog material's id is always set (the registry backfills it from the
    // map key); the fallbacks keep a malformed entry from crashing the click.
    const storedId = String(mat.id || mat.originalId || mat.name || 'material');

    const sampled = isBuiltin ? sampleBuiltinRows(mat as Material & { getNK: Sampler }, 0) : { rows: [], seq: 0 };
    let seq = sampled.seq;
    const tabRows = isTab
        ? (mat.tabData || []).map(r => ({ _key: seq++, lam: String(r[0]), n: String(r[1]), k: String(r[2] || 0) }))
        : sampled.rows;
    const kRows = (!isTab && !isBuiltin && mat.kTable)
        ? mat.kTable.map(r => ({ _key: seq++, lam: String(Number((r.lam_um * 1000).toFixed(3))), k: String(r.k) }))
        : [];
    const formulaNum = (isTab || isBuiltin) ? 2 : (mat.formulaNum || 2);
    const fitRange = mat.dispersionFit?.rangeNm || [];

    return {
        catalogId,
        isNew: false,
        id: storedId,
        originalId: mat.id,         // the key in catalog.materials
        extrapolatedFromNm: originalBand(mat.extrapolatedFromNm),
        dataPath:  mat.dataPath  || null,
        sourceUrl: mat.sourceUrl || null,
        // Not shown in the form, so saving writes back what was stored.
        comment: mat.comment || '',
        rangeDeclared: mat.rangeDeclared === true,
        name: (mat.name || mat.id) as string,
        color: mat.color || 'auto',   // no stored color → automatic (index-derived)
        // Kept to the picometre so a stated 361.2 nm limit stays 361.2 in the form.
        lambdaMinNm: String(Number(((mat.lambdaMin || 0.3) * 1000).toFixed(3))),
        lambdaMaxNm: String(Number(((mat.lambdaMax || 2.5) * 1000).toFixed(3))),
        type: (isTab || isBuiltin) ? 'tabular' : 'formula',
        interp: interpolationRuleOf(mat),
        isRii: !!mat.dataPath,   // a refractiveindex.info import keeps the data type of its page
        rows: tabRows,
        formulaNum,
        coeffs: (isTab || isBuiltin) ? Array(10).fill('') : padCoeffs(mat.coefficients || []),
        coeffSlots: seriesSlotCount(formulaNum, (isTab || isBuiltin) ? [] : (mat.coefficients || [])),
        kRows,
        dispersionFit: mat.dispersionFit ? structuredClone(mat.dispersionFit) : null,
        fitModel: mat.dispersionFit?.complex?.kind
            || mat.dispersionFit?.n?.kind
            || 'cauchy',
        // The band the stored fit covers, so a fit narrower than the table comes
        // back as it was made rather than widening to the table on the next Refit.
        fitRangeMinNm: fitRange[0] == null ? '' : String(fitRange[0]),
        fitRangeMaxNm: fitRange[1] == null ? '' : String(fitRange[1]),
        mechanical: mechanicalToDraft(mat.mechanical),
        _rowSeq: seq,
    };
}

function draftRangeUm(draft: MaterialDraft) {
    return draftRangeNm(draft).map(nm => nm / 1000) as [number, number];
}

// Where an imported material came from, and whether its source stated its
// range, which the form does not edit: saving keeps them, so an edited import
// keeps its link and the range notice still reads its range.
const SOURCE_FIELDS = ['dataPath', 'sourceUrl', 'rangeDeclared', 'extrapolatedFromNm'] as const;
const sourceOf = (draft: MaterialDraft) => Object.fromEntries(SOURCE_FIELDS.filter(key => draft[key]).map(key => [key, draft[key]]));

// A table material. Its range comes from the data rather than from the stated
// one, since the table is the material.
function tabularFromDraft(draft: MaterialDraft, [lambdaMin, lambdaMax]: [number, number]) {
    const tabData = draft.rows
        .map((r): [number, number, number] => [parseNumberStrict(r.lam), parseNumberStrict(r.n), parseNumber(r.k)])
        .filter(r => isFinite(r[0]) && isFinite(r[1]) && r[0] > 0)
        .sort((a, b) => a[0] - b[0]);
    return {
        formulaNum: -1,
        interp: interpolationRuleOf(draft),
        tabData, coefficients: [], kTable: [],
        lambdaMin: tabData.length > 0 ? tabData[0]![0] / 1000 : lambdaMin,
        lambdaMax: tabData.length > 1 ? tabData[tabData.length - 1]![0] / 1000 : lambdaMax,
        ...(draft.dispersionFit ? { dispersionFit: draft.dispersionFit } : {}),
        ...sourceOf(draft),
    };
}

// A dispersion-formula material, with the k table it may carry beside it.
function formulaFromDraft(draft: MaterialDraft, [lambdaMin, lambdaMax]: [number, number]) {
    const kTable = draft.kRows
        .map(r => ({ lam_um: parseNumber(r.lam) / 1000, k: parseNumber(r.k) }))
        .filter(r => r.lam_um > 0)
        .sort((a, b) => a.lam_um - b.lam_um);
    return {
        formulaNum: draft.formulaNum,
        coefficients: trimSeriesCoefficients(draft.formulaNum, draft.coeffs.map(parseNumber)),
        kTable, tabData: [],
        ...(kTable.length ? { interp: interpolationRuleOf(draft) } : {}),
        lambdaMin, lambdaMax,
        ...sourceOf(draft),
    };
}

export function draftToMaterial(draft: MaterialDraft) {
    const id = draft.id.trim() || 'material';
    const range = draftRangeUm(draft);
    const mechanical = mechanicalFromDraft(draft.mechanical);
    return {
        id, name: draft.name.trim() || id,
        color: draft.color, group: 'User', comment: draft.comment || '',
        nd: null, vd: null, density: null,
        ...(mechanical ? { mechanical } : {}),
        ...(draft.type === 'tabular' ? tabularFromDraft(draft, range) : formulaFromDraft(draft, range)),
    };
}

// What is wrong with the ID of a new material, or null. Only a new ID is made
// here, from the name; a stored one is kept whatever characters it holds.
function newIdProblem(id: string, draft: MaterialDraft, catalogs: { id: string; materials?: Record<string, unknown> }[], me: typeof en.materialEditor) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) return me.validationBadId;
    const cat = catalogs.find(c => c.id === draft.catalogId);
    return cat?.materials?.[id] ? me.validationDuplicateId(id) : null;
}

export function validateDraft(draft: MaterialDraft, catalogs: { id: string; materials?: Record<string, unknown> }[], me: typeof en.materialEditor) {
    if (!draft.name.trim()) return me.validationNoName;
    const idTrimmed = draft.id.trim();
    if (!idTrimmed) return me.validationBadId;
    if (draft.type === 'tabular' && !buildNKFromDraft(draft)) return me.validationNoNkRows;
    if (draft.type === 'formula' && draft.rangeDeclared) {
        const low = parseNumberStrict(draft.lambdaMinNm);
        const high = parseNumberStrict(draft.lambdaMaxNm);
        if (!(low > 0 && high > low)) return me.validationWavelengthRange;
    }
    return (draft.isNew && newIdProblem(idTrimmed, draft, catalogs, me)) || validateMechanical(draft.mechanical, me);
}
