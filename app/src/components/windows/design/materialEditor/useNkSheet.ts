import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { continuedCells, filledRows, type Reach } from '../../../ui/grid/gridFill.js';
import { commitTable, redoTable, startHistory, undoTable } from '../../../ui/grid/history.js';
import { spreadsheetKeys, spreadsheetNavigation } from '../../../ui/grid/spreadsheetKeys.js';
import { useGridSelection } from '../../../ui/grid/useGridSelection.js';
import { useSpreadsheetFill } from '../../../ui/grid/useSpreadsheetFill.js';
import type { Range } from '../../../ui/grid/gridModel.js';
import type { EditCell } from '../../../ui/grid/Spreadsheet.js';
import { addedRow, cellText, changeCells, kGrid, nkGrid, pasteEdits, reduceRows, type NkRow, type PasteProblem } from './nkTable.js';
import type { MaterialDraft } from './materialDraft.js';

type Snapshot = { rows: NkRow[]; fit: MaterialDraft['dispersionFit'] };
export type SheetProps = {
    draft: MaterialDraft; onChange: (draft: MaterialDraft) => void; nextKey: () => number;
};

// Keep the fit with the table it describes. Save and Revert replace the rows from outside the grid.
function useTableHistory({ draft, onChange }: SheetProps) {
    const tabular = draft.type === 'tabular';
    const rows = tabular ? draft.rows : draft.kRows;
    const fit = tabular ? draft.dispersionFit : null;
    const history = useRef(startHistory<Snapshot>({ rows, fit }));
    if (history.current.present.rows !== rows || history.current.present.fit !== fit) {
        history.current = startHistory({ rows, fit });
    }
    function install(next: typeof history.current) {
        if (next === history.current) return;
        history.current = next;
        const { rows, fit } = next.present;
        onChange(tabular ? { ...draft, rows: rows as MaterialDraft['rows'], dispersionFit: fit } : { ...draft, kRows: rows });
    }
    // A commit and an Enter past the last row can both write before React renders again.
    const edit = (fn: (value: NkRow[]) => NkRow[]) => {
        const previous = history.current.present.rows;
        const result = fn(previous);
        if (result !== previous) install(commitTable(history.current, { rows: result, fit: null }));
    };
    return {
        rows, edit, canUndo: !!history.current.past.length, canRedo: !!history.current.future.length,
        undo: () => install(undoTable(history.current)), redo: () => install(redoTable(history.current)),
    };
}

type Sheet = ReturnType<typeof useTableHistory>;
type Selection = ReturnType<typeof useGridSelection>;
type Grid = typeof nkGrid;
const selected = (sel: Selection) => ({ range: sel.range, extraCells: sel.extraCells, focus: sel.focusCell });

function useDragFill({ rows, edit }: Sheet, grid: Grid, sel: Selection, nextKey: () => number) {
    const read = (index: number, key: string) => parseNumberStrict(cellText(rows[index], key));
    function apply(range: Range, reach: Reach, ctrl: boolean) {
        const cells = continuedCells(range, reach, read, ctrl);
        if (!cells.length) return;
        const edits = cells.map(cell => ({ ...cell, text: String(Number(cell.value.toPrecision(12))) }));
        edit(current => changeCells(current, edits, nextKey));
        const { first, last } = filledRows(range, reach);
        sel.placeRange({ rowIdx: reach.up ? range.rowEnd : range.rowStart, colKey: range.colKeys[0]! },
            { rowIdx: reach.up ? first : last, colKey: range.colKeys.at(-1)! });
        sel.tableRef.current?.focus();
    }
    const fill = useSpreadsheetFill(grid, sel, rows.length, apply);
    return { ...fill, label: [] };
}

function useClipboard(sheet: Sheet, grid: Grid, sel: Selection, nextKey: () => number, clear: () => void) {
    const [pasteProblem, setPasteProblem] = useState<PasteProblem | null>(null);
    useEffect(() => setPasteProblem(null), [sheet.rows, sel.focusCell]);
    function copy(event: ClipboardEvent) {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', grid.selectionText(sheet.rows, selected(sel), cellText));
        if (event.type === 'cut') clear();
    }
    function paste(event: ClipboardEvent) {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        const text = event.clipboardData.getData('text/plain');
        const edits = pasteEdits(grid, sheet.rows, selected(sel), text);
        if (!Array.isArray(edits)) return setPasteProblem(edits);
        setPasteProblem(null);
        sheet.edit(rows => changeCells(rows, edits, nextKey));
    }
    return { pasteProblem, clipboard: { onCopy: copy, onCut: copy, onPaste: paste } };
}

function rowActions(sheet: Sheet, grid: Grid, sel: Selection, nextKey: () => number) {
    const { rows, edit } = sheet;
    const selectedRows = () => new Set(grid.selectedCells(selected(sel)).map(cell => cell.rowIdx));
    // Keep the next undo shortcut in this table even if the clicked button disappears.
    const focus = () => sel.tableRef.current?.focus({ preventScroll: true });
    const reset = (change: () => void) => { sel.clearCells(); change(); focus(); };
    function remove(indices = selectedRows()) {
        if (indices.size) reset(() => edit(all => all.filter((_, i) => !indices.has(i))));
    }
    function insertRows() {
        const indices = selectedRows();
        const start = indices.values().next().value ?? rows.length;
        const empty = Array.from({ length: indices.size || 1 }, () => ({ _key: nextKey(), lam: '', n: '', k: '0' }));
        edit(all => [...all.slice(0, start), ...empty, ...all.slice(start)]);
        sel.place(start, 'lam');
    }
    const append = () => edit(all => [...all, addedRow(all, grid, nextKey())]);
    return {
        ...spreadsheetNavigation(sel, grid.columns, rows.length, append),
        add: () => { append(); sel.place(rows.length, 'lam'); focus(); },
        deleteRows: () => remove(), deleteOne: (i: number) => remove(new Set([i])), insertRows,
        undo: () => reset(sheet.undo), redo: () => reset(sheet.redo),
        reduce: (size: number) => reset(() => edit(all => reduceRows(all, size))),
        sort: () => reset(() => edit(all => [...all].sort((a, b) => parseNumberStrict(a.lam) - parseNumberStrict(b.lam)))),
        zeroK: () => {
            edit(all => all.every(row => row.k === '0') ? all : all.map(row => ({ ...row, k: '0' })));
            focus();
        },
    };
}

function useSheetSelection(grid: Grid, count: number) {
    const sel = useGridSelection(grid, {
        hasRow: i => i >= 0 && i < count, onPick: () => sel.tableRef.current?.focus({ preventScroll: true }),
    });
    useEffect(() => {
        if ((sel.range?.rowEnd ?? sel.focusCell?.rowIdx ?? -1) >= count) sel.clearCells();
    }, [count]);
    return sel;
}

export function useNkSheet(props: SheetProps) {
    const { nextKey } = props;
    const sheet = useTableHistory(props);
    const { rows, edit } = sheet;
    const grid = props.draft.type === 'tabular' ? nkGrid : kGrid;
    const [editCell, setEditCell] = useState<EditCell | null>(null);
    const sel = useSheetSelection(grid, rows.length);
    const fill = useDragFill(sheet, grid, sel, nextKey);
    const moves = rowActions(sheet, grid, sel, nextKey);
    const multiple = !!sel.range || sel.extraCells.size > 0;
    function write(text: string) {
        const edits = grid.selectedCells(selected(sel)).map(cell => ({ ...cell, text }));
        if (edits.length) edit(all => changeCells(all, edits, nextKey));
    }
    function startEdit(rowIdx: number, colKey: string, typed: string | null) {
        if (!rows[rowIdx]) return;
        if (!multiple) sel.place(rowIdx, colKey);
        setEditCell({ rowIdx, colKey, typed: typed != null, initValue: typed ?? cellText(rows[rowIdx], colKey) });
    }
    const clear = () => write('');
    const actions = {
        ...moves, startEdit, clear,
        deleteSelection: sel.range?.colKeys.length === grid.columns.length ? moves.deleteRows : clear,
        commitEdit: (row: number, key: string, text: string) => {
            setEditCell(null);
            if (editCell?.typed || text !== cellText(rows[row], key)) write(text);
        },
        cancelEdit: () => { setEditCell(null); sel.tableRef.current?.focus(); },
        navigate: (i: number, key: string, direction: string) => {
            if (editCell && multiple) sel.tableRef.current?.focus();
            else moves.navigate(i, key, direction);
        },
    };
    const onKeyDown = spreadsheetKeys(sel, grid.columns, rows.length, editCell, actions);
    const clipboard = useClipboard(sheet, grid, sel, nextKey, clear);
    return { ...sheet, grid, sel, editCell, fill, actions, onKeyDown, multiple, ...clipboard };
}
