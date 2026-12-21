import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { appShortcutFor } from '../../../../utils/misc/appShortcuts.js';
import { CurveGrid } from './CurveGrid.js';
import { EditorToolbar } from './EditorToolbar.js';
import { resampleTable } from './curveOps.js';
import { clearCells, emptyTable, setColumn, setXUnit } from './curveTable.js';
import { useCurveEditor } from './useCurveEditor.js';
import { editorLabels } from './editorLabels.js';

afterEach(cleanup);

it('keeps the existing curve snapshot when clearing blank cells or keeping the same heading', () => {
    const table = emptyTable('weight');
    expect(clearCells(table, [{ rowIdx: 0, colKey: 'x' }])).toBe(table);
    expect(setColumn(table, 0, { name: table.columns[0]!.name })).toBe(table);
    expect(setXUnit(table, table.xUnit)).toBe(table);
    expect(setColumn(table, 0, { name: 'Weight' }).columns[0]!.name).toBe('Weight');
});

it('preserves the history snapshot only when resampling leaves every cell unchanged', () => {
    const table = { ...emptyTable('weight'), rows: [[400, 1], [500, 2], [600, 3]] };
    const same = resampleTable(table, 100);
    expect(same.problem).toBeNull();
    expect(same.table).toBe(table);
    expect(resampleTable(table, 50).table.rows).toHaveLength(5);
    const shifted = { ...table, rows: [[400, 1], [510, 2], [600, 3]] };
    expect(resampleTable(shifted, 100).table.rows[1]![0]).toBe(500);
});

function CurveSheet() {
    const ce = en.curveEditor;
    const initialTable = { ...emptyTable('weight'), rows: [[400, 1], [550, 2], [700, 3]] };
    const editor = useCurveEditor({ initialTable, ce, onApply: () => {} });
    const props = { editor, labels: editorLabels(en, editor.table), c: getPalette(), ce };
    return <><EditorToolbar {...props}/><CurveGrid {...props}/></>;
}

it('enables only meaningful curve history steps and keeps Redo after retyping the same number', () => {
    render(<CurveSheet/>);
    const undo = screen.getByRole<HTMLButtonElement>('button', { name: en.curveEditor.undo });
    const redo = screen.getByRole<HTMLButtonElement>('button', { name: en.curveEditor.redo });
    const table = screen.getByRole<HTMLTableElement>('table');
    const cell = table.tBodies[0]!.rows[0]!.cells[2]!;
    const type = (key: string) => {
        fireEvent.mouseDown(cell, { button: 0 });
        fireEvent.mouseUp(document);
        fireEvent.keyDown(table, { key });
        fireEvent.keyDown(within(cell).getByRole('textbox'), { key: 'Enter' });
    };
    expect([undo.disabled, redo.disabled]).toEqual([true, true]);
    type('5');
    expect([undo.disabled, redo.disabled]).toEqual([false, true]);
    fireEvent.click(undo);
    expect([undo.disabled, redo.disabled]).toEqual([true, false]);
    type('1');
    expect([undo.disabled, redo.disabled]).toEqual([true, false]);
    fireEvent.click(redo);
    expect(cell.textContent).toBe('5');
    expect([undo.disabled, redo.disabled]).toEqual([false, true]);
});

it('keeps the next shortcut in the curve editor after Undo and Redo button clicks', () => {
    render(<CurveSheet/>);
    const rows = screen.getByRole<HTMLTableElement>('table').tBodies[0]!.rows;
    const click = (name: string) => {
        const button = screen.getByRole('button', { name });
        button.focus();
        fireEvent.click(button);
    };
    const designAction = vi.fn();
    const onKey = (event: KeyboardEvent) => {
        const action = appShortcutFor(event);
        if (action) designAction(action);
    };
    document.addEventListener('keydown', onKey);
    try {
        click(en.curveEditor.insertRows);
        expect(rows).toHaveLength(4);
        click(en.curveEditor.undo);
        expect(rows).toHaveLength(3);
        fireEvent.keyDown(document.activeElement!, { key: 'y', ctrlKey: true });
        expect(rows).toHaveLength(4);
        fireEvent.keyDown(document.activeElement!, { key: 'F3' });
        click(en.curveEditor.redo);
        expect(rows).toHaveLength(4);
        fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true });
        expect(rows).toHaveLength(3);
        expect(designAction).not.toHaveBeenCalled();
    } finally {
        document.removeEventListener('keydown', onKey);
    }
});

it('edits, navigates, selects a block and undoes changes through the shared spreadsheet', () => {
    const outerKey = vi.fn();
    render(<div onKeyDown={outerKey}><CurveSheet/></div>);
    const table = screen.getByRole<HTMLTableElement>('table');
    const shell = table.parentElement!.parentElement!;
    const cell = (i: number) => table.tBodies[0]!.rows[i]!.cells[2]!;
    fireEvent.mouseDown(cell(0), { button: 0 });
    fireEvent.mouseUp(document);
    fireEvent.keyDown(shell, { key: '5' });
    fireEvent.keyDown(within(cell(0)).getByRole('textbox'), { key: 'Enter' });
    expect(cell(0).textContent).toBe('5');
    expect(cell(1).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(shell, { key: 'ArrowDown', shiftKey: true });
    expect(table.querySelectorAll('[aria-selected=true]')).toHaveLength(2);
    outerKey.mockClear();
    fireEvent.keyDown(shell, { key: 'z', ctrlKey: true });
    expect(outerKey).not.toHaveBeenCalled();
    expect(cell(0).textContent).toBe('1');
});
