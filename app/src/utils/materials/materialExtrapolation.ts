import type { CatalogMaterial } from './catalogManager/state.js';
import { makeGetNK } from './catalogManager/dispersion.js';
import { materialRangeNm } from './materialRange.js';
import { isSupportedFormula } from './dispersionFormulas.js';

import { extendTable, type Band, type Extension, type Point, type Tail } from './cauchyExtension.js';
export type { Extension } from './cauchyExtension.js';
type BuiltinData = { tabData?: number[][]; kTable?: number[][] };
type Result = { material: CatalogMaterial; left?: Tail; right?: Tail; preview: Point[] };
type Failure = 'invalidSource' | 'widen' | 'fitBand' | 'step' | 'tooMany' | 'invalidIndex';

// A built-in sampler carries the coefficients or original table used to build it.
// Keeping these avoids turning a native formula into a sampled approximation.
export function extensionSource(record: CatalogMaterial): CatalogMaterial | null {
    if (record.shiftOf) return null;
    const { getNK, ...source } = record;
    if (source.formulaNum !== 0) return source;
    const data = getNK as BuiltinData | undefined;
    if (data?.tabData) return { ...source, formulaNum: -1, tabData: data.tabData };
    if (!getNK?.dispersionFormula) return null;
    const kTable = data?.kTable?.map(row => ({ lam_um: row[0]! / 1000, k: row[1]! }));
    return { ...source, ...getNK.dispersionFormula, kTable: kTable ?? [] };
}

export function sourceBand(source: CatalogMaterial): Band {
    const rows = source.tabData;
    if (source.formulaNum === -1) return [rows?.[0]?.[0] ?? NaN, rows?.at(-1)?.[0] ?? NaN];
    const range = materialRangeNm(source) ?? [Number(source.lambdaMin) * 1000, Number(source.lambdaMax) * 1000];
    return [Number(range[0].toPrecision(15)), Number(range[1].toPrecision(15))];
}

export function originalBand(value: unknown): Band | undefined {
    if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite)) return undefined;
    const [a, b] = value;
    return a > 0 && b > a ? [a, b] : undefined;
}

function validTable(rows: number[][]) {
    return rows.length >= 2 && rows.every(([w, n, k = 0], i) => {
        const previous = rows[i - 1]?.[0] ?? 0;
        return [w, n, k].every(Number.isFinite) && w! > previous;
    });
}

function validRange([lo, hi]: Band, [a, b]: Band) {
    const covers = lo <= a && hi >= b;
    return lo > 0 && Number.isFinite(hi) && covers && (lo < a || hi > b);
}

function previewBand(sample: NonNullable<ReturnType<typeof makeGetNK>>, a: number, b: number) {
    const points: Point[] = [];
    for (let i = 0; i <= 256; i++) {
        const nm = i === 256 ? b : a + (b - a) * (i / 256);
        const [n, k] = sample(nm);
        if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(k)) return null;
        points.push([nm, n, k]);
    }
    return points;
}

// The stated formula range is intersected with its extinction table. Extend
// that table at constant k as well, keeping every existing k sample.
function extendK(rows: NonNullable<CatalogMaterial['kTable']>, lo: number, hi: number) {
    const table = [...rows].sort((a, b) => a.lam_um - b.lam_um);
    const first = table[0]!, last = table.at(-1)!;
    if (lo < first.lam_um) table.unshift({ lam_um: lo, k: Math.max(0, first.k) });
    if (hi > last.lam_um) table.push({ lam_um: hi, k: Math.max(0, last.k) });
    return table;
}

function prepare(source: CatalogMaterial, request: Extension, band: Band) {
    const [lo, hi] = request.range;
    const material = { ...source, lambdaMin: lo / 1000, lambdaMax: hi / 1000, rangeDeclared: true,
        extrapolatedFromNm: originalBand(source.extrapolatedFromNm) ?? band };
    delete material.getNK;
    if (source.formulaNum === -1) {
        const rows = source.tabData ?? [];
        if (!validTable(rows)) return 'invalidSource';
        const table = extendTable(rows, request);
        if (typeof table === 'string') return table;
        material.tabData = table.tabData;
        return { material, left: table.left, right: table.right };
    }
    if (!isSupportedFormula(source.formulaNum) || !source.coefficients) return 'invalidSource';
    if (source.kTable?.length) material.kTable = extendK(source.kTable, lo / 1000, hi / 1000);
    return { material };
}

function previewRange(material: CatalogMaterial, [lo, hi]: Band, [a, b]: Band) {
    const sample = makeGetNK(material);
    if (!sample) return 'invalidSource';
    const preview: Point[] = [];
    for (const [start, end] of [[lo, a], [a, b], [b, hi]] as const) {
        if (start === end) continue;
        const segment = previewBand(sample, start, end);
        if (!segment) return 'invalidIndex';
        if (preview.length) preview.pop();
        preview.push(...segment);
    }
    return preview;
}

export function extrapolateMaterial(source: CatalogMaterial, request: Extension): Result | Failure {
    const band = originalBand(sourceBand(source));
    if (!band) return 'invalidSource';
    if (!validRange(request.range, band)) return 'widen';
    const prepared = prepare(source, request, band);
    if (typeof prepared === 'string') return prepared;
    const preview = previewRange(prepared.material, request.range, band);
    return typeof preview === 'string' ? preview : { ...prepared, preview };
}
