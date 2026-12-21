/**
 * The table a curve editor holds: a wavelength column and one or more value
 * columns, as typed.
 *
 *   {
 *     kind:    'spectrum' | 'ellipsometry' | 'weight' | 'gain' | 'pulse'
 *     xUnit:   the wavelength column's unit, an X_UNITS id
 *     columns: [{ quantity, unit, name }], one per value column
 *     rows:    [[x, v0, v1, ...]], numbers, NaN for an empty cell
 *     fixed:   true when the columns cannot be added, removed or retyped:
 *              an existing curve, an Integral Values weighting, a gain or a
 *              pulse spectrum
 *     source:  the file the table was read from, if it was
 *   }
 *
 * A cell is addressed by its row index and a column key: 'x' for the
 * wavelength, 'v0', 'v1', ... for the value columns. Every function here
 * returns a new table and leaves the one it was given alone; rows that are
 * not changed are shared between the two, so an undo history of a long table
 * costs one row array per edit rather than a copy of the table.
 */
import { X_UNITS } from '../../../../utils/io/spectrumTable.js';
import { createGridModel } from '../../../ui/grid/gridModel.ts';
import { KIND_QUANTITIES, curveTypedUnit, fromStored, unitForQuantity, unitsFor } from './units.ts';
import type { Cell } from '../../../ui/grid/gridModel.ts';
export type Column = { quantity: string; unit: string; name: string };
export type CurveKind = string;
export type Table = { kind: CurveKind; xUnit: string; columns: Column[]; rows: number[][]; fixed: boolean; source?: string };
export type CellEdit = Cell & { value: number };

// The rows a new table opens with, enough to type a short curve into without
// first adding any.
const NEW_TABLE_ROWS = 10;

export const X_KEY = 'x';

/** The key of value column `index`. */
export function valueKey(index: number) {
    return `v${index}`;
}

/** The position of a column key in a row. */
export function columnIndex(colKey: string) {
    return colKey === X_KEY ? 0 : Number(colKey.slice(1)) + 1;
}

/** The keys of every column, wavelength first. */
export function columnKeys(table: Table) {
    return [X_KEY, ...table.columns.map((_, index) => valueKey(index))];
}

// The grid model for each column count; the keys depend on nothing else.
const GRIDS = new Map<number, ReturnType<typeof createGridModel<number[]>>>();

/** The shared spreadsheet model (ui/grid/gridModel.js) over a table's columns. */
export function gridFor(table: Table) {
    const count = table.columns.length;
    if (!GRIDS.has(count)) GRIDS.set(count, createGridModel<number[]>(columnKeys(table)));
    return GRIDS.get(count)!;
}

/** The value column a key names, or null for the wavelength column. */
export function columnOf(table: Table, colKey: string) {
    return colKey === X_KEY ? null : table.columns[columnIndex(colKey) - 1] || null;
}

export function emptyRow(table: Pick<Table, 'columns'>): number[] {
    return new Array(table.columns.length + 1).fill(NaN);
}

/** A column of the kind's first quantity in its default unit. */
export function newColumn(kind: CurveKind, quantity = KIND_QUANTITIES[kind as keyof typeof KIND_QUANTITIES][0]!) {
    return { quantity, unit: unitsFor(quantity)[0]!, name: '' };
}

/**
 * A table of plain values against wavelength that never becomes a curve on the
 * design: an Integral Values weighting, a gain for the gain flattening wizard,
 * or a Pulse Analysis spectrum. Its columns are fixed and no design curve
 * stands behind them.
 */
export function isValueTable(kind: string) {
    return kind === 'weight' || kind === 'gain' || kind === 'pulse';
}

// Kinds whose quantities come as a set: Ψ with Δ, and a pulse's intensity with
// its phase.
const PAIRED_KINDS = new Set(['ellipsometry', 'pulse']);

/** An empty table for a new curve of `kind`; Ψ and Δ come as a pair, as do intensity and phase. */
export function emptyTable(kind: CurveKind): Table {
    const quantities = PAIRED_KINDS.has(kind) ? KIND_QUANTITIES[kind as keyof typeof KIND_QUANTITIES] : [KIND_QUANTITIES[kind as keyof typeof KIND_QUANTITIES][0]!];
    const table: Table = {
        kind, xUnit: X_UNITS.NM, columns: quantities.map(quantity => newColumn(kind, quantity)),
        rows: [], fixed: isValueTable(kind),
    };
    return { ...table, rows: Array.from({ length: NEW_TABLE_ROWS }, () => emptyRow(table)) };
}

// A stored value in a unit that converts it, with the binary rounding of the
// round trip taken off, so a value read as 12.3 % or typed as -2.8 dB comes
// back as 12.3 or -2.8. Percent is a product and its error is relative,
// hidden by fifteen significant digits. dB, a loss in dB and OD are
// logarithms and their error is absolute, under 1e-14 dB anywhere from 0 to
// -60 dB, so fifteen significant digits of a small value such as -0.003 dB
// still show it; twelve decimals hide it, and no reading carries more.
const TIDY: Record<string, (shown: number) => number> = {
    '%': shown => Number(shown.toPrecision(15)),
    dB: shown => Number(shown.toFixed(12)),
    // + 0 turns the −0 of a point with no loss into 0.
    loss: shown => Number(shown.toFixed(12)) + 0,
    OD: shown => Number(shown.toFixed(12)),
};

function shownValue(value: number, unit: string) {
    const shown = fromStored(value, unit);
    return TIDY[unit] && Number.isFinite(shown) ? TIDY[unit]!(shown) : shown;
}

/**
 * The table an existing curve opens as: its wavelengths in nm, which is how
 * they are stored, and its values in the unit they were read or typed in:
 * percent for a curve whose file held percent, dB or OD for a curve typed in
 * one of those. Opening and applying with no edit gives the curve back as it
 * was.
 */
export function tableFromCurve(curve: { quantity: string; yTypedUnit?: string; yWasPercent?: boolean; name?: string; x?: number[]; y?: number[]; source?: string }, kind: CurveKind): Table {
    const unit = kind === 'ellipsometry' ? 'deg' : curveTypedUnit(curve) || (curve.yWasPercent ? '%' : 'fraction');
    const column = { quantity: curve.quantity, unit, name: curve.name || '' };
    const count = Math.min(curve.x?.length || 0, curve.y?.length || 0);
    const rows = [];
    for (let index = 0; index < count; index++) rows.push([curve.x![index]!, shownValue(curve.y![index]!, unit)]);
    return { kind, xUnit: X_UNITS.NM, columns: [column], rows, fixed: true, source: curve.source };
}

/** Points [[λ nm, value]] as a value table of `kind` (isValueTable). */
export function tableFromPoints(kind: CurveKind, points: number[][] | null | undefined): Table {
    const rows = (points || []).map(row => [Number(row[0]), Number(row[1])]);
    const table = { kind, xUnit: X_UNITS.NM, columns: [newColumn(kind)], rows, fixed: true };
    return rows.length ? table : emptyTable(kind);
}

/** An Integral Values source or detector table, [[λ nm, weight]], as an editor table. */
export function tableFromWeights(weights: number[][] | null | undefined) {
    return tableFromPoints('weight', weights);
}

/**
 * A Pulse Analysis spectrum as an editor table, as it was typed or read:
 * { xUnit, rows: [[x, intensity, phase]], source }, a phase that was left out
 * being NaN. With no rows it is an empty pulse table.
 */
export function tableFromPulseSpectrum(spectrum: { rows?: number[][]; xUnit?: string; source?: string } | null | undefined): Table {
    const base = emptyTable('pulse');
    if (!spectrum?.rows?.length) return base;
    const rows = spectrum.rows.map(row => [0, 1, 2].map(at => (Number.isFinite(row[at]) ? Number(row[at]) : NaN)));
    return { ...base, xUnit: spectrum.xUnit || X_UNITS.NM, rows, source: spectrum.source };
}

function withRows(table: Table, rows: number[][]): Table {
    return rows === table.rows ? table : { ...table, rows };
}

/**
 * Set cells to numbers: `cells` is [{ rowIdx, colKey, value }]. A cell past
 * the last row is skipped. Each changed row is copied once however many of
 * its cells change.
 */
export function setCells(table: Table, cells: CellEdit[]) {
    if (!cells.length) return table;
    const rows = table.rows.slice();
    const copied = new Set<number>();
    for (const { rowIdx, colKey, value } of cells) {
        const row = rows[rowIdx];
        const column = columnIndex(colKey);
        if (!row || Object.is(row[column], value)) continue;
        if (!copied.has(rowIdx)) { rows[rowIdx] = row.slice(); copied.add(rowIdx); }
        rows[rowIdx]![column] = value;
    }
    return copied.size ? withRows(table, rows) : table;
}

/** Empty the given cells, [{ rowIdx, colKey }]. */
export function clearCells(table: Table, cells: Cell[]) {
    return setCells(table, cells.map(cell => ({ ...cell, value: NaN })));
}

/** `count` empty rows inserted before row `at`. */
export function insertRows(table: Table, at: number, count = 1) {
    const rows = table.rows.slice();
    const index = Math.max(0, Math.min(at, rows.length));
    rows.splice(index, 0, ...Array.from({ length: Math.max(1, count) }, () => emptyRow(table)));
    return withRows(table, rows);
}

/** The table without the rows whose indices are in `rowIdxs`. */
export function deleteRows(table: Table, rowIdxs: Iterable<number>) {
    const drop = new Set(rowIdxs);
    return withRows(table, table.rows.filter((_, index) => !drop.has(index)));
}

/** The table grown with empty rows until it has `count` of them. */
export function withRowCount(table: Table, count: number) {
    if (table.rows.length >= count) return table;
    const added = Array.from({ length: count - table.rows.length }, () => emptyRow(table));
    return withRows(table, [...table.rows, ...added]);
}

/** A value column added after the last, of the last column's quantity and unit. */
export function addColumn(table: Table) {
    const last = table.columns[table.columns.length - 1];
    const column = last ? { ...last, name: '' } : newColumn(table.kind);
    return {
        ...table,
        columns: [...table.columns, column],
        rows: table.rows.map(row => [...row, NaN]),
    };
}

/** The table without value column `index`; the last one stays. */
export function removeColumn(table: Table, index: number) {
    if (table.columns.length <= 1) return table;
    return {
        ...table,
        columns: table.columns.filter((_, at) => at !== index),
        rows: table.rows.map(row => row.filter((_, at) => at !== index + 1)),
    };
}

/** Value column `index` with `patch` applied; a new quantity keeps the unit it can. */
export function setColumn(table: Table, index: number, patch: Partial<Column>) {
    const column = table.columns[index];
    if (!column) return table;
    const next = { ...column, ...patch };
    next.unit = unitForQuantity(next.quantity, next.unit)!;
    if (column.quantity === next.quantity && column.unit === next.unit && column.name === next.name) return table;
    const columns = table.columns.slice();
    columns[index] = next;
    return { ...table, columns };
}

export function setXUnit(table: Table, xUnit: string) {
    return table.xUnit === xUnit ? table : { ...table, xUnit };
}

/**
 * The rows in ascending wavelength. A row with no wavelength goes last, and
 * rows of equal wavelength keep their order.
 */
export function sortedRows(rows: number[][]) {
    const keyed = rows.map((row, index) => ({ row, index, x: Number.isFinite(row[0]) ? row[0]! : Infinity }));
    keyed.sort((a, b) => a.x - b.x || a.index - b.index);
    return keyed.map(entry => entry.row);
}

/**
 * A computed value kept to twelve significant digits, so a step of 0.1 writes
 * 0.3 and not the 0.30000000000000004 binary arithmetic produces.
 */
export function tidy(value: number) {
    return Number(value.toPrecision(12));
}

/** The text a cell shows and copies: the number as typed, or nothing. */
export function cellText(value: number) {
    return Number.isFinite(value) ? String(value) : '';
}

/**
 * The rows of value column `index` that hold both a wavelength and a value,
 * as { x, y, rows } in table order; `rows` are their indices in the table.
 */
export function columnSeries(table: Table, index: number) {
    const series: { x: number[]; y: number[]; rows: number[] } = { x: [], y: [], rows: [] };
    table.rows.forEach((row, rowIdx) => {
        if (!Number.isFinite(row[0]) || !Number.isFinite(row[index + 1])) return;
        series.x.push(row[0]!);
        series.y.push(row[index + 1]!);
        series.rows.push(rowIdx);
    });
    return series;
}
