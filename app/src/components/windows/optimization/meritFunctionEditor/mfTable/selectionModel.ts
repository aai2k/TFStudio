import { isBlank, isDmfs } from '../../../../../utils/physics/optimizer.js';
import {
    createGridModel, navigationTarget as gridNavigationTarget,
} from '../../../../ui/grid/gridModel.js';
import { COLS, editableColsForRow, rowCarries, tableColumns } from './operandViewModel.js';
import type { Cell, Range, Selection } from '../../../../ui/grid/gridModel.js';
import type { Paste } from '../../../../ui/grid/gridClipboard.js';

export type TableOperand = { id: string; type: string } & Record<string, unknown>;
export type RowSelection = { selectedIds: Set<string>; focusCell?: Cell | null; range?: Range | null; extraCells?: Selection['extraCells'] };
const editableColumns = editableColsForRow as (op: TableOperand) => string[];

/**
 * A DMFS header or a comment row: a row with no value cells, selected as a row
 * whenever the focus lands on it.
 */
export function isHeaderOrComment(op: TableOperand) {
    return isDmfs(op.type) || isBlank(op.type);
}

export function selectionAfterRowClick(options: { operands: TableOperand[]; previous: Set<string>; anchor: string | null; id: string; shift: boolean; ctrl: boolean }) {
    const { operands, previous, anchor, id, shift, ctrl } = options;
    if (shift && anchor) {
        const anchorIndex = operands.findIndex(op => op.id === anchor);
        const currentIndex = operands.findIndex(op => op.id === id);
        const low = Math.min(anchorIndex, currentIndex);
        const high = Math.max(anchorIndex, currentIndex);
        const next = new Set(operands.slice(low, high + 1).map(op => op.id));
        if (ctrl) previous.forEach(selectedId => next.add(selectedId));
        return { selectedIds: next, anchor };
    }
    if (ctrl) {
        const next = new Set(previous);
        next.has(id) ? next.delete(id) : next.add(id);
        return { selectedIds: next, anchor: id };
    }
    return { selectedIds: new Set([id]), anchor: id };
}

// The columns a rectangle of cells can span: the ones that hold a value a cell
// can carry through the clipboard, in table order.
const VALUE_COLUMNS = ['type', 'env', 'lambdaStart', 'lambdaEnd', 'aoi', 'pol', 'flag', 'target', 'weight'];
const valueColumns = (columns: { key: string }[]) => columns.map(col => col.key).filter(key => VALUE_COLUMNS.includes(key));

export const RANGE_COLUMNS = valueColumns(COLS);

/**
 * The operand table's grid. A cell the operand type does not carry shows a
 * dash: it can be reached and selected, copies as nothing and takes no paste.
 */
export const MF_GRID = createGridModel<TableOperand>(RANGE_COLUMNS, {
    carries: (op, colKey) => editableColumns(op).includes(colKey),
});

// The same table on a design with environments, with its Env column.
const MF_ENV_GRID = createGridModel<TableOperand>(valueColumns(tableColumns(true)), { carries: rowCarries });

/**
 * The grid of a table whose `environments` (tableEnvironments.js) are given,
 * which has an Env column, or of a table on a design with one environment.
 */
export function tableGrid(environments: object | null | undefined) {
    return environments ? MF_ENV_GRID : MF_GRID;
}

export const { cellRange, selectedCells, selectedColumnsForRow } = MF_GRID;

/**
 * The rows Delete, Cut and Duplicate act on, from the keys, the right-click
 * menu or the toolbar: the rows selected as rows, or else every row holding a
 * selected cell, the focused one included. A header or comment row has no
 * cells, so a rectangle drawn across one leaves it out.
 */
export function rowsOfSelection(operands: TableOperand[], { selectedIds, focusCell, range, extraCells }: RowSelection) {
    if (selectedIds.size > 0) return [...selectedIds];
    const ids = selectedCells({ range, extraCells, focus: focusCell })
        .map(cell => operands[cell.rowIdx])
        .filter((op): op is TableOperand => !!op && !isHeaderOrComment(op))
        .map(op => op.id);
    return [...new Set(ids)];
}

// A comment row's Type, then its comment. The comment spans every column right
// of Type and is reached as the first of them.
const COMMENT_ROW_COLUMNS = ['type', 'lambdaStart'];

/**
 * The cells an arrow key walks through on a row. Every value column counts,
 * a dash included, the way an empty spreadsheet cell can still be reached; a
 * header row has only its enable mark, a comment row its Type and comment.
 * `grid` is the table's (tableGrid).
 */
export function navigationColumns(op: TableOperand, grid = MF_GRID) {
    if (isBlank(op.type)) return COMMENT_ROW_COLUMNS;
    const editable = editableColumns(op);
    return editable.length === 1 ? editable : ['enabled', ...grid.columns];
}

/** The row-number column. The focus there selects its whole row. */
export const ROW_HEADER = 'num';

// On a comment row every column but Type is the comment, so a step sideways
// from any of them is a step from the comment. Up and down keep the column.
function sidewaysFrom(op: TableOperand, colKey: string, direction: string) {
    const sideways = direction === 'left' || direction === 'right';
    return sideways && isBlank(op.type) && colKey !== 'type' ? COMMENT_ROW_COLUMNS[1] : colKey;
}

// From the row number, Right goes to the row's first cell and Up and Down keep
// to the row numbers. There is nothing to its left.
function fromRowHeader(grid: { rowCount: number; columnsOf: (rowIdx: number) => string[] }, rowIdx: number, direction: string) {
    if (direction === 'left') return null;
    if (direction === 'right') return { rowIdx, colKey: grid.columnsOf(rowIdx)[0], focus: true };
    return gridNavigationTarget(grid, rowIdx, ROW_HEADER, direction);
}

/**
 * The cell an arrow or Tab moves to; see gridModel.js. Left from a row's first
 * cell goes on to its row number, which selects the whole row, rather than
 * back to the row above. `table` is the table's grid (tableGrid).
 */
export function navigationTarget(operands: TableOperand[], fromRowIdx: number, fromColKey: string, direction: string, table = MF_GRID) {
    const op = operands[fromRowIdx];
    if (!op) return null;
    const grid = { rowCount: operands.length, columnsOf: (rowIdx: number) => navigationColumns(operands[rowIdx]!, table) };
    if (fromColKey === ROW_HEADER) return fromRowHeader(grid, fromRowIdx, direction);
    const from = sidewaysFrom(op, fromColKey, direction);
    if (direction === 'left' && grid.columnsOf(fromRowIdx)[0] === from) {
        return { rowIdx: fromRowIdx, colKey: ROW_HEADER, focus: true };
    }
    return gridNavigationTarget(grid, fromRowIdx, from!, direction);
}

/** The cells a pasted grid of text lands on; see gridModel.js. `table` is the table's grid (tableGrid). */
export function pasteTargets<Value extends string | number>({ grid, range, focus, operands, table = MF_GRID }: Omit<Paste<TableOperand, Value>, 'rows'> & { operands: TableOperand[]; table?: typeof MF_GRID }) {
    return table.pasteTargets({ grid, range, focus, rows: operands });
}
