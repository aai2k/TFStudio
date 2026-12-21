/**
 * The curve editor's state: the table and its undo history, the cell
 * selection (the shared grid's, ui/grid/useGridSelection.js) and the drag of
 * its fill handle (ui/grid/useFillDrag.js), the cell being typed into, the
 * tool panels' numbers and which panel is open, the plot's Y range, and the
 * line of notices under the table.
 *
 * The editor opens as a modal over the window that asked for it, so all of it
 * is component state and goes when the editor closes.
 */
import { useSpreadsheetFill } from '../../../ui/grid/useSpreadsheetFill.js';
import { useGridSelection } from '../../../ui/grid/useGridSelection.js';
import { columnKeys, gridFor, insertRows } from './curveTable.js';
import {
    clearSelected, commitCellEdit, copyCells, cutCells, deleteSelectedRows, fillDragLabel, fillDragged,
    insertRowsAbove, pasteCells, startCellEdit,
} from './editorActions.js';
import { spreadsheetKeys, spreadsheetNavigation } from '../../../ui/grid/spreadsheetKeys.js';
import type { EditCell } from '../../../ui/grid/Spreadsheet.js';
import { commitTable, redoTable, startHistory, undoTable } from '../../../ui/grid/history.js';
import {
    applyTable, changeSelected, dragPoint, fillSelected, importFile, resampleAll, smoothSelected, type ApplyCurve,
} from './toolActions.js';
import type { Editor } from './editorActions.js';
import type { Table } from './curveTable.js';
import type { History } from '../../../ui/grid/history.js';
import type { Dispatch, SetStateAction } from 'react';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Tools = { fill: { mode: string; value: number | null; first: number | null; step: number | null; last: number | null }; change: { mode: string; percent: number | null; a: number | null; b: number | null }; step: number; smooth: { window: number; order: number } };
type ToolEditor = Editor & { tools: Tools };
type KeyEvent = Parameters<ReturnType<typeof spreadsheetKeys>>[0];

const { useState, useRef, useCallback } = React;

// What the tool panels start with: blank numbers to fill and change by, a step
// of one unit of the wavelength column, and the 5-point quadratic smoothing of
// Savitzky and Golay's first table. A fill's first and last value are shared
// by the modes that take them, so changing the mode keeps them.
const INITIAL_TOOLS: Tools = {
    fill: { mode: 'step', value: null, first: null, step: null, last: null },
    change: { mode: 'percent', percent: null, a: null, b: null },
    step: 1,
    smooth: { window: 5, order: 2 },
};

function tableActions(ed: ToolEditor, setHistory: Dispatch<SetStateAction<History<Table>>>, setEditCell: Dispatch<SetStateAction<EditCell | null>>) {
    function moveHistory(step: (current: History<Table>) => History<Table>) {
        setHistory(step);
        setEditCell(null);
        // A toolbar button may become disabled. Keep the next shortcut in this table.
        ed.sel.tableRef.current?.focus({ preventScroll: true });
    }
    return {
        undo: () => moveHistory(undoTable),
        redo: () => moveHistory(redoTable),
        clear: () => clearSelected(ed),
        copy: () => copyCells(ed),
        cut: () => cutCells(ed),
        paste: () => pasteCells(ed),
        insertRows: () => insertRowsAbove(ed),
        deleteRows: () => deleteSelectedRows(ed),
        ...spreadsheetNavigation(ed.sel, columnKeys(ed.table), ed.table.rows.length,
            () => ed.edit(table => insertRows(table, table.rows.length, 1))),
        startEdit: (rowIdx: number, colKey: string, initChar: string | null) => startCellEdit(ed, rowIdx, colKey, initChar),
        commitEdit: (rowIdx: number, colKey: string, draft: string) => commitCellEdit(ed, rowIdx, colKey, draft),
        // Escape closes the cell's editor and gives the keys back to the table.
        cancelEdit: () => { setEditCell(null); ed.sel.tableRef.current?.focus(); },
        fill: () => fillSelected(ed),
        change: () => changeSelected(ed),
        resample: () => resampleAll(ed),
        smooth: () => smoothSelected(ed),
        importFile: () => importFile(ed),
        dragPoint: (meta: { opId: string }, result: { y0: number }) => dragPoint(ed, meta, result),
    };
}

// Escape on the table closes an open tool panel before it collapses the
// selection: the panel is what was opened last. `close` is null with no panel
// open, or while a cell is typed into, whose own editor takes the Escape.
function withPanelEscape(onKey: (event: KeyEvent) => void, close: (() => void) | null) {
    if (!close) return onKey;
    return (event: KeyEvent) => {
        if (event.key !== 'Escape') {
            onKey(event);
            return;
        }
        event.preventDefault();
        close();
    };
}

// The plot's Y range, { auto, min, max }, which opens on Auto, and `yEnds`,
// the ends the left axis was last drawn with. Clearing Auto starts the range
// from those ends, so the plot does not move when the box is cleared.
function useYRange() {
    const [yRange, setYRange] = useState<{ auto: boolean; min: number | null; max: number | null }>({ auto: true, min: null, max: null });
    const [yEnds, setYEnds] = useState<number[] | null>(null);
    const setYAuto = (auto: boolean) => setYRange(range => (auto
        ? { ...range, auto: true }
        : { auto: false, min: yEnds?.[0] ?? null, max: yEnds?.[1] ?? null }));
    const setYEnd = (end: 'min' | 'max', value: number | null) => setYRange(range => ({ ...range, [end]: value }));
    return { yRange, yEnds, setYEnds, setYAuto, setYEnd };
}

// The fill handle: the rectangle it sits on, its drag, and what the label by
// the pointer shows while it is dragged.
function useFillHandle(ed: ToolEditor) {
    const { table, sel } = ed;
    const fill = useSpreadsheetFill(gridFor(table), sel, table.rows.length,
        (from, reach, ctrl) => fillDragged(ed, from, reach, ctrl));
    return { ...fill, label: fillDragLabel(ed, fill.drag) };
}

/**
 * @param {object} props
 *   initialTable  the table the editor opens with (curveTable.js)
 *   onApply(table, { rebuild, reportError })  the applied table, rows by wavelength
 *   ce            t.curveEditor
 */
export function useCurveEditor({ initialTable, onApply, ce }: { initialTable: Table; onApply: ApplyCurve; ce: typeof en.curveEditor }) {
    const [history, setHistory] = useState(() => startHistory(initialTable));
    const [editCell, setEditCell] = useState<EditCell | null>(null);
    const [status, setStatus] = useState<{ tone: string; text: string } | null>(null);
    const [tools, setTools] = useState(INITIAL_TOOLS);
    const [panel, setPanel] = useState<string | null>(null);
    const [dragOn, setDragOn] = useState(true);
    const [sizes, setSizes] = useState([45, 55]);
    const [rebuild, setRebuild] = useState(true);
    const yAxis = useYRange();
    const table = history.present;
    const live = useRef<Table | null>(null);
    live.current = table;
    const sel = useGridSelection(gridFor(table), {
        hasRow: rowIdx => rowIdx >= 0 && rowIdx < live.current!.rows.length,
        onPick: () => sel.tableRef.current?.focus(),
    });
    const edit = useCallback((fn: (table: Table) => Table) => {
        setHistory(current => commitTable(current, fn(current.present)));
        setStatus(null);
    }, []);
    const notify = useCallback((tone: string, text: string) => setStatus({ tone, text }), []);
    const ed = {
        table, edit, sel, setEditCell, notify, ce, tools, clipboard: globalThis.navigator?.clipboard,
    };
    const actions = tableActions(ed, setHistory, setEditCell);
    const fill = useFillHandle(ed);
    const closePanel = panel && !editCell ? () => setPanel(null) : null;
    return {
        table, sel, fill, editCell, status, tools, setTools, panel, setPanel,
        dragOn, setDragOn, sizes, setSizes, rebuild, setRebuild, ...yAxis,
        canUndo: history.past.length > 0, canRedo: history.future.length > 0,
        actions, edit, onKeyDown: withPanelEscape(spreadsheetKeys(sel, columnKeys(table), table.rows.length, editCell, actions), closePanel),
        apply: () => applyTable(ed, onApply, { rebuild }),
    };
}
