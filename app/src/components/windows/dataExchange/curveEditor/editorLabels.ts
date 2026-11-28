/**
 * What the curve editor calls its quantities, units and columns. Symbols and
 * units (T, R, A, Ψ, Δ, I, φ, %, dB, OD, °, rad) are written as they are in
 * every language; only the words come from the locale.
 */
import { X_UNIT_KEYS } from '../../../../utils/io/spectrumTable.js';
import { X_KEY, columnIndex } from './curveTable.js';
import type { Column, Table } from './curveTable.ts';
type Words = { lossUnit: string; relative: string; gain: string; weight: string; designCurve: string };
type Translation = { curveEditor: Words; units: Record<string, string>; spectralAxis: Record<string, string> };

const QUANTITY_SYMBOL: Record<string, string> = { T: 'T', R: 'R', A: 'A', PSI: 'Ψ', DEL: 'Δ', I: 'I', PHI: 'φ' };
const UNIT_SYMBOL: Record<string, string> = { gain: 'dB', '%': '%', fraction: '0-1', dB: 'dB', OD: 'OD', deg: '°', rad: 'rad' };

/** A unit as the editor names it: its symbol, or the locale's word for it. */
export function unitName(ce: Words, id: string | undefined) {
    if (id === 'loss') return ce.lossUnit;
    return UNIT_SYMBOL[id as string] ?? (id === 'rel' ? ce.relative : '');
}
const X_SYMBOL: Record<string, string> = { nm: 'λ', um: 'λ', 'cm-1': 'ν', eV: 'E' };
const X_KEYS: Record<string, string> = X_UNIT_KEYS;

/**
 * A value column's name on the plot's legend and in the tool panels: the name
 * typed for it, or its quantity and its place among the value columns, T 1.
 */
export function valueColumnName(column: Column, index: number, quantity: string) {
    return column.name || `${quantity} ${index + 1}`;
}

export function editorLabels(t: Translation, table: Table) {
    const ce = t.curveEditor;
    const quantityName = (quantity: string) => QUANTITY_SYMBOL[quantity] || (quantity === 'G' ? ce.gain : ce.weight);
    const unit = (id: string | undefined) => unitName(ce, id);
    const quantity = (column: Column) => quantityName(column.quantity);
    const valueTitle = (index: number) => valueColumnName(table.columns[index]!, index, quantity(table.columns[index]!));
    const xUnit = (id: string) => t.units[X_KEYS[id]!] || id;
    const xHeader = (id: string) => `${X_SYMBOL[id]} (${xUnit(id)})`;
    return {
        quantity, quantityName, unit, xUnit,
        xSymbol: X_SYMBOL[table.xUnit],
        xAxis: t.spectralAxis[X_KEYS[table.xUnit]!] || xHeader(table.xUnit),
        design: ce.designCurve,
        // A column as the tool panels name it: λ (nm), or T 1 as on the legend.
        columnTitle: (colKey: string) => (colKey === X_KEY ? xHeader(table.xUnit) : valueTitle(columnIndex(colKey) - 1)),
    };
}
