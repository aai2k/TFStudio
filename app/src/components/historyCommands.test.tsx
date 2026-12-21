import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../constants/colorPalettes.js';
import en from '../constants/locales/en.js';
import { useDesignStore } from '../hooks/useDesignStore.js';
import { DesignProvider } from '../state/DesignContext.js';
import { QuickAccessBar } from './QuickAccessBar.js';
import { Toolbar } from './Toolbar.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

function mountCommands(width = 500) {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    let store: ReturnType<typeof useDesignStore>;
    const onToolAction = vi.fn((id: string) => {
        if (id === 'undo' || id === 'redo') store[id]();
    });
    const props = { t: en, onToolAction, onMenuAction: vi.fn() };
    function Commands() {
        store = useDesignStore();
        return <DesignProvider designs={store.designs} activeDesignId={store.activeDesignId}
            getDesignState={store.getDesignState} onDesignChange={store.handleDesignChange}
            historyView={store.historyView} onJumpToHistory={store.jumpToHistory}>
            <QuickAccessBar ids={['undo', 'redo']} {...props} />
            <Toolbar c={getPalette()} {...props} />
        </DesignProvider>;
    }
    render(<Commands />);
    const activate = (id: string) => act(() => store.activateDesign({ id }));
    const edit = (value: number) => act(() => {
        const id = store.activeDesignId!;
        store.handleDesignChange(id, { ...store.designs[id]!, referenceWavelength: value });
    });
    const jump = (index: number) => act(() => store.jumpToHistory(index));
    return { activate, edit, jump, onToolAction };
}

function buttons(id: 'undo' | 'redo') {
    return screen.getAllByTitle<HTMLButtonElement>(en.toolbar.tooltips[id]);
}

function expectCommands(undo: boolean, redo: boolean) {
    expect(buttons('undo').map(b => !b.disabled)).toEqual([undo, undo]);
    expect(buttons('redo').map(b => !b.disabled)).toEqual([redo, redo]);
}

it('keeps Quick Access and the ribbon in step with edits, History jumps and design switches', () => {
    const { activate, edit, jump, onToolAction } = mountCommands();
    expectCommands(false, false);
    fireEvent.click(buttons('undo')[0]!);
    expect(onToolAction).not.toHaveBeenCalled();
    activate('A');
    expectCommands(false, false);
    edit(500);
    expectCommands(true, false);
    edit(600);
    fireEvent.click(buttons('undo')[1]!);
    expectCommands(true, true);
    activate('B');
    expectCommands(false, false);
    activate('A');
    expectCommands(true, true);
    jump(0);
    expectCommands(false, true);
    fireEvent.click(buttons('redo')[0]!);
    expectCommands(true, true);
    edit(700);
    expectCommands(true, false);
    expect(screen.getByTitle<HTMLButtonElement>(en.toolbar.tooltips.history).disabled).toBe(false);
});

it('disables empty history actions in overflow and blocks mouse and keyboard activation in search', () => {
    const { activate, edit, onToolAction } = mountCommands(26);
    activate('A');
    fireEvent.click(screen.getByLabelText(en.titleBar.moreCommands, { selector: 'summary' }));
    expectCommands(false, false);
    fireEvent.click(buttons('redo')[0]!);
    expect(onToolAction).not.toHaveBeenCalled();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'Undo' } });
    const result = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Undo Setup' });
    expect(result().disabled).toBe(true);
    fireEvent.click(result());
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onToolAction).not.toHaveBeenCalled();
    edit(500);
    expect(result().disabled).toBe(false);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onToolAction).toHaveBeenCalledWith('undo');
    expectCommands(false, true);
});
