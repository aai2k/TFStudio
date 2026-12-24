import { isBlank } from '../../../../../utils/physics/optimizer.js';
import { ctrlChordChar } from '../../../../../utils/misc/keyChords.js';
import {
    beginEdit, collapseRange, isPrintableEditKey, isTextControl, moveHorizontal, moveTab, moveVertical,
} from '../../../../ui/grid/gridKeys.js';
import {
    cellText, clipboardScope, copyCellText, pasteIntoCell, rangeText, selectionText,
} from './cellClipboard.js';
import { copySelectedOperands, pasteOperands } from './operandClipboard.js';
import { navigationTarget, rowsOfSelection, tableGrid } from './selectionModel.js';
import type { Cell, Range, Selection } from '../../../../ui/grid/gridModel.js';
import type { TableEnvironments } from './tableEnvironments.js';
type PasteContext = Parameters<typeof pasteIntoCell>[0];
type Row = PasteContext['operands'][number];
type Event = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'target' | 'preventDefault'>;
type Table = { operands: Row[]; selectedIds: Set<string>; focusCell: Cell | null; range: Range | null; extraCells: Selection['extraCells']; environments: TableEnvironments | null; onDelete: (ids: string[]) => void; onDuplicate?: (ids: string[]) => void; setSelIds: (ids: Set<string>) => void; clearCells: () => void; focusAfterRemoval: (rowIdx: number, colKey: string) => void };
type Context = Table & PasteContext & { editCell: Cell | null; setEditCell: (cell: Cell | null) => void; onInsertAt?: (index: number) => void; isMathPct: (op: Row) => boolean; startEdit: (rowIdx: number, colKey: string, value: string | null) => void; focusAt: (rowIdx: number, colKey: string) => void; extendTo?: (rowIdx: number, colKey: string) => void; collapseRange?: () => void; navigate: (rowIdx: number, colKey: string, direction: string) => void; event: Event };

export function keyComboOf(event: Event) {
    const chord = event.shiftKey ? null : ctrlChordChar(event);
    if (chord && 'cdvx'.includes(chord)) return `Ctrl+${chord}`;
    return event.key === 'F2' ? 'Enter' : event.key;
}

/*
 * The row actions, from the keys, the right-click menu or the toolbar, each on
 * the rows rowsOfSelection names. The cell selection goes with them, so no
 * cell stays lit on rows that the action moves up or the copies push down.
 *
 *   table  { operands, selectedIds, focusCell, range, extraCells, environments,
 *            onDelete, onDuplicate, setSelIds, clearCells, focusAfterRemoval }
 */

/**
 * Delete removes rows, never a value: a number cell cannot be left empty.
 * A focused cell's column keeps the focus, on the row that moves up into the
 * first removed row's place. Returns whether there was anything to delete.
 */
export function deleteSelectedRows(table: Table) {
    const { operands, focusCell } = table;
    const ids = rowsOfSelection(operands, table);
    if (ids.length === 0) return false;
    const removed = new Set(ids);
    const first = operands.findIndex(op => removed.has(op.id));
    table.onDelete(ids);
    table.setSelIds(new Set());
    table.clearCells();
    if (focusCell) table.focusAfterRemoval(first, focusCell.colKey);
    return true;
}

/** Keep the rows and their selection until the clipboard accepts the copy. */
export async function cutSelectedRows(table: Table & Pick<PasteContext, 'rowsAreCurrent'>) {
    const ids = rowsOfSelection(table.operands, table);
    if (!ids.length) return;
    const copied = await copySelectedOperands(table.operands as Parameters<typeof copySelectedOperands>[0], new Set(ids), table.environments);
    if (copied && table.rowsAreCurrent()) deleteSelectedRows(table);
}

/** Duplicate puts a copy after each row. */
export function duplicateSelectedRows(table: Table) {
    const ids = rowsOfSelection(table.operands, table);
    if (ids.length === 0 || !table.onDuplicate) return;
    table.onDuplicate(ids);
    table.clearCells();
}

function deleteRows(ctx: Context) {
    if (deleteSelectedRows(ctx)) ctx.event.preventDefault();
}

// Backspace opens the focused value cell's editor with its text cleared, as a
// spreadsheet does: Type opens its picker with an empty search, a cell holding
// a value out of a list, such as Pol, opens its list, and a dash opens
// nothing. A row selection has no cell to clear, and the on/off mark is not a
// value.
function clearAndEdit(ctx: Context) {
    if (!ctx.focusCell || !tableGrid(ctx.environments).columns.includes(ctx.colKey)) return;
    ctx.event.preventDefault();
    ctx.startEdit(ctx.rowIdx, ctx.colKey, '');
}

function insertRow(ctx: Context) {
    ctx.event.preventDefault();
    if (ctx.onInsertAt) {
        const index = ctx.event.shiftKey ? ctx.rowIdx + 1 : ctx.rowIdx;
        ctx.onInsertAt(index);
    }
}

function duplicateRows(ctx: Context) {
    ctx.event.preventDefault();
    duplicateSelectedRows(ctx);
}

// The operand list as gridKeys.js reads a table.
function gridMoves(ctx: Context) {
    return {
        ...ctx,
        rowCount: ctx.operands.length,
        stepTarget: (direction: string) => navigationTarget(ctx.operands, ctx.rowIdx, ctx.colKey, direction, tableGrid(ctx.environments)),
    };
}

// Rows to copy: the selection, or the focused row when nothing is selected.
function rowsToCopy(ctx: Context) {
    if (ctx.selectedIds.size > 0) return ctx.selectedIds;
    const focused = ctx.operands[ctx.rowIdx];
    return new Set(focused ? [focused.id] : []);
}

// The scope a key press acts on. The focused row is what decides whether its
// column carries a value at all, so it goes in with the focus.
function scopeOf(ctx: Context) {
    return clipboardScope({
        op: ctx.operands[ctx.rowIdx], focusCell: ctx.focusCell, selectedIds: ctx.selectedIds,
        environments: ctx.environments,
    });
}

// Whether more than the focused cell is selected: a rectangle, or cells
// gathered with Ctrl.
function hasCellSelection(ctx: Context) {
    return !!ctx.range || !!(ctx.extraCells && ctx.extraCells.size);
}

function copyRows(ctx: Context) {
    ctx.event.preventDefault();
    const { operands, integralPresets, isMathPct, environments = null } = ctx;
    if (ctx.extraCells?.size) {
        const focus = { rowIdx: ctx.rowIdx, colKey: ctx.colKey };
        const selection = { range: ctx.range, extraCells: ctx.extraCells, focus };
        copyCellText(selectionText(operands, selection, isMathPct, integralPresets, environments));
        return;
    }
    if (ctx.range) {
        copyCellText(rangeText(operands, ctx.range, isMathPct, integralPresets, environments));
        return;
    }
    const scope = scopeOf(ctx);
    if (scope === 'cell') {
        const op = operands[ctx.rowIdx];
        copyCellText(cellText(op!, ctx.colKey, isMathPct(op!), { operands, integralPresets, environments }));
    } else if (scope === 'rows') {
        copySelectedOperands(operands as Parameters<typeof copySelectedOperands>[0], rowsToCopy(ctx), environments);
    }
}

function pasteRows(ctx: Context) {
    ctx.event.preventDefault();
    const scope = scopeOf(ctx);
    if (hasCellSelection(ctx) || scope === 'cell') {
        pasteIntoCell(ctx);
        return;
    }
    if (scope === 'rows') pasteOperands(ctx, ctx.rowIdx + 1);
}

function cutRows(ctx: Context) {
    ctx.event.preventDefault();
    cutSelectedRows(ctx);
}

const KEY_ACTIONS: Record<string, (ctx: Context) => void> = {
    Delete: deleteRows,
    Backspace: clearAndEdit,
    Insert: insertRow,
    'Ctrl+d': duplicateRows,
    ArrowDown: ctx => moveVertical(gridMoves(ctx) as Parameters<typeof moveVertical>[0], 1),
    ArrowUp: ctx => moveVertical(gridMoves(ctx) as Parameters<typeof moveVertical>[0], -1),
    ArrowRight: ctx => moveHorizontal(gridMoves(ctx) as Parameters<typeof moveHorizontal>[0], 'right'),
    ArrowLeft: ctx => moveHorizontal(gridMoves(ctx) as Parameters<typeof moveHorizontal>[0], 'left'),
    Enter: beginEdit as unknown as (ctx: Context) => void,
    Tab: moveTab as unknown as (ctx: Context) => void,
    Escape: collapseRange as unknown as (ctx: Context) => void,
    'Ctrl+c': copyRows,
    'Ctrl+v': pasteRows,
    'Ctrl+x': cutRows,
};

export function runKeyAction(actionKey: string, ctx: Context) {
    const action = KEY_ACTIONS[actionKey];
    if (action) {
        action(ctx);
        return true;
    }
    return false;
}

// A key typed on a comment row anywhere but its Type cell starts its comment,
// as a key typed on a text cell starts that cell's value: the comment becomes
// the key, and its input takes the focus for the keys that follow. The key goes
// in through the edit alone, so it cannot also reach the input once that has
// the focus.
function typeIntoComment(ctx: Omit<Context, 'event' | 'rowIdx' | 'colKey'>, event: Event, rowIdx: number) {
    event.preventDefault();
    ctx.onEdit(ctx.operands[rowIdx]!.id, 'comment', event.key);
    ctx.setEditCell({ rowIdx, colKey: 'comment' });
}

export function doKeyDown(ctx: Omit<Context, 'event' | 'rowIdx' | 'colKey'>, event: Event & Pick<KeyboardEvent, 'currentTarget'>) {
    const { editCell, focusCell, selectedIds, operands, startEdit } = ctx;
    // A box that takes typing, a cell's editor or a comment, takes every key.
    if (editCell || isTextControl(event.target)) return;
    const rowIdx = focusCell?.rowIdx ?? operands.findIndex(op => selectedIds.has(op.id));
    const combo = keyComboOf(event);
    if (!operands[rowIdx]) {
        // Cut can leave the table empty. Only whole rows have a destination then.
        if (event.target === event.currentTarget && combo === 'Ctrl+v') {
            event.preventDefault();
            pasteOperands(ctx, operands.length, { requireRows: true });
        }
        return;
    }
    const colKey = focusCell?.colKey ?? 'type';
    const handled = runKeyAction(combo, { ...ctx, event, rowIdx, colKey });
    if (handled || !isPrintableEditKey(event)) return;
    if (isBlank(operands[rowIdx]?.type) && focusCell?.colKey !== 'type') typeIntoComment(ctx, event, rowIdx);
    else startEdit(rowIdx, colKey, event.key);
}
