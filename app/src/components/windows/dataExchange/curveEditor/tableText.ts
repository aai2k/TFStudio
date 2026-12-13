/**
 * Text into and out of a curve editor table: a file read whole, a block pasted
 * at the selection, and the table written as CSV.
 *
 * Text is read by the Measured Spectra importer's parser, parseSpectrumTable,
 * which finds the delimiter and a decimal comma in the text itself and takes
 * units and quantities from a header, so a table copied from Excel in a
 * comma-decimal locale reads the way the same table saved as a file imports.
 */
import {
    X_UNITS, detectDecimal, parseNumber, parseSpectrumTable, tableToCsv,
} from '../../../../utils/io/spectrumTable.js';
import { parseCellGrid } from '../../../ui/grid/gridModel.ts';
import {
    addColumn, columnIndex, gridFor, setCells, setColumn, setXUnit, withRowCount, X_KEY,
} from './curveTable.ts';
import { KIND_QUANTITIES, unitForQuantity } from './units.ts';
import { typeColumns } from '../measuredEllipsometry/model.js';
import type { Cell, Selection } from '../../../ui/grid/gridModel.ts';
import type { Table } from './curveTable.ts';

type ParsedColumn = { quantity: string; isAbsorbance: boolean; isPercent: boolean; name: string; values: number[] };
type Parsed = { ok: false; decimal: string; headerLines: string[] } | { ok: true; decimal: string; headerLines: string[]; columns: ParsedColumn[]; x: number[]; xUnit: string };
type Header = { xUnit: string | null; columns: ParsedColumn[] };
type Pasted = { grid: (number | undefined)[][]; header: Header | null };

// What a parsed column says it is, read the way each importer reads it. A
// spectrum column the parser could not type is T, and an absorbance column is
// T in optical density. Ψ and Δ are told apart as Measured Ellipsometry does.
function spectrumColumn(column: ParsedColumn) {
    if (column.isAbsorbance) return { quantity: 'T', unit: 'OD' };
    const quantity = KIND_QUANTITIES.spectrum.includes(column.quantity) ? column.quantity : 'T';
    return { quantity, unit: column.isPercent ? '%' : 'fraction' };
}

function parsedColumns(kind: string, columns: ParsedColumn[]): { quantity: string; unit: string }[] {
    if (kind === 'weight') return columns.map(() => ({ quantity: 'W', unit: 'rel' }));
    if (kind === 'gain') return columns.map(() => ({ quantity: 'G', unit: 'gain' }));
    if (kind === 'ellipsometry') {
        return typeColumns(columns).map(quantity => ({ quantity: quantity || 'PSI', unit: 'deg' }));
    }
    return columns.map(spectrumColumn);
}

function baseName(fileName: string) {
    return (fileName || '').replace(/\.[^.]+$/, '');
}

// The name the importers give a column of a file: the file's, and the column's
// own after it when the file holds several.
function columnName(fileName: string, parsed: { columns: ParsedColumn[] }, column: ParsedColumn) {
    const base = baseName(fileName);
    if (!base) return parsed.columns.length > 1 ? column.name : '';
    return parsed.columns.length > 1 ? `${base}: ${column.name}` : base;
}

/**
 * A file's table as an editor table, or { error } when it holds no table of
 * numbers. A table whose columns are fixed keeps them and takes the file's
 * first columns into them, in the file's unit where the quantity allows it.
 */
export function tableFromText(text: string, base: Table, fileName = '') {
    const parsed = parseSpectrumTable(text) as Parsed;
    if (!parsed.ok) return { error: 'parse' };
    const usable = parsed.columns.filter((column: ParsedColumn) => column.values.length === parsed.x.length);
    if (!usable.length) return { error: 'parse' };
    const read = parsedColumns(base.kind, usable).map((column, index) => ({
        ...column, name: columnName(fileName, parsed, usable[index]!),
    }));
    const columns = base.fixed
        ? base.columns.map((column, index) => ({
            ...column, unit: unitForQuantity(column.quantity, read[index]?.unit ?? column.unit) ?? column.unit,
        }))
        : read;
    const taken = usable.slice(0, columns.length);
    const rows = parsed.x.map((x: number, row: number) => [x, ...columns.map((_, index) => taken[index]?.values[row] ?? NaN)]);
    const xUnit = parsed.xUnit === X_UNITS.UNKNOWN ? X_UNITS.NM : parsed.xUnit;
    return { table: { ...base, xUnit, columns, rows, source: fileName || base.source } };
}

// A header's units for a pasted block: the wavelength unit when it names one,
// and what each value column is.
function headerUnits(parsed: Parsed): Header | null {
    if (!parsed.ok || !parsed.headerLines.length) return null;
    return {
        xUnit: parsed.xUnit === X_UNITS.UNKNOWN ? null : parsed.xUnit,
        columns: parsed.columns,
    };
}

// The numbers of a tab-separated block cell by cell, with the decimal mark the
// parser found for the whole text. A blank cell stays blank, so the cells keep
// the places they had in the spreadsheet they were copied from. Lines that hold
// no number, a header, are left out.
function tabbedGrid(text: string, decimal: string) {
    return parseCellGrid(text)
        .map(line => line.map(cell => parseNumber(cell, decimal)))
        .filter(line => line.some(Number.isFinite));
}

// A line of a comma-decimal column that is one mistyped number, such as
// "94..2": digits and number marks only, and no comma beyond the decimal one,
// so not a row of columns. Only a comma-decimal column needs this: the table
// parser would split its every value at the decimal comma.
function mistypedCell(line: string, decimal: string) {
    const commas = (line.match(/,/g) || []).length;
    return decimal === ',' && commas <= 1 && /^[-+]?[\d.,]*\d[\d.,]*([eE][-+]?\d+)?\s*%?$/.test(line);
}

// One number per line, read with the decimal mark found in the text, or null.
// A single cell or column copied from a spreadsheet in a comma-decimal locale
// arrives as "0,5" alone on its line, which a table parser would split into
// two columns, 0 and 5. A mistyped line stays a blank cell in its place rather
// than sending the whole column to the table parser.
function singleColumn(text: string) {
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const decimal = detectDecimal(text);
    const values = lines.map(line => parseNumber(line, decimal));
    const oneColumn = values.every((value, i) => Number.isFinite(value) || mistypedCell(lines[i]!, decimal));
    return values.some(Number.isFinite) && oneColumn ? values.map(value => [value]) : null;
}

/**
 * A pasted text as a grid of numbers, NaN for a blank cell, with the units a
 * header gives (null without one). A spreadsheet's clipboard is tab-separated
 * and is read cell by cell; other text, a CSV or a table copied from a file, is
 * read as the importer reads a file.
 */
export function readPastedText(text: string) {
    const column = text.includes('\t') ? null : singleColumn(text);
    if (column) return { grid: column, header: null };
    const parsed = parseSpectrumTable(text) as Parsed;
    const decimal = parsed.ok ? parsed.decimal : detectDecimal(text);
    const header = headerUnits(parsed);
    if (text.includes('\t') || !parsed.ok) return { grid: tabbedGrid(text, decimal), header };
    const grid = parsed.x.map((x: number, row: number) => [x, ...parsed.columns.map((column: ParsedColumn) => column.values[row])]);
    return { grid, header };
}

// Room for a block laid from the focused cell: rows, and on a table whose
// columns are not fixed, value columns.
function grownFor(table: Table, focus: Cell, grid: (number | '')[][]) {
    let grown = withRowCount(table, focus.rowIdx + grid.length);
    const width = Math.max(...grid.map(line => line.length));
    const needed = columnIndex(focus.colKey) + width - 1;
    while (!grown.fixed && grown.columns.length < needed) grown = addColumn(grown);
    return grown;
}

// A pasted header's units, taken when the block starts at the wavelength.
function withHeaderUnits(table: Table, header: Header | null, focus: Cell) {
    if (!header || focus.colKey !== X_KEY) return table;
    let next = header.xUnit ? setXUnit(table, header.xUnit) : table;
    parsedColumns(table.kind, header.columns).forEach((column: { quantity: string; unit: string }, index: number) => {
        if (index >= next.columns.length) return;
        const patch = next.fixed ? { unit: column.unit } : column;
        next = setColumn(next, index, patch);
    });
    return next;
}

/**
 * The table with a pasted block laid on it. Cells gathered with Ctrl take a
 * single value each; over a range the block repeats to fill it; from one cell
 * it is laid down and to the right, and the table grows to hold it.
 */
export function pasteIntoTable(table: Table, pasted: Pasted, selection: Selection) {
    const { range, extraCells, focus } = selection;
    const text: (number | '')[][] = pasted.grid.map(line =>
        line.map(value => value !== undefined && Number.isFinite(value) ? value : ''));
    if (!text.length || !focus) return table;
    const firstLine = text[0];
    if (text.length === 1 && firstLine?.length === 1 && extraCells?.size) {
        const cells = gridFor(table).selectedCells(selection);
        const value = firstLine[0]!;
        return value === '' ? table : setCells(table, cells.map(cell => ({ ...cell, value })));
    }
    const target = range ? table : grownFor(table, focus, text);
    const targets = gridFor(target).pasteTargets<number>({ grid: text, range, focus, rows: target.rows });
    const filled = setCells(target, targets.map(({ rowIdx, colKey, text: value }) => ({ rowIdx, colKey, value })));
    return range ? filled : withHeaderUnits(filled, pasted.header, focus);
}

const CSV_X_LABEL: Record<string, string> = {
    [X_UNITS.NM]: 'Wavelength (nm)',
    [X_UNITS.UM]: 'Wavelength (µm)',
    [X_UNITS.CM1]: 'Wavenumber (cm-1)',
    [X_UNITS.EV]: 'Photon energy (eV)',
};
const CSV_QUANTITY: Record<string, string> = {
    T: 'T', R: 'R', A: 'A', PSI: 'Psi', DEL: 'Delta', W: 'weight', G: 'gain_dB', I: 'intensity', PHI: 'phase',
};
const CSV_UNIT: Record<string, string> = { '%': ' (%)', fraction: '', dB: ' (dB)', OD: ' (OD)', deg: ' (deg)', rel: '', rad: ' (rad)' };

/**
 * The table as CSV, its column names written the way the importers read them
 * back: a T column in percent is headed "T (%)", one in density "T (OD)".
 */
export function tableCsv(table: Table) {
    return tableToCsv({
        x: table.rows.map(row => row[0]),
        xLabel: CSV_X_LABEL[table.xUnit] || CSV_X_LABEL[X_UNITS.NM],
        columns: table.columns.map((column, index) => ({
            name: `${column.name || CSV_QUANTITY[column.quantity]}${CSV_UNIT[column.unit] ?? ''}`,
            values: table.rows.map(row => row[index + 1]),
        })),
    });
}
