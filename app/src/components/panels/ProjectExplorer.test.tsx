import { Profiler } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { useDesignStore } from '../../hooks/useDesignStore.js';
import { useProjectTree } from '../../hooks/useProjectTree.js';
import { ProjectExplorer } from './ProjectExplorer.js';

function Explorer() {
    const store = useDesignStore();
    const project = useProjectTree({
        store, openTool: vi.fn(), onRestoreLayout: vi.fn(), setInputDialog: vi.fn(),
        setMessageNotification: vi.fn(), t: en,
    });
    return <ProjectExplorer {...project} c={getPalette('Light')} t={en} setInputDialog={vi.fn()}
        showInFileManager={project.showInFileManager ?? undefined} />;
}

async function openExplorer(onRender = vi.fn()) {
    const folders = [
        { id: 'Optics', name: 'Optics', expanded: true, items: [] },
        { id: 'Optics/Filters', name: 'Filters', expanded: true, items: [{ id: 'a', name: 'Bandpass' }] },
        { id: 'Other', name: 'Other', expanded: false, items: [{ id: 'b', name: 'Mirror' }] },
    ];
    vi.stubGlobal('electronAPI', { loadFolders: async () => ({ success: true, unreadable: 0, folders }) });
    render(<Profiler id="explorer" onRender={onRender}><Explorer /></Profiler>);
    await screen.findByText('Bandpass');
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
});

it('resizes without rendering the tree on each move and finishes on blur', async () => {
    const renderTree = vi.fn();
    await openExplorer(renderTree);
    const handle = screen.getByRole('separator', { name: en.explorer.title });
    const panel = handle.closest<HTMLElement>('[data-tour="explorer"]')!;
    renderTree.mockClear();
    fireEvent.mouseDown(handle, { clientX: 240 });
    for (const [x, width] of [[50, 160], [600, 500], [285, 285]] as const) {
        fireEvent.mouseMove(document, { clientX: x });
        expect(panel.style.width).toBe(`${width}px`);
    }
    expect(renderTree).not.toHaveBeenCalled();
    fireEvent.blur(window);
    fireEvent.mouseMove(document, { clientX: 400 });
    expect(panel.style.width).toBe('285px');
    fireEvent.click(screen.getByRole('button', { name: en.explorer.hidePanel }));
    fireEvent.click(screen.getByRole('button', { name: en.explorer.showPanel }));
    expect(panel.style.width).toBe('285px');
});

it('collapses a mixed tree and expands every level with the same button', async () => {
    await openExplorer();
    const button = screen.getByRole('button', { name: en.explorer.collapseAll });
    fireEvent.click(button);
    expect(screen.queryByText('Filters')).toBeNull();
    expect(screen.getByRole('button', { name: en.explorer.expandAll })).toBe(button);
    fireEvent.click(button);
    expect(screen.getByText('Bandpass')).toBeTruthy();
    expect(screen.getByText('Mirror')).toBeTruthy();
    expect(button.title).toBe(en.explorer.collapseAll);
});

it('keeps design and folder rows draggable except while renaming', async () => {
    await openExplorer();
    for (const [name, rename] of [['Bandpass', en.explorer.renameF2], ['Filters', en.explorer.renameFolderF2]] as const) {
        const row = screen.getByText(name).closest<HTMLElement>('[draggable]')!;
        expect(row.draggable).toBe(true);
        fireEvent.mouseEnter(row);
        fireEvent.click(screen.getByRole('button', { name: rename }));
        const input = screen.getByRole<HTMLInputElement>('textbox');
        expect(input.value).toBe(name);
        expect(input.selectionEnd).toBe(name.length);
        expect(row.draggable).toBe(false);
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(row.draggable).toBe(true);
        fireEvent.mouseLeave(row);
    }
    expect(screen.getByText('Bandpass')).toBeTruthy();
});

it('ignores open subfolders hidden by a closed parent and keeps searches expanded', async () => {
    await openExplorer();
    fireEvent.click(screen.getByText('Optics'));
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'Bandpass' } });
    expect(screen.getByText('Bandpass')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.explorer.collapseAll }).disabled).toBe(true);
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.queryByText('Bandpass')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en.explorer.expandAll }));
    expect(screen.getByText('Bandpass')).toBeTruthy();
    expect(screen.getByText('Mirror')).toBeTruthy();
});
