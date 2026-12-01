/**
 * The results table as plain rows, for the export control. The table on screen
 * is rendered by ResultsTable; this is the same data in the shape `csvFromRows`
 * writes.
 */

import type { ResultsColumn } from '../../../ui/ResultsSection.js';

type Definition = { key: string; label: string; builtin?: boolean; _custom?: { band: [number, number] } | null; weighting: { lamMin: number; lamMax: number | undefined } };
type Result = { value?: number | null; min?: number | null; lamAtMin?: number | null; max?: number | null; lamAtMax?: number | null };
type Units = { nm: string };
type Row = { label: string; env?: string; value: number | null; percent: number | null; min: number | null; lamAtMin: number | null; max: number | null; lamAtMax: number | null; band: string };
type Words = { integralValues: { col_integral: string; col_value: string; col_min: string; col_max: string; col_band: string }; environments: { environment: string }; units: Units };

// The band the table shows: the band a custom integral was given, the
// weighting's band for a built-in one.
function band(definition: Definition, units: Units) {
    const custom = definition.builtin ? null : definition._custom;
    if (custom) return `${Number(custom.band[0].toFixed(3))}-${Number(custom.band[1].toFixed(3))} ${units.nm}`;
    const { lamMin, lamMax } = definition.weighting;
    return lamMin === lamMax ? '' : `${lamMin.toFixed(0)}-${lamMax!.toFixed(0)} ${units.nm}`;
}

/** The CSV's columns; under All (`sets`) each row's environment follows the integral. */
export function exportColumns(t: Words, sets: object[] | null = null): ResultsColumn<Row>[] {
    const iv = t.integralValues;
    return [
        { key: 'label', label: iv.col_integral },
        ...(sets ? [{ key: 'env' as const, label: t.environments.environment }] : []),
        { key: 'value', label: iv.col_value },
        { key: 'percent', label: '%' },
        { key: 'min', label: iv.col_min },
        { key: 'lamAtMin', label: `${iv.col_min} λ (${t.units.nm})` },
        { key: 'max', label: iv.col_max },
        { key: 'lamAtMax', label: `${iv.col_max} λ (${t.units.nm})` },
        { key: 'band', label: iv.col_band },
    ];
}

// A number the integral could not give, such as the value of a band the
// spectrum does not cover, is an empty cell rather than NaN.
const finiteOrNull = (value: number | null | undefined) => (Number.isFinite(value) ? value! : null);

function exportRow(definition: Definition, result: Result = {}, units: Units) {
    const value = finiteOrNull(result.value);
    return {
        label: definition.label,
        value,
        percent: value === null ? null : value * 100,
        min: finiteOrNull(result.min),
        lamAtMin: finiteOrNull(result.lamAtMin),
        max: finiteOrNull(result.max),
        lamAtMax: finiteOrNull(result.lamAtMax),
        band: band(definition, units),
    };
}

/**
 * The rows: one per integral from `results`, or under All, when `results` is
 * the list of each environment's `{ env, results }`, one per integral and
 * environment, the environment's rows of an integral together.
 */
export function exportRows(integrals: Definition[] | null | undefined, results: Record<string, Result> | { env: { label: string }; results: Record<string, Result> | null }[] | null | undefined, units: Units): Row[] {
    if (!results) return [];
    if (Array.isArray(results)) {
        if (results.some(set => set.results === null)) return [];
        return (integrals || []).flatMap(definition => results.map(set => ({
            ...exportRow(definition, set.results?.[definition.key], units), env: set.env.label,
        })));
    }
    return (integrals || []).map(definition => exportRow(definition, results[definition.key], units));
}
