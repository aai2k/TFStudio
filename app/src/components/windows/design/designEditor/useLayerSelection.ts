import type { Dispatch, SetStateAction, RefObject, PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type Layer = { id: string; material: string; thickness: number; locked?: boolean; [key: string]: unknown };
type Cell = { id: string; column: string };
type Ref<T> = { current: T };
type Options = { extend?: boolean };
type Ctx = { displayedLayers: Layer[]; selectedId: string | null; selectedIds: Set<string>; activeColumn: string; cellAnchor: Cell | null; anchorRef: Ref<string | null>; drag: Ref<{ moved: boolean } | null>; dragEnded: Ref<boolean>; containerRef: RefObject<HTMLElement | null>; reveal: (container: HTMLElement | null, id: string) => void; setSelectedIds: Dispatch<SetStateAction<Set<string>>>; setActiveColumn: Dispatch<SetStateAction<string>>; setCellAnchor: Dispatch<SetStateAction<Cell | null>>; setSelectedId: (value: string | null) => void };
import { useWindowCopy, useWindowSession } from '../../windowSession.js';
import { designEditorSession, selectedLayerIds } from './sessionState.js';
import { ROW_NUMBER, isCellColumn, layerCellRange, sidewaysColumn } from './layerCells.js';
import { isTextControl } from '../../../ui/grid/gridKeys.js';

const { useLayoutEffect, useMemo, useRef, useState } = React;

/*
 * The handlers below take `ctx`: the table's rows in display order, the
 * selection as last rendered, its setters, and `anchorRef`, the row a Shift
 * range grows from. It stays put for a run of Shift-clicks or Shift+Arrows, so
 * extending twice covers both steps rather than re-anchoring on the row
 * reached last.
 */

function selectOnly(ctx: Ctx, id: string | null) {
    ctx.anchorRef.current = id || null;
    ctx.setCellAnchor(null);
    ctx.setSelectedIds(new Set(id ? [id] : []));
    ctx.setSelectedId(id || null);
}

// The rows from the anchor row to row `index`, focused on `index`. False when
// either is not in the table.
function extendRows(ctx: Ctx, index: number) {
    const { displayedLayers, anchorRef } = ctx;
    const row = displayedLayers[index];
    const anchor = displayedLayers.findIndex(layer => layer.id === anchorRef.current);
    if (!row || anchor < 0) return false;
    const [start, end] = anchor < index ? [anchor, index] : [index, anchor];
    ctx.setSelectedIds(new Set(displayedLayers.slice(start, end + 1).map(layer => layer.id)));
    ctx.setSelectedId(row.id);
    return true;
}

// Shift from a cell: the rectangle grows from its corner, the focused cell
// when there is no rectangle yet, to the cell in `column` of row `index`. The
// rows it spans are not selected as rows; the focus moves to the cell reached.
function extendCells(ctx: Ctx, index: number, column: string) {
    const row = ctx.displayedLayers[index];
    if (!row) return;
    const corner = ctx.cellAnchor || { id: ctx.selectedId, column: ctx.activeColumn };
    selectOnly(ctx, row.id);
    ctx.setActiveColumn(column);
    if (!corner.id) return;
    ctx.anchorRef.current = corner.id;
    ctx.setCellAnchor(corner as Cell);
}

// Whole layers chosen at once, as a paste of layers or a drag leaves them: the
// rows are selected as rows and the focus goes to the row number.
function selectRows(ctx: Ctx, ids: Iterable<string>, focusId: string) {
    ctx.anchorRef.current = focusId;
    ctx.setCellAnchor(null);
    ctx.setActiveColumn(ROW_NUMBER);
    ctx.setSelectedIds(new Set(ids));
    ctx.setSelectedId(focusId);
}

// Up and Down: the focus moves to row `index` in the same column. With
// `extend` the rectangle of cells grows to it, or on the row number the run
// of rows.
function focusRow(ctx: Ctx, index: number, { extend = false }: Options = {}) {
    const row = ctx.displayedLayers[index];
    if (!row) return;
    if (extend && isCellColumn(ctx.activeColumn)) extendCells(ctx, index, ctx.activeColumn);
    else if (!extend || !extendRows(ctx, index)) selectOnly(ctx, row.id);
    requestAnimationFrame(() => ctx.reveal(ctx.containerRef.current, row.id));
}

// Left and Right move the focus along the focused row and give up any
// rectangle; with Shift they stretch the rectangle sideways instead.
function moveSideways(ctx: Ctx, delta: number, { extend = false }: Options = {}) {
    const index = ctx.displayedLayers.findIndex(layer => layer.id === ctx.selectedId);
    if (extend) {
        if (index >= 0 && isCellColumn(ctx.activeColumn)) {
            extendCells(ctx, index, sidewaysColumn(ctx.activeColumn, delta, true)!);
        }
        return;
    }
    if (index >= 0) selectOnly(ctx, ctx.selectedId);
    ctx.setActiveColumn(sidewaysColumn(ctx.activeColumn, delta)!);
}

// Escape gives up a rectangle for its focused cell. False with none drawn.
function collapseCells(ctx: Ctx) {
    if (!ctx.cellAnchor) return false;
    selectOnly(ctx, ctx.selectedId);
    return true;
}

// Ctrl adds the row to the selected rows or takes it out, never leaving none,
// and puts the focus on the row number. From a cell there are no selected rows
// to add to, so the row starts a selection of its own.
function toggleRow(ctx: Ctx, id: string) {
    const next = new Set(isCellColumn(ctx.activeColumn) ? [] : ctx.selectedIds);
    const removing = next.has(id) && next.size > 1;
    if (removing) next.delete(id);
    else next.add(id);
    selectRows(ctx, next, removing ? [...next].at(-1)! : id);
}

// A drag over the cells ends at the release of the button, wherever it is. A
// drag that crossed cells leaves `dragEnded` set until the click the release
// makes has gone by: released on another cell of the same row, that click
// lands on the row itself, and would select the row.
function endDrag(ctx: Ctx) {
    const drag = ctx.drag.current;
    ctx.drag.current = null;
    if (!drag?.moved) return;
    ctx.dragEnded.current = true;
    setTimeout(() => { ctx.dragEnded.current = false; }, 0);
}

// A press on a cell focuses it and starts a drag: each cell the pointer then
// crosses with the button held stretches the rectangle to it. A press in an
// open thickness editor is left to the editor, and one with Shift or Ctrl to
// the click it makes.
const plainPress = (event: ReactPointerEvent<HTMLElement>) => event.button === 0 && ![event.shiftKey, event.ctrlKey, event.metaKey].some(Boolean);

function pressCell(ctx: Ctx, id: string, column: string, event: ReactPointerEvent<HTMLElement>) {
    if (!plainPress(event) || isTextControl(event.target)) return;
    selectOnly(ctx, id);
    ctx.setActiveColumn(column);
    ctx.drag.current = { moved: false };
    const end = () => endDrag(ctx);
    event.currentTarget.ownerDocument.addEventListener('pointerup', end, { once: true });
}

function dragOver(ctx: Ctx, id: string, column: string, event: ReactPointerEvent<HTMLElement>) {
    if (!ctx.drag.current) return;
    if (!(event.buttons & 1)) { endDrag(ctx); return; }
    ctx.drag.current.moved = true;
    extendCells(ctx, ctx.displayedLayers.findIndex(layer => layer.id === id), column);
}

// A click in row `id`, on the cell in `column` or on the row number. Shift
// from a cell to a cell stretches the rectangle; any other Shift-click
// stretches the run of rows and moves the focus to the row number. Ctrl adds
// or removes the row. A plain click focuses what was clicked.
function clickRow(ctx: Ctx, id: string, event?: ReactMouseEvent<HTMLElement>, column = ROW_NUMBER) {
    const target = ctx.displayedLayers.findIndex(layer => layer.id === id);
    if (ctx.dragEnded.current) {
        ctx.dragEnded.current = false;
    } else if (event?.shiftKey && isCellColumn(column) && isCellColumn(ctx.activeColumn)) {
        extendCells(ctx, target, column);
    } else if (event?.shiftKey && extendRows(ctx, target)) {
        ctx.setCellAnchor(null);
        ctx.setActiveColumn(ROW_NUMBER);
    } else if (event?.ctrlKey || event?.metaKey) {
        toggleRow(ctx, id);
    } else {
        selectOnly(ctx, id);
        ctx.setActiveColumn(column);
    }
    ctx.containerRef.current?.focus();
}

// Each handler is built once and reads the selection when it is called, so the
// rows it is handed to keep their props from one render to the next. A focus
// moved from outside, by a paste of layers, a drag or a deleted row, gives up
// any rectangle of cells.
function selectionHandlers(live: Ref<Ctx>) {
    const ctx = () => live.current;
    return {
        setSelectedId: (id: string | null) => {
            ctx().setCellAnchor(null);
            ctx().setSelectedId(id);
        },
        selectOnly: (id: string | null) => selectOnly(ctx(), id),
        selectRows: (ids: Iterable<string>, focusId: string) => selectRows(ctx(), ids, focusId),
        focusDisplayIndex: (index: number, options?: Options) => focusRow(ctx(), index, options),
        moveColumn: (delta: number, options?: Options) => moveSideways(ctx(), delta, options),
        focusCell: (id: string, column: string) => {
            selectOnly(ctx(), id);
            ctx().setActiveColumn(column);
        },
        collapseCells: () => collapseCells(ctx()),
        selectAndFocus: (id: string, event?: ReactMouseEvent<HTMLElement>, column?: string) => clickRow(ctx(), id, event, column),
        pressCell: (id: string, column: string, event: ReactPointerEvent<HTMLElement>) => pressCell(ctx(), id, column, event),
        dragOver: (id: string, column: string, event: ReactPointerEvent<HTMLElement>) => dragOver(ctx(), id, column, event),
    };
}

/**
 * Which rows and cells of one side's layer table are selected.
 *
 * Rows: the selected layers and the focused one among them, kept per design
 * so opening a design again brings it back. Cells: the focused row's cell in
 * the active column, and the corner a rectangle of cells grows from, null while
 * there is no rectangle. With the active column on the row number no cell has
 * the focus and the selection is of whole layers, `rowsSelected`, the only
 * selection a row is drawn selected for (layerCells.js). A cell or a rectangle
 * of cells leaves the focused row alone selected.
 *
 * `actionIds` are the rows Delete and the thickness steps act on: the rows a
 * rectangle spans, as the merit table's row keys take the rows holding its
 * selected cells, or else the selected rows.
 *
 * `reveal(container, id)` scrolls a row into view.
 */
export function useLayerSelection({ displayedLayers, design, containerRef, reveal }: { displayedLayers: Layer[]; design: SavedDesign; containerRef: RefObject<HTMLElement | null>; reveal: Ctx["reveal"] }) {
    const [session, setSessionField] = useWindowSession(designEditorSession, design);
    const copy = useWindowCopy();
    const { selectedLayerId: selectedId, activeColumn } = session;
    const [selectedIds, setSelectedIds] = useState(() => new Set(selectedId ? [selectedId] : []));
    const [cellAnchor, setCellAnchor] = useState<Cell | null>(null);
    const anchorRef = useRef(selectedId || null);
    const drag = useRef<{ moved: boolean } | null>(null);
    const dragEnded = useRef(false);

    // Restore the focused layer before paint. A range and its anchor belong
    // to the previous table, even when both designs contain the same IDs.
    const previousDesign = useRef(design.id);
    useLayoutEffect(() => {
        const switched = previousDesign.current !== design.id;
        previousDesign.current = design.id;
        const focus = switched ? designEditorSession.peek(design, copy).selectedLayerId : selectedId;
        if (switched) {
            anchorRef.current = focus;
            drag.current = null;
            dragEnded.current = false;
            setCellAnchor(null);
        }
        setSelectedIds(current => selectedLayerIds(current, displayedLayers, focus, switched));
    }, [displayedLayers, selectedId, design.id, copy]);

    const live = useRef<Ctx>(null!);
    live.current = {
        displayedLayers, selectedId, selectedIds, activeColumn, cellAnchor, anchorRef, drag, dragEnded, containerRef, reveal,
        setSelectedIds, setCellAnchor,
        setActiveColumn: value => setSessionField('activeColumn', value),
        setSelectedId: value => setSessionField('selectedLayerId', value),
    };
    const handlers = useMemo(() => selectionHandlers(live), []);

    const { range, actionIds } = useMemo(() => {
        const cells = layerCellRange(displayedLayers, cellAnchor, selectedId ? { id: selectedId, column: activeColumn } : null);
        const spanned = cells && new Set(displayedLayers.slice(cells.rowStart, cells.rowEnd + 1).map(layer => layer.id));
        return { range: cells, actionIds: spanned || selectedIds };
    }, [displayedLayers, cellAnchor, selectedId, activeColumn, selectedIds]);

    return {
        selectedId, selectedIds, activeColumn, range, actionIds,
        rowsSelected: activeColumn === ROW_NUMBER, ...handlers,
    };
}
