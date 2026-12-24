import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { getPalette } from '../../../../../constants/colorPalettes.js';
import en from '../../../../../constants/locales/en.js';
import { AppShortcut } from '../../../../../hooks/useAppCommands.js';
import { appShortcutFor } from '../../../../../utils/misc/appShortcuts.js';
import { makeOperand } from '../../../../../utils/physics/optimizer.js';
import { PopoutWindow } from '../../../../docking/PopoutWindow.js';
import { MFTable } from './MFTable.js';
import { COLS } from './operandViewModel.js';

type Operands = Parameters<typeof MFTable>[0]['operands'];

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function openTable() {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const view = frame.contentWindow!;
    vi.spyOn(view, 'close').mockImplementation(() => frame.remove());
    const doc = view.document;
    let text = '';
    const clipboard = {
        writeText: vi.fn(async (value: string) => { text = value; }),
        readText: vi.fn(async () => text),
    };
    vi.stubGlobal('electronAPI', { clipboard });
    const browser = { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') };
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: browser } }));
    const onShortcut = vi.fn((event: KeyboardEvent) => {
        const action = appShortcutFor(event);
        if (action) event.preventDefault();
        return action;
    });
    const row = makeOperand({ type: 'TGT', lambdaStart: 435, lambdaEnd: 670, target: 0.333, targetEnd: 0.6 });
    const actions = { onAdd: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onEditMany: vi.fn() };
    const draw = (operands: Operands) => <AppShortcut.Provider value={onShortcut}>
        <PopoutWindow id="mf" title="Merit Function" openWindow={() => view}>
            <MFTable c={getPalette()} t={en} operands={operands} computed={[]} environments={null} showToolbar={false}
                selectedId={null} onSelect={vi.fn()} onMoveUp={vi.fn()} onMoveDown={vi.fn()} {...actions} />
            <input />
            <button onKeyDown={event => event.preventDefault()} />
        </PopoutWindow>
    </AppShortcut.Provider>;
    const { rerender } = render(draw([row, makeOperand()]));
    const replaceRows = (rows: Operands) => rerender(draw(rows));
    const cell = (column: string) => doc.querySelector<HTMLTableRowElement>('tr[data-row="0"]')!
        .cells[COLS.findIndex(c => c.key === column)]!;
    function select(column: string, shiftKey = false) {
        fireEvent.mouseDown(cell(column), { button: 0, shiftKey });
        fireEvent.mouseUp(cell(column));
    }
    const press = (key: string, ctrlKey = true) => fireEvent.keyDown(doc.activeElement!, { key, ctrlKey });
    async function menu(column: string, label: string) {
        fireEvent.contextMenu(cell(column));
        await act(async () => { fireEvent.click(within(doc.body).getByText(label)); });
    }
    return { doc, row, clipboard, browser, onShortcut, select, press, menu, replaceRows, ...actions };
}

it('copies full operands and pastes them as new rows through the detached table and its menu', async () => {
    const { select, press, menu, row, clipboard, browser, onAdd } = openTable();
    const labels = en.meritFunctionEditor.contextMenu;
    select('num');
    await act(async () => { press('c'); });
    expect(clipboard.writeText).toHaveBeenCalledWith(expect.stringMatching(/^TGT\t435\t670\t/));
    await menu('num', labels.pasteOperand);
    await menu('num', labels.copyOperand(1));
    await act(async () => { press('v'); });
    expect(clipboard.writeText).toHaveBeenCalledTimes(2);
    expect(onAdd).toHaveBeenCalledTimes(2);
    for (const [[copy], index] of onAdd.mock.calls) {
        expect(copy).toEqual({ ...row, id: expect.any(String) });
        expect(copy.id).not.toBe(row.id);
        expect(index).toBe(1);
    }
    expect(browser.readText).not.toHaveBeenCalled();
    expect(browser.writeText).not.toHaveBeenCalled();
});

it('uses the desktop clipboard for individual cells and a block pasted in one edit', async () => {
    const { select, press, menu, row, clipboard, onEdit, onEditMany } = openTable();
    const labels = en.meritFunctionEditor.contextMenu;
    select('lambdaStart');
    await menu('lambdaStart', labels.copyCell);
    expect(clipboard.writeText).toHaveBeenCalledWith('435');
    clipboard.readText.mockResolvedValueOnce('450');
    await menu('lambdaStart', labels.pasteCell);
    expect(onEdit).toHaveBeenCalledWith(row.id, 'lambdaStart', 450);
    select('lambdaEnd', true);
    await act(async () => { press('c'); });
    expect(clipboard.writeText).toHaveBeenLastCalledWith('435\t670');
    clipboard.readText.mockResolvedValueOnce('460\t680\r\n');
    await act(async () => { press('v'); });
    expect(onEditMany).toHaveBeenCalledExactlyOnceWith([
        { id: row.id, key: 'lambdaStart', value: 460 },
        { id: row.id, key: 'lambdaEnd', value: 680 },
    ]);
});

it('keeps the selection if Cut fails and removes it only after a successful write', async () => {
    const { select, press, row, clipboard, onDelete } = openTable();
    select('num');
    clipboard.writeText.mockRejectedValueOnce(new Error('busy'));
    await act(async () => { press('x'); });
    expect(onDelete).not.toHaveBeenCalled();
    await act(async () => {
        press('x');
        expect(onDelete).not.toHaveBeenCalled();
    });
    expect(onDelete).toHaveBeenCalledExactlyOnceWith([row.id]);
});

it('pastes copied rows back into an empty table and ignores a cell value with no destination', async () => {
    const { select, press, row, replaceRows, clipboard, onAdd } = openTable();
    replaceRows([row]);
    select('num');
    await act(async () => { press('x'); });
    replaceRows([]);
    await act(async () => { press('v'); });
    expect(onAdd).toHaveBeenCalledExactlyOnceWith([{ ...row, id: expect.any(String) }], 0);
    clipboard.readText.mockResolvedValueOnce('450');
    await act(async () => { press('v'); });
    expect(onAdd).toHaveBeenCalledOnce();
});

it('does not apply an outstanding Cut to a different set of operands', async () => {
    const { select, press, replaceRows, clipboard, onDelete } = openTable();
    let finish!: () => void;
    clipboard.writeText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    select('num');
    press('x');
    replaceRows([makeOperand()]);
    await act(async () => finish());
    expect(onDelete).not.toHaveBeenCalled();
});

it.each(['num', 'lambdaStart'])('discards a delayed paste into %s after the table changes', async column => {
    const { select, press, replaceRows, clipboard, onAdd, onEdit } = openTable();
    let finish!: (value: string) => void;
    clipboard.readText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    select(column);
    press('v');
    replaceRows([makeOperand()]);
    await act(async () => finish(column === 'num' ? 'RAV\t400\t700\t0\tavg\t0\t0\t1' : '550'));
    expect(onAdd).not.toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();
});

it('keeps an operand when its cell editor opens before Cut finishes', async () => {
    const { select, press, clipboard, onDelete, doc } = openTable();
    let finish!: () => void;
    clipboard.writeText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    select('lambdaStart');
    press('x');
    press('F2', false);
    expect(doc.querySelector('tr[data-row="0"] input')).toBeTruthy();
    await act(async () => finish());
    expect(onDelete).not.toHaveBeenCalled();
});

it('drops a delayed paste when the user selects a different cell', async () => {
    const { select, press, clipboard, onEdit } = openTable();
    let finish!: (value: string) => void;
    clipboard.readText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    select('lambdaStart');
    press('v');
    select('lambdaEnd');
    await act(async () => finish('485'));
    expect(onEdit).not.toHaveBeenCalled();
});

it('routes history once from the detached document and respects text fields and handled keys', () => {
    const { select, press, onShortcut, doc } = openTable();
    select('num');
    expect(press('z')).toBe(false);
    expect(press('y')).toBe(false);
    expect(press('F3', false)).toBe(false);
    expect(press('F3')).toBe(false);
    expect(fireEvent.keyDown(doc.querySelector('input')!, { key: 'z', ctrlKey: true })).toBe(true);
    fireEvent.keyDown(doc.querySelector('button')!, { key: 'F3' });
    expect(onShortcut.mock.results.map(call => call.value)).toEqual(['undo', 'redo', 'undo', 'redo', null]);
});
