/** Shared numeric spreadsheet: virtual rows, block selection, editing and drag fill. */
import { CellInput } from './CellInput.js';
import { fillHandle, fillLabel, fillOutlineStyle } from './fillHandleView.js';
import { filledRows } from './gridFill.js';
import { useVirtualRows, virtualBody } from '../virtualRows.js';
import type { createGridModel, Cell, Range } from './gridModel.js';
import type { useGridSelection } from './useGridSelection.js';
import type { useFillDrag } from './useFillDrag.js';
import type { CSSProperties, KeyboardEventHandler, MouseEvent, ReactNode, RefObject } from 'react';
declare const React: typeof import('react');

export type ColumnLayout = { widths: (number | null)[]; minWidth: number };
export type EditCell = Cell & { typed: boolean; initValue: string };
type Colors = { bg: string; text: string; border: string; panel: string; accent: string; textDim: string; error?: string };
type Editor = {
    sel: ReturnType<typeof useGridSelection>;
    fill: ReturnType<typeof useFillDrag> & { source: Range | null; label: string[] };
    editCell: EditCell | null;
    onKeyDown: KeyboardEventHandler<HTMLDivElement>;
    actions: {
        commitEdit(rowIdx: number, colKey: string, text: string): void;
        cancelEdit(): void;
        navigate(rowIdx: number, colKey: string, direction: string): void;
        startEdit(rowIdx: number, colKey: string, typed: string | null): void;
        selectRow(rowIdx: number, shift: boolean): void;
    };
};
type Props<Row> = {
    editor: Editor; c: Colors; rows: Row[]; grid: ReturnType<typeof createGridModel<Row>>;
    layout: ColumnLayout; fillTip: string;
    renderHead: (ref: RefObject<HTMLTableSectionElement | null>) => ReactNode;
    cellText: (row: Row, key: string) => string;
    problem: (row: Row, key: string) => string | null;
    trailing?: (rowIdx: number) => ReactNode;
    paneStyle?: CSSProperties;
    below?: (ref: RefObject<HTMLElement | null>) => ReactNode;
    onPaste?: React.ClipboardEventHandler<HTMLDivElement>;
    onCopy?: React.ClipboardEventHandler<HTMLDivElement>;
    onCut?: React.ClipboardEventHandler<HTMLDivElement>;
};
type View<Row> = Props<Row> & { keys: string[]; fill: ReturnType<typeof fillView> };

const { createElement: h, useEffect, useRef } = React;
export const ROW_HEIGHT = 22;

/**
 * Where column `index` of `layout.widths` lies across a table `tableWidth` px
 * wide, as { left, right } in px: the value columns share what the columns of
 * fixed width leave, equally, as a fixed table layout divides it.
 */
export function columnSpan(layout: ColumnLayout, index: number, tableWidth: number) {
    const fixed = layout.widths.reduce<number>((sum, width) => sum + (width || 0), 0);
    const shared = layout.widths.filter(width => !width).length;
    const share = shared ? Math.max(0, tableWidth - fixed) / shared : 0;
    const widthAt = (at: number) => layout.widths[at] || share;
    let left = 0;
    for (let at = 0; at < index; at++) left += widthAt(at);
    return { left, right: left + widthAt(index) };
}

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

function editingCell<Row>(view: View<Row>, rowIdx: number, colKey: string) {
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
function fillPart<Row>(view: View<Row>, rowIdx: number, colKey: string) {
    const { fill, c, fillTip } = view;
    const outline = fillOutlineStyle(c, fill.outline, rowIdx, colKey);
    const corner = fill.handle?.rowIdx === rowIdx && fill.handle.colKey === colKey;
    if (!corner) return { style: outline, handle: null };
    return { style: { ...outline, position: 'relative' }, handle: fillHandle(c, fillTip, fill.begin) };
}

function valueCell<Row>(view: View<Row>, row: Row, rowIdx: number, colKey: string, selectedColumns: string[] | null) {
    const { editor, c } = view;
    const { sel, actions, editCell } = editor;
    if (editCell?.rowIdx === rowIdx && editCell.colKey === colKey) return editingCell(view, rowIdx, colKey);
    const problem = view.problem(row, colKey);
    const focused = sel.focusCell?.rowIdx === rowIdx && sel.focusCell.colKey === colKey;
    const fill = fillPart(view, rowIdx, colKey);
    return h('td', {
        key: colKey,
        title: problem ?? undefined,
        'aria-selected': focused || !!selectedColumns?.includes(colKey),
        onMouseDown: event => sel.pressCell(rowIdx, colKey, event),
        onMouseEnter: () => sel.dragOver(rowIdx, colKey),
        onDoubleClick: () => actions.startEdit(rowIdx, colKey, null),
        style: { ...cellStyle(c, { focused, selected: !!selectedColumns?.includes(colKey), problem }), ...fill.style },
    }, view.cellText(row, colKey), fill.handle);
}

function tableRow<Row>(view: View<Row>, row: Row, rowIdx: number) {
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
        view.trailing && h('td', { key: 'end', style: { padding: 0, textAlign: 'center' } }, view.trailing(rowIdx)));
}

// A row past the table's end, drawn while the fill handle is dragged; the
// fill adds it on release if the fill reaches it.
function blankRow<Row>(view: View<Row>, rowIdx: number) {
    const { c, keys, fill } = view;
    return h('tr', { key: rowIdx, style: { height: ROW_HEIGHT } },
        h('td', { style: { background: c.bg } }),
        keys.map(colKey => h('td', {
            key: colKey, style: { height: ROW_HEIGHT, padding: 0, ...fillOutlineStyle(c, fill.outline, rowIdx, colKey) },
        })),
        view.trailing && h('td', { key: 'end' }));
}

// While the fill handle is dragged, empty rows are drawn under the table down
// to the fill's reach and a pane's height beyond it, so the pointer can go
// below the last row and the pane can scroll on.
function drawnRows<Row>(rows: Row[], drag: Editor['fill']['drag']) {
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

export function Spreadsheet<Row>(props: Props<Row>) {
    const { editor, c, rows, grid, layout } = props;
    const { sel, editCell, fill } = editor;
    const keys = grid.columns;
    const items = drawnRows(rows, fill.drag);
    const virtual = useVirtualRows(items.length, ROW_HEIGHT);
    const headRef = useRef<HTMLTableSectionElement | null>(null);
    useRowInView(virtual.paneRef, headRef, sel.focusCell?.rowIdx);
    useColumnInView(virtual.paneRef, layout, keys, sel.focusCell?.colKey);
    const beginFill = (event: MouseEvent<HTMLDivElement>) => fill.begin(event, {
        pane: virtual.paneRef.current!, header: headRef.current?.offsetHeight || 0, rowHeight: ROW_HEIGHT,
    });
    const view = { ...props, keys, fill: fillView(editor, beginFill) };
    return h('div', {
        ref: sel.tableRef, tabIndex: 0,
        onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
            editor.onKeyDown(event);
            // A spreadsheet undo must not also undo the last change to the design.
            if (event.defaultPrevented) event.stopPropagation();
        },
        onPaste: props.onPaste, onCopy: props.onCopy, onCut: props.onCut,
        style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', outline: 'none' },
    },
        h('div', {
            ref: virtual.paneRef, onScroll: virtual.onScroll,
            style: { flex: 1, minHeight: 0, overflow: 'auto', ...props.paneStyle },
        },
            h('table', {
                style: {
                    width: '100%', minWidth: layout.minWidth, borderCollapse: 'collapse', tableLayout: 'fixed',
                    fontSize: 11.5, fontFamily: 'system-ui, -apple-system, sans-serif',
                },
            },
                h('colgroup', null,
                    layout.widths.map((width, index) => h('col', { key: index, style: width ? { width } : undefined }))),
                props.renderHead(headRef),
                h('tbody', null, virtualBody(items,
                    { first: virtual.first, end: virtual.end, keep: editCell?.rowIdx ?? -1 },
                    ROW_HEIGHT, layout.widths.length,
                    (row, rowIdx) => (row ? tableRow(view, row, rowIdx) : blankRow(view, rowIdx)))),
            ),
        ),
        fillLabel(c, fill.drag, fill.label),
        props.below?.(virtual.paneRef),
    );
}
