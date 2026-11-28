import { tableColumns } from './operandViewModel.js';
import { contextMenuItems, menuScope, menuTargetFromEvent } from './contextMenuModel.js';
import { copySelectedOperands, pasteOperands } from './operandClipboard.js';
import { isHeaderOrComment, rowsOfSelection, tableGrid } from './selectionModel.js';
import { cutSelectedRows, deleteSelectedRows, duplicateSelectedRows } from './tableKeyboard.js';
import {
    cellText, copyCellText, pasteIntoCell, rangeText, selectionText,
} from './cellClipboard.js';
import type { MouseEvent } from 'react';
import type { Cell, Range, Selection } from '../../../../ui/grid/gridModel.js';
declare const React: typeof import('react');
type RowTable = Parameters<typeof deleteSelectedRows>[0];
type Paste = Parameters<typeof pasteIntoCell>[0];
type Table = Omit<RowTable, 'selectedIds'> & Omit<Paste, 'rowIdx' | 'colKey'> & { selIds: Set<string>; focusAt: (rowIdx: number, colKey: string) => void; selectRow: (id: string, shift: boolean, ctrl: boolean, keepFocus: boolean) => void; setFocusCell: (cell: Cell | null) => void; onInsertAt?: (index: number) => void; isMathPct: Parameters<typeof selectionText>[2]; te: Parameters<typeof contextMenuItems>[0]['te'] };
type Menu = { x: number; y: number; rowIdx: number; colKey: string };

const { useState, useCallback } = React;

// Whether the clicked cell is part of the cell selection, so a right-click on
// it keeps the selection instead of moving the focus.
function inCellSelection({ range, extraCells, focusCell, grid }: { range: Range | null; extraCells: Selection['extraCells']; focusCell: Cell | null; grid: ReturnType<typeof tableGrid> }, rowIdx: number, colKey: string) {
    return grid.selectedCells({ range, extraCells, focus: focusCell })
        .some(cell => cell.rowIdx === rowIdx && cell.colKey === colKey);
}

/**
 * Right-click menu state and actions for the operand table. The actions are
 * the keyboard's: the same clipboard scope, the same rows for Cut, Copy,
 * Duplicate and Delete, so a menu entry and its shortcut never disagree. A
 * click inside a rectangle of cells keeps it, and those entries then take
 * every row it holds a cell in.
 */
export function useTableContextMenu(table: Table) {
    const {
        operands, integralPresets, environments = null,
        selIds, setSelIds, focusCell, range, extraCells, clearCells, focusAfterRemoval,
        focusAt, selectRow, setFocusCell,
        onAdd, onInsertAt, onDuplicate, onDelete, onEdit, onEditMany, commitEdit, isMathPct, te,
    } = table;
    const [menu, setMenu] = useState<Menu | null>(null);
    const grid = tableGrid(environments);

    const onContextMenu = useCallback((event: MouseEvent) => {
        const target = menuTargetFromEvent(event, tableColumns(!!environments));
        if (!target) return;
        event.preventDefault();
        const op = operands[target.rowIdx];
        if (!op) return;
        // A click on a row outside the selection moves the focus there, the way
        // a left click would; a click inside the selection keeps it. A header
        // or comment row is never inside a rectangle of cells, having none.
        const keep = selIds.has(op.id)
            || (!isHeaderOrComment(op) && inCellSelection({ range, extraCells, focusCell, grid }, target.rowIdx, target.colKey));
        if (!keep) {
            // A comment or header row, or a cell that holds no value, is
            // selected as a row; a value cell takes the focus, the way a left
            // click gives it.
            if (target.colKey === 'num' || menuScope(op as Parameters<typeof menuScope>[0], target.colKey, new Set(), environments) !== 'cell') {
                selectRow(op.id, false, false, target.rowInput);
                setFocusCell(null);
            } else {
                focusAt(target.rowIdx, target.colKey);
            }
        }
        setMenu({ x: event.clientX, y: event.clientY, rowIdx: target.rowIdx, colKey: target.colKey });
    }, [operands, environments, grid, selIds, range, extraCells, focusCell, focusAt, selectRow, setFocusCell]);

    const closeMenu = useCallback(() => setMenu(null), []);

    if (!menu) return { menu: null, items: [], onContextMenu, closeMenu };

    const { rowIdx, colKey } = menu;
    const op = operands[rowIdx];
    const scope = menuScope(op as Parameters<typeof menuScope>[0], colKey, selIds, environments);
    const cells = grid.selectedCells({ range, extraCells, focus: { rowIdx, colKey } });
    const cellCount = scope === 'cell' ? cells.length : 0;
    const rowTable = {
        operands, selectedIds: selIds, focusCell, range, extraCells, environments,
        onDelete, onDuplicate, setSelIds, clearCells, focusAfterRemoval,
    };
    const ids = rowsOfSelection(operands, rowTable);
    const pasteCtx = {
        rowIdx, colKey, operands, integralPresets, environments, range, extraCells, commitEdit, onAdd, onEdit, onEditMany,
    };
    const copyCells = () => {
        const focus = { rowIdx, colKey };
        if (extraCells?.size) copyCellText(selectionText(operands, { range, extraCells, focus }, isMathPct, integralPresets, environments));
        else if (range) copyCellText(rangeText(operands, range, isMathPct, integralPresets, environments));
        else copyCellText(cellText(op!, colKey, isMathPct(op!), { operands, integralPresets, environments }));
    };
    const actions = {
        copyCell: copyCells,
        pasteCell: () => pasteIntoCell(pasteCtx),
        copyRows: () => copySelectedOperands(operands as Parameters<typeof copySelectedOperands>[0], new Set(ids), navigator.clipboard, environments),
        cutRows: () => cutSelectedRows(rowTable),
        pasteRows: () => pasteOperands(onAdd, rowIdx + 1, navigator.clipboard, environments),
        insertAt: (index: number) => onInsertAt!(index),
        duplicate: () => duplicateSelectedRows(rowTable),
        deleteRows: () => deleteSelectedRows(rowTable),
    };
    return {
        menu, onContextMenu, closeMenu,
        items: contextMenuItems({ te, scope, rowIdx, selectedCount: ids.length, cellCount, actions }),
    };
}
