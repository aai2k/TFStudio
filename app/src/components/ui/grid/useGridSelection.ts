import React from 'react';
/**
 * Which cells of a table are selected, held the way a spreadsheet holds them:
 * one focused cell, the rectangle from an anchor cell to it, and any cells
 * added with Ctrl. A click focuses a cell, Shift stretches the rectangle to
 * it, Ctrl adds or removes it, and a drag begun on a cell grows the rectangle
 * over the cells the pointer crosses.
 *
 * Every handler is built once and reads the selection, and the options it was
 * given, through a ref at the moment it is called. A table can then hand the
 * handlers to memoised rows and a change of selection redraws only the rows it
 * touches; see the merit table's useTableSelection.js for why that matters.
 *
 *   grid     the table's model from gridModel.js
 *   options  read at call time:
 *     hasRow(rowIdx)     whether the row exists to be selected
 *     onPick(rowIdx, alone, colKey)  a click, Shift click, Ctrl click or arrow
 *                        chose the cell in that row and column; `alone` when
 *                        that cell is now all that is selected, as after a
 *                        plain click or arrow
 *     onRowDrag(rowIdx)  a drag begun with beginDrag('rows') entered a row
 */
import { NO_CELLS, cellKey } from './gridModel.ts';
import type { Anchor, Cell, Range, Selection } from './gridModel.ts';
type Grid = { cellRange: (anchor: Anchor | null, focus: Cell | null) => Range | null; selectedCells: (selection: Selection) => Cell[] };
type Options = { hasRow: (rowIdx: number) => boolean; onPick?: (rowIdx: number, alone: boolean, colKey: string) => void; onRowDrag?: (rowIdx: number) => void };
type Live = { grid: Grid; options: Options; focusCell: Cell | null; anchorCell: Cell | null; extraCells: Set<string>; range: Range | null };
type Setters = { focusCell: React.Dispatch<React.SetStateAction<Cell | null>>; anchorCell: React.Dispatch<React.SetStateAction<Anchor | null>>; extraCells: React.Dispatch<React.SetStateAction<Set<string>>> };
type DragMode = 'rows' | 'cells' | null;
type Ctx = { live: React.MutableRefObject<Live>; set: Setters; dragging: React.MutableRefObject<DragMode> };

const { useState, useEffect, useMemo, useRef } = React;

// The handlers below take `ctx`: the live selection and options, the state
// setters, and the ref holding what a held button is dragging over: 'rows'
// from a row-number column, 'cells' from a cell, null when nothing is held.

const exists = (ctx: Ctx, rowIdx: number) => ctx.live.current.options.hasRow(rowIdx);
const picked = (ctx: Ctx, rowIdx: number, alone: boolean, colKey: string) => ctx.live.current.options.onPick?.(rowIdx, alone, colKey);

// The focus moves with nothing else selected, and nothing is reported.
function place(ctx: Ctx, rowIdx: number, colKey: string) {
    const cell = { rowIdx, colKey };
    ctx.set.focusCell(cell);
    ctx.set.anchorCell(cell);
    ctx.set.extraCells(NO_CELLS);
}

// A plain click or an arrow: one cell, nothing else selected.
function focusAt(ctx: Ctx, rowIdx: number, colKey: string) {
    if (!exists(ctx, rowIdx)) return;
    place(ctx, rowIdx, colKey);
    picked(ctx, rowIdx, true, colKey);
}

// Shift: the rectangle from the anchor grows to the cell.
function extendTo(ctx: Ctx, rowIdx: number, colKey: string) {
    if (!ctx.live.current.anchorCell) focusAt(ctx, rowIdx, colKey);
    else if (exists(ctx, rowIdx)) {
        ctx.set.focusCell({ rowIdx, colKey });
        picked(ctx, rowIdx, false, colKey);
    }
}

// Ctrl: what is selected stays, the cell joins or leaves it, and becomes the
// focus and the anchor for the next Shift.
function toggleCell(ctx: Ctx, rowIdx: number, colKey: string) {
    if (!exists(ctx, rowIdx)) return;
    const { grid, range, focusCell, extraCells } = ctx.live.current;
    const kept = new Set(extraCells);
    for (const cell of grid.selectedCells({ range, extraCells: [], focus: focusCell })) {
        kept.add(cellKey(cell.rowIdx, cell.colKey));
    }
    const key = cellKey(rowIdx, colKey);
    if (kept.has(key)) kept.delete(key); else kept.add(key);
    const cell = { rowIdx, colKey };
    ctx.set.extraCells(kept);
    ctx.set.focusCell(cell);
    ctx.set.anchorCell(cell);
    picked(ctx, rowIdx, false, colKey);
}

// A rectangle set as given, with no check that its rows exist and nothing
// reported: a fill that adds rows selects them in the same step that adds them,
// before the table holding them is drawn.
function placeRange(ctx: Ctx, anchor: Anchor, focus: Cell) {
    ctx.set.anchorCell(anchor);
    ctx.set.focusCell(focus);
    ctx.set.extraCells(NO_CELLS);
}

// A whole rectangle at once, as a click on a row or column header picks it.
function selectRange(ctx: Ctx, anchor: Cell, focus: Cell) {
    if (!exists(ctx, focus.rowIdx)) return;
    placeRange(ctx, { ...anchor, fromHeader: true }, focus);
    picked(ctx, focus.rowIdx, false, focus.colKey);
}

// A press on a cell: Shift stretches the rectangle to it, Ctrl adds or removes
// it, and a plain press focuses it and starts a drag that grows the rectangle
// over the cells the pointer crosses.
function pressCell(ctx: Ctx, rowIdx: number, colKey: string, event: React.MouseEvent) {
    if (event.button !== 0) return;
    if (event.shiftKey) { event.preventDefault(); extendTo(ctx, rowIdx, colKey); }
    else if (event.ctrlKey || event.metaKey) { event.preventDefault(); toggleCell(ctx, rowIdx, colKey); }
    else { focusAt(ctx, rowIdx, colKey); ctx.dragging.current = 'cells'; }
}

// A cell drag passes over a row that reports no column unchanged.
function dragOver(ctx: Ctx, rowIdx: number, colKey: string | null) {
    const mode = ctx.dragging.current;
    if (mode === 'rows') ctx.live.current.options.onRowDrag?.(rowIdx);
    else if (mode === 'cells' && colKey) extendTo(ctx, rowIdx, colKey);
}

function selectionHandlers(live: Ctx['live'], set: Setters, dragging: Ctx['dragging']) {
    const ctx = { live, set, dragging };
    return {
        place: (rowIdx: number, colKey: string) => place(ctx, rowIdx, colKey),
        focusAt: (rowIdx: number, colKey: string) => focusAt(ctx, rowIdx, colKey),
        extendTo: (rowIdx: number, colKey: string) => extendTo(ctx, rowIdx, colKey),
        toggleCell: (rowIdx: number, colKey: string) => toggleCell(ctx, rowIdx, colKey),
        placeRange: (anchor: Cell, focus: Cell) => placeRange(ctx, anchor, focus),
        selectRange: (anchor: Cell, focus: Cell) => selectRange(ctx, anchor, focus),
        collapseRange: () => {
            set.anchorCell(live.current.focusCell);
            set.extraCells(NO_CELLS);
        },
        clearCells: () => {
            set.anchorCell(null);
            set.extraCells(NO_CELLS);
            set.focusCell(null);
        },
        beginDrag: (mode: DragMode) => { dragging.current = mode; },
        pressCell: (rowIdx: number, colKey: string, event: React.MouseEvent) => pressCell(ctx, rowIdx, colKey, event),
        dragOver: (rowIdx: number, colKey: string | null) => dragOver(ctx, rowIdx, colKey),
    };
}

export function useGridSelection(grid: Grid, options: Options) {
    const [focusCell, setFocusCell] = useState<Cell | null>(null);
    const [anchorCell, setAnchorCell] = useState<Anchor | null>(null);
    const [extraCells, setExtraCells] = useState(NO_CELLS);
    const tableRef = useRef<HTMLElement>(null);
    const dragging = useRef<DragMode>(null);

    // A drag ends wherever the button is released, inside the table or not,
    // and a torn-off window has a document of its own.
    useEffect(() => {
        const doc = tableRef.current?.ownerDocument || document;
        const end = () => { dragging.current = null; };
        doc.addEventListener('mouseup', end);
        return () => doc.removeEventListener('mouseup', end);
    }, []);

    const range = useMemo(() => grid.cellRange(anchorCell, focusCell), [grid, anchorCell, focusCell]);

    const live = useRef<Live>({ grid, options, focusCell, anchorCell, extraCells, range });
    live.current = { grid, options, focusCell, anchorCell, extraCells, range };
    const set = useMemo(() => ({
        focusCell: setFocusCell, anchorCell: setAnchorCell, extraCells: setExtraCells,
    }), []);
    const handlers = useMemo(() => selectionHandlers(live, set, dragging), [set]);

    return { focusCell, setFocusCell, anchorCell, extraCells, range, tableRef, ...handlers };
}
