import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { AppShortcut } from '../../../../hooks/useAppCommands.js';
import { appShortcutFor } from '../../../../utils/misc/appShortcuts.js';
import { PopoutWindow } from '../../../docking/PopoutWindow.js';
import { CurveGrid } from './CurveGrid.js';
import { CurveEditor } from './CurveEditor.js';
import { EditorToolbar } from './EditorToolbar.js';
import { resampleTable } from './curveOps.js';
import { clearCells, emptyTable, setColumn, setXUnit } from './curveTable.js';
import { useCurveEditor } from './useCurveEditor.js';
import { editorLabels } from './editorLabels.js';

vi.mock('./CurveChart.js', () => ({ CurveChart: () => null }));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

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

function CurveSheet({ kind = 'weight' }: { kind?: string }) {
    const ce = en.curveEditor;
    const initialTable = { ...emptyTable(kind), rows: [[400, 1], [550, 2], [700, 3]] };
    const editor = useCurveEditor({ initialTable, ce, onApply: () => {} });
    const props = { editor, labels: editorLabels(en, editor.table), c: getPalette(), ce };
    return <><EditorToolbar {...props}/><CurveGrid {...props}/></>;
}

function detachedCurve(desktop = true, dialog = false) {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const view = frame.contentWindow!;
    vi.spyOn(view, 'close').mockImplementation(() => frame.remove());
    const doc = view.document;
    const designAction = vi.fn();
    const clipboard = { writeText: vi.fn(async (_text: string) => {}), readText: vi.fn(async () => '8\n9') };
    const browser = { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') };
    const spectrumPickFile = async () => ({ success: true, text: '400\t0.2\n550\t0.3' });
    vi.stubGlobal('electronAPI', desktop ? { clipboard, spectrumPickFile, nativeWindows: true } : undefined);
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: browser } }));
    render(<AppShortcut.Provider value={designAction}>
        <PopoutWindow id="curve" title="Curve" openWindow={() => view}>
            {dialog
                ? <CurveEditor title="Curve" table={emptyTable('weight')} design={null} c={getPalette()} t={en}
                    onApply={vi.fn()} onCancel={vi.fn()} />
                : <CurveSheet kind="spectrum"/>}
        </PopoutWindow>
    </AppShortcut.Provider>);
    const table = within(doc.body).getByRole<HTMLTableElement>('table');
    const rows = table.tBodies[0]!.rows;
    const cell = (i: number) => rows[i]!.cells[2]!;
    const select = (i: number, shiftKey = false) => {
        fireEvent.mouseDown(cell(i), { button: 0, shiftKey });
        fireEvent.mouseUp(doc);
    };
    const press = (key: string, ctrlKey = true) => fireEvent.keyDown(doc.activeElement!, { key, ctrlKey });
    const click = (name: string) => {
        const button = within(doc.body).getByRole('button', { name });
        button.focus();
        fireEvent.click(button);
    };
    return { doc, designAction, clipboard, browser, rows, cell, select, press, click };
}

it('keeps history in the detached curve when toolbar and footer buttons have focus', () => {
    const { click, press, rows, designAction, doc } = detachedCurve(true, true);
    const initial = rows.length;
    click(en.curveEditor.insertRows);
    expect(rows).toHaveLength(initial + 1);
    click(en.curveEditor.dragPoints);
    expect(press('z')).toBe(false);
    expect(rows).toHaveLength(initial);
    within(doc.body).getByRole('button', { name: en.curveEditor.apply }).focus();
    expect(press('F3')).toBe(false);
    expect(rows).toHaveLength(initial + 1);
    expect(designAction).not.toHaveBeenCalled();
});

it('copies, cuts, pastes and walks curve history entirely in the detached table', async () => {
    const { select, press, clipboard, browser, cell, designAction } = detachedCurve();
    select(0);
    select(1, true);
    const values = () => [cell(0).textContent, cell(1).textContent];
    await act(async () => { expect(press('c')).toBe(false); });
    expect(clipboard.writeText).toHaveBeenCalledWith('1\n2');
    await act(async () => { expect(press('x')).toBe(false); });
    expect(values()).toEqual(['', '']);
    expect(press('F3', false)).toBe(false);
    expect(values()).toEqual(['1', '2']);
    expect(press('F3')).toBe(false);
    expect(values()).toEqual(['', '']);
    await act(async () => { expect(press('v')).toBe(false); });
    expect(values()).toEqual(['8', '9']);
    expect(press('z')).toBe(false);
    expect(values()).toEqual(['', '']);
    expect(press('y')).toBe(false);
    expect(values()).toEqual(['8', '9']);
    expect(browser.readText).not.toHaveBeenCalled();
    expect(browser.writeText).not.toHaveBeenCalled();
    expect(designAction).not.toHaveBeenCalled();
});

it('drops a pending paste when typing starts in the same detached cell', async () => {
    const { select, press, clipboard, cell } = detachedCurve();
    select(0);
    let finish!: (value: string) => void;
    clipboard.readText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    press('v');
    press('F2', false);
    await act(async () => finish('7'));
    press('Escape', false);
    expect(cell(0).textContent).toBe('1');
});

it('preserves new curve edits if Cut fails or a clipboard operation finishes late', async () => {
    const { select, press, clipboard, cell } = detachedCurve();
    select(0);
    clipboard.writeText.mockRejectedValueOnce(new Error('busy'));
    await act(async () => { press('x'); });
    expect(cell(0).textContent).toBe('1');
    let finish!: () => void;
    clipboard.writeText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    press('x');
    expect(cell(0).textContent).toBe('1');
    press('7', false);
    press('Enter', false);
    await act(async () => { finish(); });
    expect(cell(0).textContent).toBe('7');
    press('z');
    expect(cell(0).textContent).toBe('1');
});

it('uses clipboard events in the web demo and leaves the active cell input to the browser', () => {
    const { select, press, cell, doc, browser } = detachedCurve(false);
    select(0);
    const clipboardData = { setData: vi.fn(), getData: () => '7' };
    expect(press('x')).toBe(true);
    expect(fireEvent.cut(doc.activeElement!, { clipboardData })).toBe(false);
    expect(clipboardData.setData).toHaveBeenCalledWith('text/plain', '1');
    expect(cell(0).textContent).toBe('');
    expect(press('v')).toBe(true);
    expect(fireEvent.paste(doc.activeElement!, { clipboardData })).toBe(false);
    expect(cell(0).textContent).toBe('7');
    press('F2', false);
    expect(doc.activeElement?.tagName).toBe('INPUT');
    expect(fireEvent.paste(doc.activeElement!, { clipboardData })).toBe(true);
    expect(fireEvent.cut(doc.activeElement!, { clipboardData })).toBe(true);
    expect(browser.readText).not.toHaveBeenCalled();
    expect(browser.writeText).not.toHaveBeenCalled();
});

it('keeps Undo and Redo local after row and column actions in a detached curve', () => {
    const { click, select, press, rows, designAction } = detachedCurve();
    select(0);
    click(en.curveEditor.insertRows);
    expect(rows).toHaveLength(4);
    expect(press('F3', false)).toBe(false);
    expect(rows).toHaveLength(3);
    click(en.curveEditor.deleteRows);
    expect(rows).toHaveLength(2);
    expect(press('z')).toBe(false);
    expect(rows).toHaveLength(3);
    const columns = rows[0]!.cells.length;
    click(en.curveEditor.addColumn);
    expect(rows[0]!.cells).toHaveLength(columns + 1);
    expect(press('z')).toBe(false);
    expect(rows[0]!.cells).toHaveLength(columns);
    click(en.curveEditor.redo);
    expect(rows[0]!.cells).toHaveLength(columns + 1);
    expect(designAction).not.toHaveBeenCalled();
});

it('accepts Paste immediately after opening a curve and Undo after importing into it', async () => {
    const { click, press, cell, clipboard, designAction } = detachedCurve();
    clipboard.readText.mockResolvedValueOnce('450\t0.8\n500\t0.7');
    await act(async () => { expect(press('v')).toBe(false); });
    expect(cell(0).textContent).toBe('0.8');
    await act(async () => { click(en.curveEditor.importFile); });
    expect(cell(0).textContent).toBe('0.2');
    expect(press('z')).toBe(false);
    expect(cell(0).textContent).toBe('0.8');
    expect(designAction).not.toHaveBeenCalled();
});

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
