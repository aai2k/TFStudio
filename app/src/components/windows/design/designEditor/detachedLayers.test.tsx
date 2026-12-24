// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { AppShortcut } from '../../../../hooks/useAppCommands.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { appShortcutFor } from '../../../../utils/misc/appShortcuts.js';
import { PopoutWindow } from '../../../docking/PopoutWindow.js';
import { DesignEditor } from './DesignEditor.js';
import { parseLayers, serializeLayers } from './layerClipboard.js';
import { designEditorSession } from './sessionState.js';

afterEach(() => {
    cleanup();
    designEditorSession.reset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function openEditor() {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const view = frame.contentWindow!;
    vi.spyOn(view, 'close').mockImplementation(() => frame.remove());
    const doc = view.document;
    let text = '';
    const clipboard = {
        writeText: vi.fn(async (value: string) => { text = value; }),
        readText: vi.fn(async () => text),
    };
    const deferRead = () => {
        let finish!: (value: string) => void;
        clipboard.readText.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        return (value: string) => act(async () => finish(value));
    };
    vi.stubGlobal('electronAPI', { clipboard });
    const browser = { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') };
    Object.defineProperty(view.navigator, 'clipboard', { value: browser });
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: browser } }));
    const shortcut = vi.fn((event: KeyboardEvent) => {
        const action = appShortcutFor(event);
        if (action) event.preventDefault();
        return action;
    });
    const design = {
        ...makeDefaultDesign(), surfaceMode: 'both_independent',
        frontLayers: [
            { id: 'a', material: 'SiO2', thickness: 100 },
            { id: 'b', material: 'TiO2', thickness: 75 },
        ],
        backLayers: [{ id: 'c', material: 'SiO2', thickness: 50 }],
    };
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    const changed = vi.fn();
    const draw = () => <AppShortcut.Provider value={shortcut}>
        <PopoutWindow id="design" title="Design Editor" openWindow={() => view}>
            <DesignProvider {...state} onDesignChange={changed} getDesignState={() => state}>
                <DesignEditor c={getPalette()} t={en} />
            </DesignProvider>
        </PopoutWindow>
    </AppShortcut.Provider>;
    const { rerender } = render(draw());
    const replaceDesign = () => {
        state.designs = { [design.id]: { ...design, frontLayers: [] } };
        rerender(draw());
    };
    const row = (id: string) => doc.querySelector<HTMLElement>(`[data-layer-id="${id}"]`)!;
    const cell = (id: string) => row(id).querySelector<HTMLElement>('[data-tour="thickness"]')!;
    const press = (key: string, ctrlKey = true) => fireEvent.keyDown(doc.activeElement!, { key, ctrlKey });
    const thicknesses = (side: 'frontLayers' | 'backLayers' = 'frontLayers') =>
        (changed.mock.lastCall![1] as typeof design)[side].map(layer => layer.thickness);
    return { doc, ui: within(doc.body), row, cell, press, changed, thicknesses, replaceDesign, deferRead, clipboard, browser, shortcut };
}

it('copies a thickness range and pastes a new column in one edit in the detached Design Editor', async () => {
    const { cell, press, clipboard, browser, changed, thicknesses } = openEditor();
    fireEvent.click(cell('b'));
    fireEvent.click(cell('a'), { shiftKey: true });
    expect(press('c')).toBe(false);
    expect(clipboard.writeText).toHaveBeenCalledWith('75.00\n100.00');
    clipboard.readText.mockResolvedValueOnce('60\r\n90');
    await act(async () => { expect(press('v')).toBe(false); });
    expect(changed).toHaveBeenCalledOnce();
    expect(thicknesses()).toEqual([90, 60]);
    expect(browser.readText).not.toHaveBeenCalled();
    expect(browser.writeText).not.toHaveBeenCalled();
});

it('exchanges whole layers between shortcuts and the row menu in display order', async () => {
    const { doc, row, press, ui, clipboard, thicknesses, browser } = openEditor();
    const menu = en.designEditor.layerContextMenu;
    fireEvent.click(row('b'));
    press('c');
    expect(parseLayers(clipboard.writeText.mock.lastCall?.[0])).toEqual([{ material: 'TiO2', thickness: 75, locked: false }]);
    await act(async () => { fireEvent.contextMenu(row('a')); });
    fireEvent.click(ui.getByText(menu.pasteAbove(1)));
    expect(thicknesses()).toEqual([100, 75, 75]);
    (doc.activeElement as HTMLElement).blur();
    await act(async () => { fireEvent.contextMenu(row('a')); });
    fireEvent.click(ui.getByText(menu.copy));
    await act(async () => { expect(press('v')).toBe(false); });
    expect(thicknesses()).toEqual([100, 100, 75]);
    expect(browser.readText).not.toHaveBeenCalled();
    expect(browser.writeText).not.toHaveBeenCalled();
});

it('keeps copied layers available on the back coating when the web demo cannot access the clipboard', async () => {
    const { row, cell, press, ui, browser, thicknesses } = openEditor();
    vi.stubGlobal('electronAPI', undefined);
    browser.writeText.mockRejectedValue(new Error('blocked'));
    browser.readText.mockRejectedValue(new Error('blocked'));
    fireEvent.click(row('b'));
    press('c');
    fireEvent.click(ui.getByRole('button', { name: en.designEditor.backCoating }));
    fireEvent.click(cell('c'));
    await act(async () => { press('v'); });
    expect(browser.readText).toHaveBeenCalledOnce();
    expect(browser.writeText).toHaveBeenCalledOnce();
    expect(thicknesses('backLayers')).toEqual([50, 75]);
});

it.each(['cell', 'row'])('never pastes a stale %s on a failed or empty desktop read', async target => {
    const { row, cell, press, clipboard, changed, browser } = openEditor();
    const select = target === 'cell' ? cell : row;
    fireEvent.click(select('b'));
    press('c');
    fireEvent.click(select('a'));
    clipboard.readText.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce('');
    await act(async () => { press('v'); });
    await act(async () => { press('v'); });
    expect(changed).not.toHaveBeenCalled();
    expect(browser.readText).not.toHaveBeenCalled();
});

it('does not use a previous layer copy when the native clipboard is unavailable', async () => {
    const { row, press, changed, browser } = openEditor();
    fireEvent.click(row('b'));
    await act(async () => { press('c'); });
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    fireEvent.click(row('a'));
    await act(async () => { press('v'); });
    expect(changed).not.toHaveBeenCalled();
    expect(browser.readText).not.toHaveBeenCalled();
});

it('keeps menu paste disabled until a fresh read and discards it when the design changes', async () => {
    const { row, press, clipboard, ui, replaceDesign, deferRead } = openEditor();
    const menu = en.designEditor.layerContextMenu;
    fireEvent.click(row('a'));
    press('c');
    const finish = deferRead();
    fireEvent.contextMenu(row('b'));
    expect(ui.getByText(menu.pasteAbove(0)).closest('[role="menuitem"]')?.getAttribute('aria-disabled')).toBe('true');
    replaceDesign();
    await finish(clipboard.writeText.mock.lastCall![0]);
    expect(ui.queryByRole('menu')).toBeNull();
});

it('exports the visible stack as TSV through the desktop clipboard', async () => {
    const { ui, clipboard, browser } = openEditor();
    const { tools, layerTools } = en.designEditor;
    fireEvent.click(ui.getByRole('button', { name: tools.label }));
    await act(async () => { fireEvent.click(ui.getByRole('menuitem', { name: tools.copyTable })); });
    expect(clipboard.writeText).toHaveBeenCalledWith('Material\tThickness (nm)\nTiO2 (anatase)\t75\nSiO2 (Fused Silica)\t100');
    expect(ui.getByText(layerTools.copiedTable(2))).toBeTruthy();
    expect(browser.writeText).not.toHaveBeenCalled();
});

it.each(['cell', 'row'])('ignores a delayed %s paste after a design change', async target => {
    const { row, cell, press, changed, replaceDesign, deferRead } = openEditor();
    const finish = deferRead();
    fireEvent.click(target === 'cell' ? cell('b') : row('b'));
    press('v');
    replaceDesign();
    await finish(target === 'cell' ? '42' : serializeLayers([{ material: 'SiO2', thickness: 42 }]));
    expect(changed).not.toHaveBeenCalled();
});

it('drops a pending paste when the user starts editing the same cell', async () => {
    const { doc, cell, press, changed, deferRead } = openEditor();
    const finish = deferRead();
    fireEvent.click(cell('a'));
    press('v');
    press('F2', false);
    await waitFor(() => expect(doc.activeElement?.hasAttribute('data-thickness-edit')).toBe(true));
    await finish('42');
    expect(changed).not.toHaveBeenCalled();
});

it('routes history once from the detached table and leaves an active thickness input alone', async () => {
    const { cell, press, shortcut, doc } = openEditor();
    fireEvent.click(cell('a'));
    expect(press('z')).toBe(false);
    expect(press('y')).toBe(false);
    expect(press('F3', false)).toBe(false);
    expect(press('F3')).toBe(false);
    expect(shortcut.mock.results.map(call => call.value)).toEqual(['undo', 'redo', 'undo', 'redo']);
    press('F2', false);
    await waitFor(() => expect(doc.activeElement).toBe(cell('a').querySelector('[data-thickness-edit]')));
    expect(press('z')).toBe(true);
    expect(press('v')).toBe(true);
    press('Escape', false);
    await waitFor(() => expect(doc.activeElement).toBe(cell('a').closest('[tabindex="0"]')));
    expect(press('F3', false)).toBe(false);
    expect(shortcut.mock.results.at(-1)?.value).toBe('undo');
});
