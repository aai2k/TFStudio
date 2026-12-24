import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { AppShortcut } from '../../../../hooks/useAppCommands.js';
import { PopoutWindow } from '../../../docking/PopoutWindow.js';
import { getCatalog, initCatalogs } from '../../../../utils/materials/catalogManager.js';
import * as lookup from '../../../../utils/materials/catalogManager/materialLookup.js';
import { materialEditorSession, probeSession } from './sessionState.js';
import { MaterialEditor } from './MaterialEditor.js';

vi.mock('../../../../state/DesignContext.js', () => ({
    useDesign: () => ({ design: null, designs: {}, hasActiveDesign: false }),
}));
vi.mock('./materialChart.js', () => ({
    clearMaterialChart: vi.fn(), drawIndexChart: vi.fn(), drawResidualChart: vi.fn(),
}));

const me = en.materialEditor;
const words = me.extrapolate;
const source = { name: 'Test glass', id: 'test', formulaNum: -1, lambdaMin: 0.4, lambdaMax: 0.8,
    tabData: [[400, 1.53, 0], [600, 1.51, 0], [800, 1.5, 0]] };

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    materialEditorSession.reset();
    probeSession.reset();
    initCatalogs();
});

function loadTestMaterial(tabData = source.tabData) {
    const test = structuredClone({ ...source, tabData });
    initCatalogs({ lab: { id: 'lab', name: 'Lab', source: 'user', materials: { test } } });
}

function editor(tabData = source.tabData) {
    loadTestMaterial(tabData);
    render(<MaterialEditor c={getPalette()} t={en} />);
    fireEvent.click(screen.getByText(source.name));
}

function open() {
    fireEvent.click(screen.getByRole('button', { name: words.action }));
    return within(screen.getByRole('dialog', { name: words.title }));
}

function focusField(field: HTMLElement) {
    fireEvent.pointerDown(field, { button: 0 });
    field.focus();
}

it('steps a focused wavelength with the wheel and hover arrows, keeping typed decimals live', () => {
    editor();
    const high = screen.getByLabelText<HTMLInputElement>(me.lambdaMaxLabel);
    expect(fireEvent.wheel(high, { deltaY: -100 })).toBe(true);
    expect(high.value).toBe('800');
    focusField(high);
    expect(fireEvent.wheel(high, { deltaY: -100, shiftKey: true })).toBe(false);
    expect(high.value).toBe('810');
    fireEvent.wheel(high, { deltaY: 100, ctrlKey: true });
    expect(high.value).toBe('809.9');
    fireEvent.change(high, { target: { value: '800,25' } });
    fireEvent.mouseEnter(high);
    const down = screen.getByRole('button', { name: en.numberField.stepDown });
    fireEvent.pointerDown(down, { button: 0 });
    fireEvent.pointerUp(down);
    expect(high.value).toBe('799.25');
    fireEvent.keyDown(high, { key: 'ArrowUp', ctrlKey: true });
    expect(high.value).toBe('799.35');
    fireEvent.change(high, { target: { value: '1e-' } });
    expect(fireEvent.wheel(high, { deltaY: 100 })).toBe(true);
    expect(high.value).toBe('1e-');
});

it('steps from the fit placeholder and updates extrapolation limits and spacing before saving', () => {
    editor();
    const fit = screen.getByLabelText<HTMLInputElement>(me.fitRangeMin);
    const initial = Number(fit.placeholder);
    focusField(fit);
    fireEvent.wheel(fit, { deltaY: -100 });
    expect(fit.value).toBe(String(initial + 1));
    const modal = open();
    const high = modal.getByLabelText<HTMLInputElement>(me.lambdaMaxLabel);
    focusField(high);
    fireEvent.wheel(high, { deltaY: -200, shiftKey: true });
    expect(high.value).toBe('820');
    const spacing = modal.getByLabelText<HTMLInputElement>(words.spacing + ' (nm)');
    focusField(spacing);
    fireEvent.wheel(spacing, { deltaY: 100, shiftKey: true });
    expect(spacing.value).toBe('10');
    fireEvent.wheel(spacing, { deltaY: -100 });
    expect(spacing.value).toBe('11');
    const start = modal.getByLabelText<HTMLInputElement>(words.long + ' (nm)');
    focusField(start);
    fireEvent.wheel(start, { deltaY: -100 });
    expect(start.value).toBe('401');
    fireEvent.click(modal.getByRole('button', { name: words.copy }));
    const saved = Object.values(getCatalog('lab')!.materials).find(m => m.id !== source.id);
    expect(saved?.tabData?.slice(-2).map(row => row[0])).toEqual([811, 820]);
});

it('steps the live probe, coefficients and mechanical constants without populating unknowns', () => {
    editor();
    const probe = screen.getByLabelText<HTMLInputElement>(me.nkAtLabel);
    focusField(probe);
    fireEvent.wheel(probe, { deltaY: 100 });
    expect(probe.value).toBe('549');
    fireEvent.click(screen.getByRole('button', { name: me.typeFormula }));
    const coefficient = screen.getAllByPlaceholderText<HTMLInputElement>('0')[0]!;
    fireEvent.change(coefficient, { target: { value: '1,5' } });
    focusField(coefficient);
    fireEvent.wheel(coefficient, { deltaY: -100 });
    expect(coefficient.value).toBe('1.501');
    fireEvent.click(screen.getByText(me.mechanicalTab));
    const ratio = screen.getByLabelText<HTMLInputElement>(me.mechanicalFields.poissonsRatio);
    focusField(ratio);
    expect(fireEvent.wheel(ratio, { deltaY: -100 })).toBe(true);
    expect(ratio.value).toBe('');
    fireEvent.change(ratio, { target: { value: '0.49' } });
    focusField(ratio);
    fireEvent.wheel(ratio, { deltaY: -100 });
    expect(ratio.value).toBe('0.49');
    fireEvent.wheel(ratio, { deltaY: 100 });
    expect(ratio.value).toBe('0.48');
});

it('leaves the wavelength, n and k cells to scroll and navigate as a table', () => {
    editor();
    const table = screen.getByText('1.53', { selector: 'td' }).closest('table')!;
    const grid = within(table);
    for (const td of Array.from(table.tBodies[0]!.rows[0]!.cells).slice(1, 4)) {
        fireEvent.doubleClick(td);
        const cell = grid.getByRole('textbox');
        const previous = (cell as HTMLInputElement).value;
        focusField(cell);
        fireEvent.mouseEnter(cell);
        expect(grid.queryByRole('button', { name: en.numberField.stepUp })).toBeNull();
        expect(fireEvent.wheel(cell, { deltaY: -100 })).toBe(true);
        expect((cell as HTMLInputElement).value).toBe(previous);
        fireEvent.keyDown(cell, { key: 'ArrowDown' });
        expect(document.activeElement).not.toBe(cell);
    }
});

it('previews without writing, cancels and then saves a distinct material with its source range', () => {
    editor();
    const modal = open();
    expect(modal.getByRole('button', { name: words.copy }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(modal.getByLabelText(me.lambdaMaxLabel), { target: { value: '1500' } });
    fireEvent.click(modal.getByRole('button', { name: me.importCancel }));
    const materials = getCatalog('lab')!.materials;
    expect(Object.keys(materials)).toEqual(['test']);
    const again = open();
    fireEvent.change(again.getByLabelText(me.lambdaMaxLabel), { target: { value: '1600,5' } });
    fireEvent.change(again.getByLabelText(me.materialName), { target: { value: source.name } });
    fireEvent.click(again.getByRole('button', { name: words.copy }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(materials.test).toMatchObject(source);
    expect(materials.Test_glass).toMatchObject({ name: 'Test glass (2)', extrapolatedFromNm: [400, 800], lambdaMax: 1.6005 });
    expect(screen.getByText(/Extrapolated values outside/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: me.saveMaterial }));
    expect(materials.Test_glass?.extrapolatedFromNm).toEqual([400, 800]);
});

it('copies current edits to a new catalog and keeps the unsaved source open', () => {
    editor();
    const input = screen.getByPlaceholderText(me.materialName);
    fireEvent.change(input, { target: { value: 'Unsaved name' } });
    const modal = open();
    fireEvent.change(modal.getByLabelText(me.lambdaMinLabel), { target: { value: '370' } });
    fireEvent.change(modal.getByLabelText(me.importInto), { target: { value: '' } });
    fireEvent.change(modal.getByLabelText(me.importNewCatalogName), { target: { value: 'Copies' } });
    fireEvent.click(modal.getByRole('button', { name: words.copy }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByPlaceholderText(me.materialName)).toBe(input);
    expect(getCatalog('lab')!.materials.test?.name).toBe(source.name);
    expect(screen.getByText(me.unsavedChanges)).toBeTruthy();
    expect(screen.getByText(/Copies \(1\)/)).toBeTruthy();
});

it('does not silently replace an unfinished extinction coefficient with zero', () => {
    editor();
    const td = screen.getAllByText('0', { selector: 'td' })[0]!;
    fireEvent.doubleClick(td);
    const field = within(td).getByRole('textbox');
    fireEvent.change(field, { target: { value: '1e-' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: words.action }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(words.invalidSource)).toBeTruthy();
    expect(getCatalog('lab')!.materials.test).toMatchObject(source);
});

it('offers the native formula for a built-in even with no user catalog', () => {
    initCatalogs();
    render(<MaterialEditor c={getPalette()} t={en} />);
    fireEvent.click(screen.getByText('BK7 (Schott)'));
    const modal = open();
    expect(modal.getByText(words.formula, { exact: false })).toBeTruthy();
    fireEvent.change(modal.getByLabelText(me.lambdaMaxLabel), { target: { value: '3000' } });
    fireEvent.click(modal.getByRole('button', { name: words.copy }));
    expect(screen.getByRole('button', { name: me.typeFormula, pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: me.interpPchip, pressed: true })).toBeTruthy();
});

it('keeps the probe wavelength when switching materials and reopening the optical page', () => {
    editor();
    const wavelength = () => screen.getByLabelText<HTMLInputElement>(me.nkAtLabel);
    fireEvent.change(wavelength(), { target: { value: '1000' } });
    expect(screen.getByText(me.nkAtOutOfRange)).toBeTruthy();
    fireEvent.click(screen.getByText('BK7 (Schott)'));
    expect(wavelength().value).toBe('1000');
    expect(screen.queryByText(me.nkAtOutOfRange)).toBeNull();
    fireEvent.click(screen.getByText(source.name));
    expect(wavelength().value).toBe('1000');
    expect(screen.getByText(me.nkAtOutOfRange)).toBeTruthy();
});

it('keeps material names and subtitles out of text selections while leaving the search field editable', () => {
    editor();
    const list = screen.getByRole('list');
    expect(list.style.userSelect).toBe('none');
    expect(within(list).getByText(source.name)).toBeTruthy();
    const search = screen.getByPlaceholderText(me.searchPlaceholder);
    expect(list.contains(search)).toBe(false);
    fireEvent.change(search, { target: { value: 'Schott' } });
    expect(within(list).queryByText(source.name)).toBeNull();
    expect(within(list).getByText('BK7 (Schott)')).toBeTruthy();
});

it('reuses search results when switching materials and refreshes the list on a catalog change', () => {
    const search = vi.spyOn(lookup, 'searchMaterials');
    try {
        editor();
        search.mockClear();
        fireEvent.click(screen.getByText('BK7 (Schott)'));
        fireEvent.click(screen.getByText(source.name));
        expect(search).not.toHaveBeenCalled();
        fireEvent.change(screen.getByLabelText(me.catalogLabel), { target: { value: 'lab' } });
        expect(search).toHaveBeenCalledWith('', 'lab');
        expect(screen.getAllByRole('listitem')).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: me.materialActions(source.name) }));
        fireEvent.click(screen.getByRole('menuitem', { name: me.duplicateMaterial }));
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    } finally {
        search.mockRestore();
    }
});

it('limits rendered rows, opens the last material and returns to the top when filtering', () => {
    const materials = Object.fromEntries(Array.from({ length: 3000 }, (_, i) => {
        const id = 'zzz' + String(i).padStart(4, '0');
        return [id, { ...source, id, name: id }];
    }));
    initCatalogs({ lab: { id: 'lab', name: 'Lab', source: 'user', materials } });
    render(<MaterialEditor c={getPalette()} t={en} />);
    const list = screen.getByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows.length).toBeLessThan(50);
    const count = Number(rows[0]!.getAttribute('aria-setsize'));
    expect(count).toBeGreaterThan(3000);
    expect(screen.getByText(me.materialCount(count))).toBeTruthy();
    list.scrollTop = (count - 10) * parseFloat(rows[0]!.style.height);
    fireEvent.scroll(list);
    fireEvent.click(within(list).getByText('zzz2999'));
    expect(screen.getByDisplayValue('zzz2999')).toBeTruthy();
    expect(list.scrollTop).toBeGreaterThan(0);
    fireEvent.change(screen.getByPlaceholderText(me.searchPlaceholder), { target: { value: 'zzz0001' } });
    expect(list.scrollTop).toBe(0);
    expect(within(list).getByText('zzz0001')).toBeTruthy();
});

it('saves pure black as a material color and restores it when reopening the material', () => {
    editor();
    const black = () => screen.getByRole('button', { name: me.colorBlack });
    expect(black().style.boxShadow).toContain('inset');
    fireEvent.click(black());
    fireEvent.click(screen.getByRole('button', { name: me.saveMaterial }));
    expect(getCatalog('lab')!.materials.test).toMatchObject({ color: '#000000', tabData: source.tabData });
    fireEvent.click(screen.getByText('BK7 (Schott)'));
    fireEvent.click(screen.getByText(source.name));
    expect(black().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: me.colorAuto }));
    expect(black().getAttribute('aria-pressed')).toBe('false');
});

it('matches the menu border to the selected material and moves it with the selection', () => {
    editor();
    const glass = screen.getByRole('button', { name: me.materialActions(source.name) });
    const bk7 = screen.getByRole('button', { name: me.materialActions('BK7 (Schott)') });
    const selected = glass.style.borderColor, idle = bk7.style.borderColor;
    expect(selected).toBe(screen.getByText(source.name).style.color);
    expect(selected).not.toBe(idle);
    fireEvent.click(screen.getByText('BK7 (Schott)'));
    expect(bk7.style.borderColor).toBe(selected);
    expect(glass.style.borderColor).toBe(idle);
});

it('duplicates and deletes the chosen row without discarding another draft', () => {
    editor();
    const actions = (name: string) => screen.getByRole('button', { name: me.materialActions(name) });
    fireEvent.click(actions(source.name));
    fireEvent.click(screen.getByRole('menuitem', { name: me.duplicateMaterial }));
    const materials = getCatalog('lab')!.materials;
    expect(materials.Test_glass).toMatchObject({ name: 'Test glass (2)', tabData: source.tabData });
    const input = screen.getByPlaceholderText<HTMLInputElement>(me.materialName);
    expect(input.value).toBe('Test glass (2)');
    fireEvent.change(input, { target: { value: 'Unsaved name' } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    for (const left of [2, 1]) {
        fireEvent.contextMenu(screen.getByText(source.name));
        fireEvent.click(screen.getByRole('menuitem', { name: me.deleteMaterial }));
        expect(Object.keys(materials)).toHaveLength(left);
        expect(screen.getByDisplayValue('Unsaved name')).toBe(input);
    }
    confirm.mockRestore();
    expect(materials.test).toBeUndefined();
    expect(materials.Test_glass?.name).toBe('Test glass (2)');
});

it('scrolls the read-only rows below a fixed, aligned header', () => {
    editor();
    fireEvent.click(screen.getByText('BK7 (Schott)'));
    const table = screen.getByRole<HTMLTableElement>('table');
    const body = table.tBodies[0]!;
    expect(body.style.overflowY).toBe('auto');
    expect(table.tHead!.style.scrollbarGutter).toBe(body.style.scrollbarGutter);
    body.scrollTop = 90 * 18;
    fireEvent.scroll(body);
    expect(body.rows[0]!.getAttribute('aria-hidden')).toBe('true');
    expect(within(table.tHead!).getAllByRole('columnheader')).toHaveLength(3);
});

it('offers Copy to and Extrapolate on a built-in without exposing write actions', () => {
    editor();
    fireEvent.contextMenu(screen.getByText('BK7 (Schott)'));
    expect(screen.getByRole('menu').style.userSelect).toBe('none');
    expect(screen.queryByRole('menuitem', { name: me.deleteMaterial })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: me.duplicateMaterial })).toBeNull();
    expect(screen.getByRole('menuitem', { name: words.action })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: me.copyMaterialTo }));
    expect(screen.getByRole('button', { name: me.importTargetNew })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Lab.*1/ }));
    expect(Object.values(getCatalog('lab')!.materials).some(m => m.name === 'BK7 (Schott)')).toBe(true);
});

function sheet(doc = document) {
    const root = within(doc.body);
    const header = root.getByRole('button', { name: 'k' });
    const table = header.closest('table')!;
    const shell = table.parentElement!.parentElement!;
    const rows = () => materialEditorSession.peek(null).editDraft!.rows;
    const click = (name: string) => {
        const button = root.getByRole('button', { name });
        button.focus();
        fireEvent.click(button);
    };
    const paste = (text: string) => fireEvent.paste(shell, { clipboardData: { getData: () => text } });
    const select = (row: number, column: number, ctrlKey = false) => {
        fireEvent.mouseDown(table.tBodies[0]!.rows[row]!.cells[column + 1]!, { button: 0, ctrlKey });
        fireEvent.mouseUp(doc);
    };
    return { header, table, shell, rows, click, paste, select };
}

function detachedSheet() {
    loadTestMaterial();
    const frame = document.body.appendChild(document.createElement('iframe'));
    const view = frame.contentWindow!;
    vi.spyOn(view, 'close').mockImplementation(() => frame.remove());
    const doc = view.document;
    const designAction = vi.fn();
    const clipboard = { writeText: vi.fn(async (_text: string) => {}), readText: vi.fn(async () => '1.6\t0.04') };
    vi.stubGlobal('electronAPI', { clipboard, nativeWindows: true });
    render(<AppShortcut.Provider value={designAction}>
        <PopoutWindow id="material" title="Material" openWindow={() => view}>
            <MaterialEditor c={getPalette()} t={en}/>
        </PopoutWindow>
    </AppShortcut.Provider>);
    fireEvent.click(within(doc.body).getByText(source.name));
    const press = (key: string, ctrlKey = true) => fireEvent.keyDown(doc.activeElement!, { key, ctrlKey });
    return { doc, press, clipboard, designAction, ...sheet(doc) };
}

it('keeps n/k clipboard shortcuts, F3 and toolbar history in the detached material', async () => {
    const { select, press, click, clipboard, rows, designAction } = detachedSheet();
    const original = rows();
    select(0, 1);
    await act(async () => { expect(press('c')).toBe(false); });
    expect(clipboard.writeText).toHaveBeenCalledWith('1.53');
    await act(async () => { expect(press('x')).toBe(false); });
    expect(rows()[0]!.n).toBe('');
    expect(press('F3', false)).toBe(false);
    expect(rows()).toBe(original);
    expect(press('F3')).toBe(false);
    expect(rows()[0]!.n).toBe('');
    click(en.curveEditor.undo);
    expect(press('y')).toBe(false);
    expect(rows()[0]!.n).toBe('');
    select(0, 1);
    await act(async () => { expect(press('v')).toBe(false); });
    expect(rows()[0]).toMatchObject({ n: '1.6', k: '0.04' });
    expect(press('z')).toBe(false);
    expect(rows()[0]).toMatchObject({ n: '', k: '0' });
    expect(designAction).not.toHaveBeenCalled();
});

it('keeps undo local when a material table button has focus', () => {
    const { click, rows, press, designAction, header } = detachedSheet();
    const original = rows();
    click(me.addRow);
    expect(rows()).toHaveLength(4);
    header.focus();
    expect(press('F3', false)).toBe(false);
    expect(rows()).toBe(original);
    expect(designAction).not.toHaveBeenCalled();
});

it('keeps history in the material table after canceling row reduction', () => {
    const { click, rows, press, designAction } = detachedSheet();
    const original = rows();
    click(me.addRow);
    click(me.reduceRows);
    click(en.curveEditor.cancel);
    expect(press('z')).toBe(false);
    expect(rows()).toBe(original);
    expect(designAction).not.toHaveBeenCalled();
});

it('preserves the detached material when Cut fails or Paste completes after another edit', async () => {
    const { select, press, clipboard, rows, paste } = detachedSheet();
    select(0, 1);
    const original = rows();
    clipboard.writeText.mockRejectedValueOnce(new Error('busy'));
    await act(async () => { press('x'); });
    expect(rows()).toBe(original);
    let finish!: (value: string) => void;
    clipboard.readText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    press('v');
    paste('1.7');
    await act(async () => { finish('1.8'); });
    expect(rows()[0]!.n).toBe('1.7');
    press('z');
    expect(rows()).toBe(original);
});

it('pastes into the detached formula k table and keeps cell typing independent of its shortcuts', async () => {
    const { doc, click, press, clipboard } = detachedSheet();
    click(me.typeFormula);
    click(me.addRow);
    const { select, table } = sheet(doc);
    select(0, 0);
    clipboard.readText.mockResolvedValueOnce('410\t0.02\n520\t0.13');
    await act(async () => { press('v'); });
    const row = table.tBodies[0]!.rows[0]!;
    expect(row.cells[1]!.textContent).toBe('410');
    expect(row.cells[2]!.textContent).toBe('0.02');
    select(0, 1);
    press('F2', false);
    expect(doc.activeElement?.tagName).toBe('INPUT');
    expect(press('F3', false)).toBe(false);
    expect(press('F3')).toBe(false);
    expect(doc.activeElement?.tagName).toBe('INPUT');
    expect(press('x')).toBe(true);
    expect(press('v')).toBe(true);
    expect(clipboard.writeText).not.toHaveBeenCalled();
    expect(clipboard.readText).toHaveBeenCalledTimes(1);
    press('Escape', false);
    expect(press('F3', false)).toBe(false);
    expect(row.cells[2]!.textContent).toBe('0');
    expect(press('F3')).toBe(false);
    expect(row.cells[2]!.textContent).toBe('0.02');
});

it('rejects a malformed clipboard block without changing any sample or undo history', () => {
    editor();
    const { select, paste, rows, click } = sheet();
    const before = rows();
    select(0, 0);
    for (const invalid of ['bad', '', '1e-']) {
        paste('λ (nm)\tn\tk\n410\t1.52\t0.02\n450\t' + invalid + '\t0.09\n');
        expect(rows()).toBe(before);
        expect(screen.getByRole('alert').textContent).toBe(me.pasteInvalidNumber(3, 2));
    }
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.curveEditor.undo }).disabled).toBe(true);
    paste('bad\n0.02');
    expect(rows()).toBe(before);
    expect(screen.getByRole('alert').textContent).toBe(me.pasteInvalidNumber(1, 1));
    paste('λ (nm)\tn\tk\r\n450\t1,52\t9e-2\r\n');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(rows()[0]).toMatchObject({ lam: '450', n: '1,52', k: '9e-2' });
    paste('470\t1.5\t');
    expect(screen.getByRole('alert').textContent).toBe(me.pasteInvalidNumber(1, 3));
    click(en.curveEditor.undo);
    expect(rows()).toBe(before);
});

it('pastes only into Ctrl-selected cells, in the same row order as Copy', () => {
    editor();
    const { select, paste, rows, shell } = sheet();
    select(2, 2);
    select(0, 2, true);
    const values = () => rows().map(row => row.k);
    paste('0.08');
    expect(values()).toEqual(['0.08', '0', '0.08']);
    const before = rows();
    paste('0.05\t0.07');
    expect(rows()).toBe(before);
    expect(screen.getByRole('alert').textContent).toBe(me.pasteMismatch);
    paste('0.03\n0.04');
    expect(values()).toEqual(['0.03', '0', '0.04']);
    expect(screen.queryByRole('alert')).toBeNull();
    const setData = vi.fn();
    fireEvent.copy(shell, { clipboardData: { setData } });
    expect(setData).toHaveBeenCalledWith('text/plain', '0.03\n0.04');
    fireEvent.keyDown(shell, { key: 'z', ctrlKey: true });
    expect(rows()).toBe(before);
});

it('rejects uneven or oversized clipboard blocks before they can overwrite a partial row', () => {
    editor();
    const { select, paste, rows } = sheet();
    const before = rows();
    select(0, 0);
    paste('400\t1.5\t0.09\n500\t1.4');
    expect(rows()).toBe(before);
    select(0, 2);
    paste('0.05\t0.07');
    expect(rows()).toBe(before);
    expect(screen.getByRole('alert').textContent).toBe(me.pasteMismatch);
});

it('keeps the n/k history at its limits when sorting an already sorted table', () => {
    editor();
    const { click, select, paste, rows, shell } = sheet();
    const undo = screen.getByRole<HTMLButtonElement>('button', { name: en.curveEditor.undo });
    const redo = screen.getByRole<HTMLButtonElement>('button', { name: en.curveEditor.redo });
    expect([undo.disabled, redo.disabled]).toEqual([true, true]);
    select(0, 2);
    paste('0.12');
    expect([undo.disabled, redo.disabled]).toEqual([false, true]);
    fireEvent.click(undo);
    expect([undo.disabled, redo.disabled]).toEqual([true, false]);
    click(me.sortRows);
    expect([undo.disabled, redo.disabled]).toEqual([true, false]);
    fireEvent.click(redo);
    expect(rows()[0]!.k).toBe('0.12');
    expect([undo.disabled, redo.disabled]).toEqual([false, true]);
    select(0, 2);
    fireEvent.keyDown(shell, { key: 'F3', ctrlKey: true });
    expect(shell.querySelector('[aria-selected=true]')).toBeTruthy();
});

it('keeps Undo and Redo together with space at the end of the toolbar', () => {
    editor();
    const group = screen.getByRole('button', { name: en.curveEditor.undo }).parentElement!;
    expect(within(group).getByRole('button', { name: en.curveEditor.redo })).toBeTruthy();
    expect(group.style.flexWrap).not.toBe('wrap');
    expect(parseFloat(group.style.paddingInlineEnd)).toBeGreaterThan(0);
});

it('steps Rows to keep with the themed hover arrows and accepts only valid counts', () => {
    editor(Array.from({ length: 58 }, (_, i) => [400 + i, 1.5, 0]));
    const { click, rows } = sheet();
    const field = () => screen.getByLabelText<HTMLInputElement>(me.rowsToKeep);
    click(me.reduceRows);
    const count = field();
    expect(count.type).toBe('text');
    expect(document.activeElement === count).toBe(true);
    expect(count.value).toBe('57');
    fireEvent.keyDown(count, { key: 'ArrowUp' });
    expect(count.value).toBe('57');
    fireEvent.mouseEnter(count);
    const down = screen.getByRole('button', { name: en.numberField.stepDown });
    fireEvent.pointerDown(down, { button: 0 });
    fireEvent.pointerUp(down);
    expect(count.value).toBe('56');
    fireEvent.wheel(count, { deltaY: 100, ctrlKey: true });
    expect(count.value).toBe('55');
    fireEvent.change(count, { target: { value: '2' } });
    fireEvent.keyDown(count, { key: 'ArrowDown' });
    expect(count.value).toBe('2');
    fireEvent.keyDown(count, { key: 'Escape' });
    expect(screen.queryByLabelText(me.rowsToKeep)).toBeNull();
    expect(rows()).toHaveLength(58);
    click(me.reduceRows);
    for (const value of ['', '1', '3.5', '58']) {
        fireEvent.change(field(), { target: { value } });
        fireEvent.keyDown(field(), { key: 'Enter' });
        expect(rows()).toHaveLength(58);
    }
    fireEvent.change(field(), { target: { value: '10' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(rows()).toHaveLength(10);
});

it('keeps keyboard undo in the table after toolbar edits, undo and redo', () => {
    editor([[400, 1.53, 0.01], [600, 1.51, 0.02], [800, 1.5, 0.03]]);
    const { click, rows, shell } = sheet();
    const shortcut = (key: string) => {
        expect(document.activeElement === shell).toBe(true);
        expect(fireEvent.keyDown(document.activeElement!, { key, ctrlKey: true })).toBe(false);
    };
    const original = rows();
    click('k = 0');
    expect(rows().every(r => r.k === '0')).toBe(true);
    shortcut('z');
    expect(rows()).toEqual(original);
    click(me.reduceRows);
    click(me.reduce);
    expect(rows()).toHaveLength(2);
    shortcut('z');
    expect(rows()).toEqual(original);
    click(en.curveEditor.redo);
    shortcut('z');
    expect(rows()).toEqual(original);
    shortcut('y');
    click(en.curveEditor.undo);
    shortcut('y');
    expect(rows()).toHaveLength(2);
});

it('keeps table history across Mechanical visits without undoing mechanical values', () => {
    editor([[400, 1.53, 0.1]]);
    const { click, rows } = sheet();
    const mechanical = () => fireEvent.click(screen.getByText(me.mechanicalTab));
    const optical = () => fireEvent.click(screen.getByText(me.nkTab));
    const ratio = () => screen.getByLabelText<HTMLInputElement>(me.mechanicalFields.poissonsRatio);
    const undo = () => screen.getByRole<HTMLButtonElement>('button', { name: en.curveEditor.undo });
    click('k = 0');
    mechanical();
    fireEvent.change(ratio(), { target: { value: '0.35' } });
    optical();
    expect(undo().disabled).toBe(false);
    click(en.curveEditor.undo);
    expect(rows()[0]!.k).toBe('0.1');
    mechanical();
    expect(ratio().value).toBe('0.35');
    optical();
    click(en.curveEditor.redo);
    expect(rows()[0]!.k).toBe('0');
    click(me.revert);
    expect(rows()[0]!.k).toBe('0.1');
    expect(undo().disabled).toBe(true);
    click('k = 0');
    click(me.saveMaterial);
    expect(undo().disabled).toBe(true);
});

it('fills a one-sample column without appending a row, but still appends on ordinary Enter', () => {
    editor([[400, 1.53, 0.1]]);
    const { click, header, rows, select, shell, table } = sheet();
    const enterZero = () => {
        fireEvent.keyDown(shell, { key: '0' });
        fireEvent.keyDown(within(table).getByRole('textbox'), { key: 'Enter' });
    };
    fireEvent.click(header);
    enterZero();
    expect(rows()).toHaveLength(1);
    click(me.saveMaterial);
    expect(getCatalog('lab')!.materials.test?.tabData).toEqual([[400, 1.53, 0]]);
    select(0, 2);
    enterZero();
    expect(rows()).toHaveLength(2);
});

it('fills all 1000 k cells, undoes the change, then keeps 100 original samples on save', () => {
    const tabData = Array.from({ length: 1000 }, (_, i) => [400 + i, 1.53 - i / 10000, 0.001 + i / 10000]);
    const test = { ...source, tabData, lambdaMax: 1.399 };
    initCatalogs({ lab: { id: 'lab', name: 'Lab', source: 'user', materials: { test } } });
    render(<MaterialEditor c={getPalette()} t={en} />);
    fireEvent.click(screen.getByText(source.name));
    const { header, table, shell, rows, click } = sheet();
    expect(table.rows.length).toBeLessThan(100);
    fireEvent.click(header);
    expect(document.activeElement).toBe(shell);
    fireEvent.keyDown(shell, { key: '0' });
    fireEvent.keyDown(within(table).getByRole('textbox'), { key: 'Enter' });
    expect(rows()).toHaveLength(1000);
    expect(rows().every(r => r.k === '0')).toBe(true);
    click(en.curveEditor.undo);
    expect(rows().map(r => Number(r.k))).toEqual(tabData.map(row => row[2]));
    click('k = 0');
    click(me.reduceRows);
    expect(screen.getByDisplayValue('100')).toBeTruthy();
    click(me.reduce);
    expect(rows()).toHaveLength(100);
    click(en.curveEditor.undo);
    expect(rows()).toHaveLength(1000);
    click(en.curveEditor.redo);
    expect(getCatalog('lab')!.materials.test?.tabData).toHaveLength(1000);
    click(me.saveMaterial);
    expect(getCatalog('lab')!.materials.test?.tabData).toEqual(
        Array.from({ length: 100 }, (_, i) => [...tabData[Math.round(999 * i / 99)]!.slice(0, 2), 0]));
});

it('pastes a block across rows, copies a column and fills a selection without changing n', () => {
    editor();
    const { header, shell, rows, paste, select } = sheet();
    select(1, 0);
    paste('500\t1.52\t0.04\n600\t1.51\t0.05\n700\t1.50\t0.06');
    expect(rows().map(r => r.lam)).toEqual(['400', '500', '600', '700']);
    fireEvent.click(header);
    const setData = vi.fn();
    fireEvent.copy(shell, { clipboardData: { setData } });
    expect(setData).toHaveBeenCalledWith('text/plain', '0\n0.04\n0.05\n0.06');
    paste('0.01');
    expect(rows().map(r => r.k)).toEqual(['0.01', '0.01', '0.01', '0.01']);
    expect(rows().map(r => r.n)).toEqual(['1.53', '1.52', '1.51', '1.50']);
    fireEvent.keyDown(shell, { key: 'Delete' });
    expect(rows().map(r => r.k)).toEqual(['', '', '', '']);
    fireEvent.keyDown(shell, { key: 'z', ctrlKey: true });
    expect(rows().every(r => r.k === '0.01')).toBe(true);
});
