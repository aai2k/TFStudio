/**
 * The curve editor's table. Only the rows over the pane are drawn
 * (ui/virtualRows.js): a 1 nm scan from 200 to 2500 nm is 2300 rows, and an
 * imported curve opens here. Cells select, copy and paste the way the merit
 * function table's do, through the shared grid model, and the selection's
 * fill handle carries its values on down or up, as a spreadsheet's does
 * (ui/grid/useFillDrag.js). The heading, where each column's unit and
 * quantity are set, is TableHead.js; with more columns than the pane fits,
 * the table scrolls sideways.
 */
import { CellInput } from '../../../ui/grid/CellInput.js';
import { fillHandle, fillLabel, fillOutlineStyle } from '../../../ui/grid/fillHandleView.js';
import { filledRows } from '../../../ui/grid/gridFill.js';
import { useVirtualRows, virtualBody } from '../../../ui/virtualRows.js';
import { X_KEY, cellText, columnIndex, columnKeys, gridFor } from './curveTable.js';
import { TableHead, columnLayout, columnSpan } from './TableHead.js';
import { valueProblem, xProblem } from './units.js';
import type { ComponentProps, CSSProperties, MouseEvent, RefObject } from 'react';
import type { Table } from './curveTable.js';
import type { ColumnLayout } from './TableHead.js';
import type { useCurveEditor } from './useCurveEditor.js';
import type { editorLabels } from './editorLabels.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Editor = ReturnType<typeof useCurveEditor>;
type Colors = ComponentProps<typeof TableHead>['c'] & { bg: string; error?: string };
type Props = { editor: Editor; labels: ReturnType<typeof editorLabels>; c: Colors; ce: typeof en.curveEditor };
type View = { editor: Editor; c: Colors; ce: Props['ce']; table: Table; keys: string[]; layout: ColumnLayout; grid: ReturnType<typeof gridFor>; fill: ReturnType<typeof fillView> };

const { createElement: h, useEffect, useRef } = React;

export const ROW_HEIGHT = 22;

// Arrow keys move a focused cell that may be outside the drawn rows, and a row
// that is not drawn cannot be scrolled to by the browser, so the pane is moved
// to it. The sticky header covers the top of the pane and is measured.
function useRowInView(paneRef: RefObject<HTMLElement | null>, headRef: RefObject<HTMLTableSectionElement | null>, rowIdx: number | null | undefined) {
    useEffect(() => {
        const pane = paneRef.current;
        if (!pane || rowIdx == null) return;
        const header = headRef.current?.offsetHeight || 0;
        const top = rowIdx * ROW_HEIGHT;
        if (top < pane.scrollTop) pane.scrollTop = top;
        else if (header + top + ROW_HEIGHT > pane.scrollTop + pane.clientHeight) {
            pane.scrollTop = header + top + ROW_HEIGHT - pane.clientHeight;
        }
    }, [rowIdx]);
}

// With more columns than the pane fits the table scrolls sideways, and a cell
// the keys move to is brought into view that way too. Column `at + 1` of the
// layout is the cell's, the row numbers being column 0.
function useColumnInView(paneRef: RefObject<HTMLElement | null>, layout: ColumnLayout, keys: string[], colKey: string | null | undefined) {
    useEffect(() => {
        const pane = paneRef.current;
        const at = keys.indexOf(colKey!);
        if (!pane || at < 0) return;
        const span = columnSpan(layout, at + 1, Math.max(pane.clientWidth, layout.minWidth));
        if (span.left < pane.scrollLeft) pane.scrollLeft = span.left;
        else if (span.right > pane.scrollLeft + pane.clientWidth) pane.scrollLeft = span.right - pane.clientWidth;
    }, [colKey]);
}

function cellProblem(table: Table, colKey: string, value: number) {
    if (colKey === X_KEY) return xProblem(value);
    const column = table.columns[columnIndex(colKey) - 1];
    return valueProblem(column!.quantity, column!.unit, value);
}

function cellStyle(c: Colors, state: { focused: boolean; selected: boolean; problem: string | null }): CSSProperties {
    const { focused, selected, problem } = state;
    return {
        height: ROW_HEIGHT, padding: '0 6px', textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden',
        fontVariantNumeric: 'tabular-nums', cursor: 'cell', userSelect: 'none',
        borderBottom: `1px solid ${c.border}55`, borderRight: `1px solid ${c.border}55`,
        backgroundColor: focused ? c.accent + '66' : selected ? c.accent + '33' : 'transparent',
        outline: focused ? `1px solid ${c.accent}` : 'none', outlineOffset: -1,
        color: problem ? (c.error || '#ef5350') : c.text,
        fontWeight: problem ? 600 : 400,
    };
}

function editingCell(view: View, rowIdx: number, colKey: string) {
    const { editor, c } = view;
    const { actions, editCell } = editor;
    return h('td', { key: colKey, style: { height: ROW_HEIGHT, padding: '0 2px' } },
        h(CellInput, {
            initValue: editCell!.initValue, typed: editCell!.typed, c,
            onCommit: draft => actions.commitEdit(rowIdx, colKey, draft),
            onCancel: actions.cancelEdit,
            onNavigate: direction => actions.navigate(rowIdx, colKey, direction),
        }));
}

// A cell's part in the fill handle: its piece of the outline while a drag is
// on, and the handle itself on the selection's corner cell.
function fillPart(view: View, rowIdx: number, colKey: string) {
    const { fill, c, ce } = view;
    const outline = fillOutlineStyle(c, fill.outline, rowIdx, colKey);
    const corner = fill.handle?.rowIdx === rowIdx && fill.handle.colKey === colKey;
    if (!corner) return { style: outline, handle: null };
    return { style: { ...outline, position: 'relative' }, handle: fillHandle(c, ce.fillHandleTip, fill.begin) };
}

function valueCell(view: View, row: number[], rowIdx: number, colKey: string, selectedColumns: string[] | null) {
    const { editor, c, ce, table } = view;
    const { sel, actions, editCell } = editor;
    if (editCell?.rowIdx === rowIdx && editCell.colKey === colKey) return editingCell(view, rowIdx, colKey);
    const value = row[columnIndex(colKey)]!;
    const problem = cellProblem(table, colKey, value);
    const focused = sel.focusCell?.rowIdx === rowIdx && sel.focusCell.colKey === colKey;
    const fill = fillPart(view, rowIdx, colKey);
    return h('td', {
        key: colKey,
        title: problem ? ce.cellProblems[problem] : undefined,
        onMouseDown: event => sel.pressCell(rowIdx, colKey, event),
        onMouseEnter: () => sel.dragOver(rowIdx, colKey),
        onDoubleClick: () => actions.startEdit(rowIdx, colKey, null),
        style: { ...cellStyle(c, { focused, selected: !!selectedColumns?.includes(colKey), problem }), ...fill.style },
    }, cellText(value), fill.handle);
}

// The empty cell each row has under the + Column heading.
const addColumnCell = (view: View) => view.layout.adds && h('td', { key: 'add' });

function tableRow(view: View, row: number[], rowIdx: number) {
    const { editor, c, keys, grid } = view;
    const selectedColumns = grid.selectedColumnsForRow(
        { range: editor.sel.range, extraCells: editor.sel.extraCells }, rowIdx);
    return h('tr', { key: rowIdx, style: { height: ROW_HEIGHT } },
        h('td', {
            onMouseDown: event => { event.preventDefault(); editor.actions.selectRow(rowIdx, event.shiftKey); },
            style: {
                padding: '0 6px', textAlign: 'right', color: c.textDim, fontSize: 10, userSelect: 'none',
                cursor: 'e-resize', borderBottom: `1px solid ${c.border}55`, background: c.bg,
            },
        }, rowIdx + 1),
        keys.map(colKey => valueCell(view, row, rowIdx, colKey, selectedColumns)),
        addColumnCell(view));
}

// A row past the table's end, drawn while the fill handle is dragged; the
// fill adds it on release if the fill reaches it.
function blankRow(view: View, rowIdx: number) {
    const { c, keys, fill } = view;
    return h('tr', { key: rowIdx, style: { height: ROW_HEIGHT } },
        h('td', { style: { background: c.bg } }),
        keys.map(colKey => h('td', {
            key: colKey, style: { height: ROW_HEIGHT, padding: 0, ...fillOutlineStyle(c, fill.outline, rowIdx, colKey) },
        })),
        addColumnCell(view));
}

// While the fill handle is dragged, empty rows are drawn under the table down
// to the fill's reach and a pane's height beyond it, so the pointer can go
// below the last row and the pane can scroll on.
function drawnRows(rows: number[][], drag: Editor['fill']['drag']) {
    if (!drag) return rows;
    const reached = drag.reach && !drag.reach.up ? filledRows(drag.source, drag.reach).last + 1 : 0;
    const count = Math.max(rows.length, reached) + drag.blankRows;
    return rows.concat(new Array(count - rows.length).fill(null));
}

// What the cells need of the fill handle: the corner it sits on, unless a cell
// is being typed into, the press that starts its drag, and the outline of the
// cells a drag in progress will fill.
function fillView(editor: Editor, begin: (event: MouseEvent<HTMLDivElement>) => void) {
    const { source, drag } = editor.fill;
    const handle = source && !editor.editCell
        ? { rowIdx: source.rowEnd, colKey: source.colKeys[source.colKeys.length - 1]! } : null;
    const outline = drag?.reach ? { ...filledRows(drag.source, drag.reach), colKeys: drag.source.colKeys } : null;
    return { handle, outline, begin };
}

/**
 * A click on the # heading selects every cell, on a column's heading the
 * column, and on a row's number the row.
 *
 *   editor   useCurveEditor.js
 *   labels   editorLabels.js
 */
export function CurveGrid({ editor, labels, c, ce }: Props) {
    const { table, sel, editCell, fill } = editor;
    const keys = columnKeys(table);
    const layout = columnLayout(table, labels, ce);
    const items = drawnRows(table.rows, fill.drag);
    const virtual = useVirtualRows(items.length, ROW_HEIGHT);
    const headRef = useRef<HTMLTableSectionElement | null>(null);
    useRowInView(virtual.paneRef, headRef, sel.focusCell?.rowIdx);
    useColumnInView(virtual.paneRef, layout, keys, sel.focusCell?.colKey);
    const beginFill = (event: MouseEvent<HTMLDivElement>) => fill.begin(event, {
        pane: virtual.paneRef.current!, header: headRef.current?.offsetHeight || 0, rowHeight: ROW_HEIGHT,
    });
    const view = { editor, c, ce, table, keys, layout, grid: gridFor(table), fill: fillView(editor, beginFill) };
    return h('div', {
        ref: sel.tableRef, tabIndex: 0, onKeyDown: editor.onKeyDown,
        style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', outline: 'none' },
    },
        h('div', {
            ref: virtual.paneRef, onScroll: virtual.onScroll,
            style: { flex: 1, minHeight: 0, overflow: 'auto' },
        },
            h('table', {
                style: {
                    width: '100%', minWidth: layout.minWidth, borderCollapse: 'collapse', tableLayout: 'fixed',
                    fontSize: 11.5, fontFamily: 'system-ui, -apple-system, sans-serif',
                },
            },
                h('colgroup', null,
                    layout.widths.map((width, index) => h('col', { key: index, style: width ? { width } : undefined }))),
                h(TableHead, { editor, labels, c, ce, headRef }),
                h('tbody', null, virtualBody(items,
                    { first: virtual.first, end: virtual.end, keep: editCell?.rowIdx ?? -1 },
                    ROW_HEIGHT, layout.widths.length,
                    (row, rowIdx) => (row ? tableRow(view, row, rowIdx) : blankRow(view, rowIdx)))),
            ),
        ),
        fillLabel(c, fill.drag, fill.label),
    );
}
