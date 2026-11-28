/**
 * Filling and changing selected cells, as OptiLayer's Column Editor and Grid
 * Generator do it.
 *
 * Fill writes a series down each selected column, top to bottom:
 *   constant    every cell a
 *   step        a, a + b, a + 2b, ...
 *   log         from a to b in equal ratios
 *   wavenumber  from a to b in equal steps of 1/V, so a wavelength column is
 *               spaced evenly in wavenumber
 * Change rewrites the values already there: by a percentage, V' = V(1 + p/100),
 * or by V' = a·V + b. An empty cell stays empty. Results go through `tidy`.
 */
import { columnIndex, setCells, tidy } from './curveTable.ts';
import type { Cell } from '../../../ui/grid/gridModel.ts';
import type { CellEdit, Table } from './curveTable.ts';
type Options = { mode: string; a: number; b: number };

const FILLS: Record<string, (a: number, b: number, count: number) => (index: number) => number> = {
    constant: a => () => a,
    step: (a, b) => index => a + index * b,
    log: (a, b, count) => index => (count > 1 ? a * (b / a) ** (index / (count - 1)) : a),
    wavenumber: (a, b, count) => index =>
        (count > 1 ? 1 / (1 / a + (index / (count - 1)) * (1 / b - 1 / a)) : a),
};

const bothPositive = (a: number, b: number) => a > 0 && b > 0;
const FILL_CHECKS: Record<string, (a: number, b: number) => boolean> = {
    constant: a => Number.isFinite(a),
    step: (a, b) => Number.isFinite(a) && Number.isFinite(b),
    log: bothPositive,
    wavenumber: bothPositive,
};

/** Why a fill cannot run with these numbers, or null. Log and wavenumber steps need a and b above zero. */
export function fillProblem({ mode, a, b }: Options) {
    const check = FILL_CHECKS[mode];
    if (!check) return 'mode';
    return check(a, b) ? null : (mode === 'log' || mode === 'wavenumber' ? 'positive' : 'number');
}

// The selected cells grouped by column, each column's rows in table order.
function cellsByColumn(cells: Cell[]) {
    const columns = new Map<string, number[]>();
    for (const cell of cells) {
        if (!columns.has(cell.colKey)) columns.set(cell.colKey, []);
        columns.get(cell.colKey)!.push(cell.rowIdx);
    }
    for (const rows of columns.values()) rows.sort((x, y) => x - y);
    return columns;
}

/** The values a fill writes down `count` cells of one column, top to bottom. */
export function fillSeries(options: Options, count: number) {
    const valueAt = FILLS[options.mode]!(options.a, options.b, count);
    return Array.from({ length: count }, (_, index) => tidy(valueAt(index)));
}

/** The table with each selected column filled by `mode`; see the top of the file. */
export function fillCells(table: Table, cells: Cell[], options: Options) {
    if (fillProblem(options)) return table;
    const edits: CellEdit[] = [];
    for (const [colKey, rows] of cellsByColumn(cells)) {
        const values = fillSeries(options, rows.length);
        rows.forEach((rowIdx, index) => edits.push({ rowIdx, colKey, value: values[index]! }));
    }
    return setCells(table, edits);
}

const CHANGES: Record<string, (a: number, b: number) => (value: number) => number> = {
    percent: a => value => value * (1 + a / 100),
    linear: (a, b) => value => a * value + b,
};

/** Why a change cannot run with these numbers, or null. */
export function changeProblem({ mode, a, b }: Options) {
    if (!CHANGES[mode]) return 'mode';
    const numbers = mode === 'percent' ? [a] : [a, b];
    return numbers.every(Number.isFinite) ? null : 'number';
}

/** What a change makes of one value. */
export function changedValue(options: Options, value: number) {
    return tidy(CHANGES[options.mode]!(options.a, options.b)(value));
}

/** The table with the values in the selected cells changed; empty cells stay empty. */
export function changeCells(table: Table, cells: Cell[], options: Options) {
    if (changeProblem(options)) return table;
    const edits: CellEdit[] = [];
    for (const { rowIdx, colKey } of cells) {
        const value = table.rows[rowIdx]?.[columnIndex(colKey)];
        if (Number.isFinite(value)) edits.push({ rowIdx, colKey, value: changedValue(options, value!) });
    }
    return setCells(table, edits);
}
