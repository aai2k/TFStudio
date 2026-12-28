// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { DesignEditor } from './DesignEditor.js';
import * as cells from './ThicknessCell.js';
import { QuantizeDialog } from './LayerToolDialogs.js';
import { designEditorSession } from './sessionState.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    designEditorSession.reset();
    vi.unstubAllGlobals();
});

function switchingEditor(thickness = 75) {
    const stack = (name: string, thickness: number) => ({
        ...makeDefaultDesign(name),
        frontLayers: [
            { id: 'a', material: 'builtin:SiO2', thickness: 100 },
            { id: 'b', material: 'builtin:TiO2', thickness },
            { id: 'c', material: 'builtin:SiO2', thickness: 150 },
        ],
    });
    const a = stack('A', thickness);
    const b = stack('B', 95);
    const state = { designs: { [a.id]: a, [b.id]: b }, activeDesignId: a.id };
    const changed = vi.fn();
    const c = getPalette();
    const getDesignState = () => state;
    const draw = () => h(DesignProvider, { ...state, onDesignChange: changed, getDesignState },
        h(DesignEditor, { c, t: en }));
    const { container, rerender } = render(draw());
    const row = (id: string) => container.querySelector<HTMLElement>(`[data-layer-id="${id}"]`)!;
    const show = (design: typeof a) => {
        state.activeDesignId = design.id;
        rerender(draw());
    };
    return { row, changed, refresh: () => rerender(draw()), switchToB: () => show(b), switchToA: () => show(a) };
}

it.each(['linux', 'win32', 'darwin'])('keeps physical thickness semibold on %s', platform => {
    vi.stubGlobal('electronAPI', { platform });
    const row = switchingEditor().row('b');
    const [nm, ot] = row.querySelectorAll<HTMLElement>('.tf-layer-thickness');
    expect(nm!.style.fontWeight).toBe('600');
    expect(nm!.style.fontFamily.includes('Adwaita Sans')).toBe(platform === 'linux');
    expect(ot!.style.fontWeight).toBe('400');
});

it('leaves room for the arrows without changing digit size on hover on Linux', () => {
    vi.stubGlobal('electronAPI', { platform: 'linux' });
    const row = switchingEditor(9999.99).row('b');
    const nm = row.querySelector<HTMLElement>('.tf-layer-thickness')!;
    const size = nm.style.fontSize;
    fireEvent.mouseEnter(nm);
    expect(nm.childElementCount).toBeGreaterThan(0);
    expect(nm.style.fontSize).toBe(size);
    expect(nm.textContent).toContain('9999.99');
});

it('skips unchanged layer cells on a parent render and a row selection', () => {
    const editor = switchingEditor();
    const display = vi.spyOn(cells, 'ThicknessCell');
    editor.refresh();
    expect(display).not.toHaveBeenCalled();
    fireEvent.click(editor.row('b'));
    expect(display).toHaveBeenCalled();
    expect(display.mock.calls.every(([props]) => props.value_nm === 75)).toBe(true);
});

it('reuses untouched rows with matching layer IDs and displays the new values', () => {
    const { row, switchToB } = switchingEditor();
    const before = row('b');
    switchToB();
    expect(row('b')).toBe(before);
    expect(before.textContent).toContain('95.00');
});

it('keeps a thickness draft out of a design with the same layer IDs', () => {
    const { row, changed, switchToB } = switchingEditor();
    fireEvent.doubleClick(screen.getByText('75.00'));
    const input = row('b').querySelector('input')!;
    fireEvent.change(input, { target: { value: '81' } });
    switchToB();
    expect(row('b').querySelector('input')).toBeNull();
    expect(row('b').textContent).toContain('95.00');
    expect(changed).not.toHaveBeenCalled();
});

it('moves the selected rows together and uses only the new design after a switch', () => {
    const { row, changed, switchToB } = switchingEditor();
    const moveDown = () => fireEvent.click(within(row('b')).getByRole('button', { name: en.designEditor.moveDownRow }));
    fireEvent.click(row('c'));
    fireEvent.click(row('b'), { shiftKey: true });
    moveDown();
    const order = () => changed.mock.lastCall![1].frontLayers.map((layer: { thickness: number }) => layer.thickness);
    expect(order()).toEqual([75, 150, 100]);

    switchToB();
    moveDown();
    expect(order()).toEqual([95, 100, 150]);
});

it('restores a whole-row selection when returning from another design', () => {
    const { row, switchToB, switchToA } = switchingEditor();
    fireEvent.click(row('b'));
    const original = row('b');
    const selected = original.style.backgroundColor;
    expect(selected).not.toBe(row('a').style.backgroundColor);
    switchToB();
    expect(row('b')).toBe(original);
    expect(row('b').style.backgroundColor).toBe(row('a').style.backgroundColor);
    switchToA();
    expect(row('b')).toBe(original);
    expect(row('b').style.backgroundColor).toBe(selected);
});

it('keeps the scroll offset and copied cells across a design switch', async () => {
    vi.stubGlobal('electronAPI', undefined);
    const { row, changed, switchToB } = switchingEditor();
    const viewport = () => row('b').parentElement!;
    const select = () => fireEvent.click(row('b').querySelector('[data-tour="thickness"]')!);
    const shortcut = (key: string) => fireEvent.keyDown(document.activeElement!, { key, ctrlKey: true });
    fireEvent.scroll(viewport(), { target: { scrollTop: 26, scrollLeft: 8 } });
    select();
    shortcut('c');
    switchToB();
    expect(viewport().scrollTop).toBe(26);
    expect(viewport().scrollLeft).toBe(8);
    select();
    await act(async () => { shortcut('v'); });
    expect(changed.mock.lastCall![1].frontLayers[1].thickness).toBe(75);
});

it.each([false, true])('waits for both merit readings in the layer preview box (cone enabled: %s)', async enabled => {
    const design = {
        ...makeDefaultDesign(), backLayers: [], cone: { enabled, halfAngleDeg: 5 },
        frontLayers: [{ id: 'a', material: 'builtin:SiO2', thickness: 100.123 }],
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, weight: 1, target: 5 }],
    };
    const readings: ((mf: number) => void)[] = [];
    vi.stubGlobal('electronAPI', { analysisEvaluate: () => new Promise(resolve => {
        readings.push(mf => resolve({ mf, omf: mf, computed: [mf], errors: [null], bandLevels: [null] }));
    }) });
    render(h(QuantizeDialog, { design, side: 'front', c: getPalette(), t: en, hold: false, onApply: vi.fn(), onClose: vi.fn() }));
    const status = screen.getByText(en.analysisEvaluation.computing);
    expect(status.classList.contains('tf-delayed-show')).toBe(true);
    const box = status.parentElement!;
    const padding = box.style.padding;
    await act(async () => readings[0]!(3));
    expect(screen.queryByText(en.designEditor.layerTools.meritUnavailable)).toBeNull();
    await act(async () => readings[1]!(2));
    expect(screen.getByText(/Δ -1\.000e\+0/).parentElement).toBe(box);
    expect(box.style.padding).toBe(padding);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '2' } });
    expect(screen.queryByText(/Δ/)).toBeNull();
    await act(async () => readings[2]!(4));
    expect(screen.getByText(/Δ \+1\.000e\+0/).parentElement).toBe(box);
});

it('retunes both coatings by default and changes only λ₀ when keeping physical thickness', () => {
    const design = {
        ...makeDefaultDesign('Two faces'),
        referenceWavelength: 550,
        surfaceMode: 'both_independent',
        frontLayers: [{ id: 'a', material: 'builtin:SiO2', thickness: 100 }],
        backLayers: [{ id: 'b', material: 'builtin:TiO2', thickness: 75 }],
    };
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    const changed = vi.fn();
    const { container } = render(h(DesignProvider, { ...state, onDesignChange: changed, getDesignState: () => state },
        h(DesignEditor, { c: getPalette('Charcoal'), t: en })));
    const checkbox = screen.getByRole('checkbox', { name: en.designEditor.keepPhysical }) as HTMLInputElement;
    const edit = (value: string) => {
        const input = container.querySelector('[data-tour="reference-wavelength"]')!;
        fireEvent.focus(input);
        fireEvent.change(input, { target: { value } });
        fireEvent.blur(input);
        return changed.mock.lastCall![1] as typeof design;
    };
    expect(checkbox.checked).toBe(false);
    const retuned = edit('620');
    expect(retuned.referenceWavelength).toBe(620);
    expect(retuned.frontLayers[0]!.thickness).toBeGreaterThan(100);
    expect(retuned.backLayers[0]!.thickness).toBeGreaterThan(75);
    fireEvent.click(screen.getByText('Keep phys. thickness'));
    expect(checkbox.checked).toBe(true);
    expect(edit('650')).toEqual({ ...design, referenceWavelength: 650 });
});

it('starts a new undo step after toggling physical thickness between wavelength nudges', () => {
    const design = { ...makeDefaultDesign(), referenceWavelength: 550 };
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    const changed = vi.fn();
    const editor = () => h(DesignProvider, { ...state, onDesignChange: changed, getDesignState: () => state },
        h(DesignEditor, { c: getPalette('Charcoal'), t: en }));
    const { container, rerender } = render(editor());
    const nudge = () => {
        fireEvent.keyDown(container.querySelector('[data-tour="reference-wavelength"]')!, { key: 'ArrowUp' });
        state.designs = { [design.id]: changed.mock.lastCall![1] };
        rerender(editor());
    };
    nudge();
    nudge();
    expect(changed.mock.lastCall![2]).toEqual({ grouped: true, compareDirty: true });
    fireEvent.click(screen.getByRole('checkbox', { name: en.designEditor.keepPhysical }));
    nudge();
    expect(changed.mock.lastCall![2]?.grouped).toBeFalsy();
    cleanup();
    render(editor());
    const checkbox = screen.getByRole('checkbox', { name: en.designEditor.keepPhysical }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
});

it.each(['front', 'back'] as const)('saves the %s coating from the Design Editor Tools menu', async side => {
    const design = {
        ...makeDefaultDesign('Test design'),
        surfaceMode: 'both_independent',
        frontLayers: [{ id: 'front', material: 'SiO2', thickness: 100 }],
        backLayers: [{ id: 'back', material: 'TiO2', thickness: 75 }],
    };
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    const saveCoating = vi.fn(async () => ({ success: true }));
    vi.stubGlobal('electronAPI', { saveCoating });
    render(h(DesignProvider, { ...state, onDesignChange: vi.fn(), getDesignState: () => state },
        h(DesignEditor, { c: getPalette('Charcoal'), t: en })));

    const { tools, frontCoating, backCoating } = en.designEditor;
    const dialog = en.coatingLibrary.saveDialog;
    fireEvent.click(screen.getByRole('button', { name: side === 'front' ? frontCoating : backCoating }));
    fireEvent.click(screen.getByRole('button', { name: tools.label }));
    expect(screen.getByRole('menu', { name: tools.label }).style.userSelect).toBe('none');
    fireEvent.click(screen.getByRole('menuitem', { name: tools.saveToLibrary }));

    fireEvent.click(screen.getByRole('button', { name: dialog.save }));
    const name = `Test design ${side}`;
    const { material, thickness } = (side === 'front' ? design.frontLayers : design.backLayers)[0]!;
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(dialog.saved(name)));
    expect(saveCoating).toHaveBeenCalledWith(expect.objectContaining({ name, layers: [{ material, thickness }] }), undefined);
    expect(screen.queryByRole('heading', { name: dialog.title })).toBeNull();
});
