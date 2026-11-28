/**
 * The curve editor's tools: fill, change, resample and smooth the selection or
 * the table, read a file into it, drag a point, and apply. Each takes the
 * editor `ed` described in editorActions.js, with `ed.tools` holding the
 * numbers the tool panels show. A panel says why its tool cannot run, and its
 * button does nothing until it can (toolText.js), so a fill, change or
 * resample with numbers it cannot use leaves the table as it was.
 */
import { changeCells, fillCells } from './cellOps.js';
import { resampleTable, smoothCells } from './curveOps.js';
import { applyProblem } from './curveApply.js';
import { draggedCell, roundDragged } from './chartModel.js';
import { columnIndex, setCells, sortedRows } from './curveTable.js';
import { selectedOf } from './editorActions.js';
import { tableFromText } from './tableText.js';
import { changeOptions, fillOptions } from './toolText.js';
import type { Editor } from './editorActions.js';
import type { Table } from './curveTable.js';

type ToolEditor = Editor & { tools: { fill: Parameters<typeof fillOptions>[0]; change: Parameters<typeof changeOptions>[0]; step: number; smooth: { window: number; order: number } } };

export function fillSelected(ed: ToolEditor) {
    const cells = selectedOf(ed);
    ed.edit(table => fillCells(table, cells, fillOptions(ed.tools.fill) as Parameters<typeof fillCells>[2]));
}

export function changeSelected(ed: ToolEditor) {
    const cells = selectedOf(ed);
    ed.edit(table => changeCells(table, cells, changeOptions(ed.tools.change) as Parameters<typeof changeCells>[2]));
}

/** Every column resampled onto the step in the Resample panel. */
export function resampleAll(ed: ToolEditor) {
    const result = resampleTable(ed.table, ed.tools.step);
    if (result.problem) return;
    ed.edit(() => result.table);
    ed.sel.clearCells();
}

export function smoothSelected(ed: ToolEditor) {
    const { window, order } = ed.tools.smooth;
    const result = smoothCells(ed.table, selectedOf(ed), { window, order });
    ed.edit(() => result.table);
    if (result.problem) ed.notify('warning', ed.ce.smoothProblems[result.problem as keyof typeof ed.ce.smoothProblems]);
}

/** A point dropped on the plot: its cell takes the value it was dropped at. */
export function dragPoint(ed: ToolEditor, meta: { opId: string }, result: { y0: number }) {
    const { rowIdx, colKey } = draggedCell(meta.opId);
    const index = columnIndex(colKey!);
    const value = roundDragged(result.y0, ed.table.rows.map(row => row[index]!));
    ed.edit(table => setCells(table, [{ rowIdx, colKey: colKey!, value }]));
}

/** A file read into the table through the importers' file picker. */
export async function importFile(ed: ToolEditor) {
    const result = await (window as unknown as { electronAPI?: { spectrumPickFile?: () => Promise<{ success?: boolean; canceled?: boolean; error?: string; text?: string; fileName?: string }> } }).electronAPI?.spectrumPickFile?.();
    if (!result?.success) {
        if (result && !result.canceled) ed.notify('error', ed.ce.loadError(result.error || ''));
        return;
    }
    const read = tableFromText(result.text || '', ed.table, result.fileName || '');
    if (read.error) {
        ed.notify('error', ed.ce.parseError);
        return;
    }
    const table = read.table as Table;
    ed.edit(() => table);
    ed.sel.clearCells();
    ed.notify('info', ed.ce.loaded(result.fileName || '', table.rows.length));
}

/** The table handed to the window that opened the editor, rows by wavelength. */
export function applyTable(ed: ToolEditor, onApply: (table: Table, options: { rebuild: boolean }) => void, options: { rebuild: boolean }) {
    const problem = applyProblem(ed.table);
    if (problem) {
        ed.notify('error', ed.ce[problem]);
        return;
    }
    onApply({ ...ed.table, rows: sortedRows(ed.table.rows) }, options);
}
