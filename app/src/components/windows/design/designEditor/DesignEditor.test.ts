// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { DesignEditor } from './DesignEditor.js';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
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
