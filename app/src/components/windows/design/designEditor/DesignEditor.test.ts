// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { DesignEditor } from './DesignEditor.js';
import { QuantizeDialog } from './LayerToolDialogs.js';
import { designEditorSession } from './sessionState.js';

afterEach(() => {
    cleanup();
    designEditorSession.reset();
    vi.unstubAllGlobals();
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
    expect(changed.mock.lastCall![2]?.transient).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: en.designEditor.keepPhysical }));
    nudge();
    expect(changed.mock.lastCall![2]?.transient).toBeFalsy();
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
