import { evalN, isSupportedFormula } from '../dispersionFormulas.js';
import {
    createKInterpolator,
    createTabulatedNKSampler,
    interpolationRuleOf,
} from '../pchip.js';
import { evaluateDispersionFit } from '../dispersionFits.js';
type KRow = { lam_um: number; k: number };
type Sampler = ((nm: number) => [number, number]) & { interp?: string; nInterpolator?: unknown; dispersionFormula?: { formulaNum?: number | null; coefficients?: number[] }; kInterpolator?: (um: number) => number; kInterpolatorUnit?: string };
type Material = { id?: string; name?: string; getNK?: Sampler; interp?: string; formulaNum?: number | null; tabData?: number[][]; kTable?: KRow[];
    coefficients?: number[]; dispersionFit?: { active?: boolean; rangeNm: [number, number]; [key: string]: unknown } | null };

// One interpolator per k table and rule; a table is shared by every getNK
// built from the same record. The sampled k never goes below zero.
const kInterpolatorCache = new WeakMap<KRow[], Map<string, ((um: number) => number) | null>>();

function makeKInterpolator(kTable: KRow[] | null | undefined, interp: string) {
    if (!Array.isArray(kTable) || kTable.length === 0) return null;
    let byRule = kInterpolatorCache.get(kTable);
    if (!byRule) kInterpolatorCache.set(kTable, byRule = new Map());
    let interpolate = byRule.get(interp);
    if (!interpolate) {
        interpolate = createKInterpolator(kTable.map(row => [row.lam_um, row.k]), interp);
        byRule.set(interp, interpolate);
    }
    return interpolate;
}

/** Interpolate k from a [{lam_um, k}, ...] table under the named rule (PCHIP by default), never below zero. */
export function interpK(kTable: KRow[] | null | undefined, lambda_um: number, interp?: string) {
    return makeKInterpolator(kTable, interpolationRuleOf({ interp }))?.(lambda_um) ?? 0;
}

/**
 * Points of a material record's tables whose k is below zero, as
 * [lambda_nm, k] in table order: the n,k table of a tabulated material and
 * the k table of a formula material. The sampled curve reads k = 0 at these
 * points; the record keeps them so the editor and the import dialog can say so.
 */
export function negativeKPoints(material: Pick<Material, 'tabData' | 'kTable'> | null | undefined) {
    const points = (material?.tabData || []).map((row): [number, number] => [Number(row?.[0]), Number(row?.[2])])
        .concat((material?.kTable || []).map((row): [number, number] => [Number(row?.lam_um) * 1000, Number(row?.k)]));
    return points.filter(point => point[1] < 0);
}

/**
 * Build a getNK(lambda_nm) function for a catalog material entry.
 *
 * Returns null when the entry holds no optical constants this program can
 * compute: a table with no finite row, or a dispersion formula number with no
 * evaluator. Such a material does not resolve, and the missing-materials
 * notice names it, rather than being computed from a stand-in index.
 */
export function makeGetNK(mat: Material): Sampler | null {
    if (mat.getNK) return mat.getNK;
    const interp = interpolationRuleOf(mat);
    // formulaNum === -1 → user tabular: tabData = [[lam_nm, n, k], ...]
    if (mat.formulaNum === -1) return tabulatedGetNK(mat, interp);
    return isSupportedFormula(mat.formulaNum) ? formulaGetNK(mat, interp) : null;
}

// A table, read through its active dispersion fit inside the fit's range.
function tabulatedGetNK(mat: Material, interp: string): Sampler | null {
    const base = createTabulatedNKSampler(mat.tabData, interp);
    if (!base || !mat.dispersionFit?.active) return base;
    const getNK: Sampler = (lambdaNm: number) => {
        const [low, high] = mat.dispersionFit!.rangeNm;
        return lambdaNm >= low && lambdaNm <= high
            ? evaluateDispersionFit(mat.dispersionFit, lambdaNm) as [number, number]
            : base(lambdaNm);
    };
    Object.assign(getNK, base, { dispersionFit: mat.dispersionFit });
    return getNK;
}

// A dispersion formula for n, with k from the material's k table when it has one.
function formulaGetNK(mat: Material, interp: string) {
    const kAt = makeKInterpolator(mat.kTable, interp);
    const getNK: Sampler = (lambda_nm: number) => {
        const lum = lambda_nm / 1000;
        const n = evalN(mat.formulaNum as number, mat.coefficients!, lum);
        return [n, kAt?.(lum) ?? 0];
    };
    if (kAt) getNK.interp = interp;
    getNK.dispersionFormula = {
        formulaNum: mat.formulaNum,
        coefficients: mat.coefficients,
    };
    if (kAt) {
        getNK.kInterpolator = kAt;
        getNK.kInterpolatorUnit = 'um';
    }
    return getNK;
}
