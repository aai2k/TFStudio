import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../constants/locales/en.js';
import { dropTargetFolders, explorerRows, filterExplorerFolders, updateExplorerItemMtime } from '../components/panels/projectExplorerModel.js';
import { useFolderActions } from './useFolderActions.js';
import { useProjectPersistence } from './useProjectPersistence.js';
import { useProjectRemoval } from './useProjectRemoval.js';
import type { Folder, ProjectRow } from './projectTreeLoad.js';

afterEach(() => vi.unstubAllGlobals());

function linkedRows() {
    const original = { id: 'shared', name: 'Original' };
    const link = { id: 'shared', name: 'Link' };
    const second = { id: 'other', name: 'Second' };
    const folders: Folder[] = [
        { id: 'A', name: 'A', items: [original, link] },
        { id: 'B', name: 'B', items: [link, second] },
        { id: 'C', name: 'C', items: [] },
    ];
    const selected: ProjectRow = { ...link, folderId: 'B' };
    const selectedItems = [selected, { ...second, folderId: 'B' }];
    return { folders, selected, selectedItems };
}

function actions() {
    const { folders, selected, selectedItems } = linkedRows();
    const state = { folders, selected, selectedItems };
    const foldersRef = { current: folders };
    const evictDesigns = vi.fn();
    const setSelectedFolder = vi.fn();
    const report = vi.fn();
    const tree = {
        foldersRef, selectedItem: selected, selectedItems, evictDesigns, setSelectedFolder,
        setFolders: (update: (current: Folder[]) => Folder[]) => { state.folders = update(state.folders); },
        setSelectedItem: (update: (current: ProjectRow | null) => ProjectRow | null) => { state.selected = update(state.selected)!; },
        setSelectedItems: (update: (current: ProjectRow[]) => ProjectRow[]) => { state.selectedItems = update(state.selectedItems); },
        setLastClickedItem: vi.fn(), rehomeUnreadNames: vi.fn(), forgetUnreadNames: vi.fn(),
    };
    return {
        state,
        useActions() {
            const persistChange = useProjectPersistence(report, en);
            const args = { tree, persistChange, setInputDialog: vi.fn(), setMessageNotification: report, t: en };
            const removal = useProjectRemoval(args as Parameters<typeof useProjectRemoval>[0]);
            const move = useFolderActions(args as Parameters<typeof useFolderActions>[0]);
            return { ...removal, ...move };
        },
    };
}

it('moves and updates only the selected path when other rows share its design ID', async () => {
    const moveItem = vi.fn(async () => ({ success: true }));
    vi.stubGlobal('electronAPI', { moveItem });
    const { state, useActions } = actions();
    const { result } = renderHook(useActions);
    await result.current.moveItemsToFolder([state.selected], 'C');
    expect(moveItem).toHaveBeenCalledExactlyOnceWith('B', 'C', 'Link', 'shared');
    expect(state.selected.folderId).toBe('C');
    expect(state.folders.map(folder => folder.items.map(item => item.name)))
        .toEqual([['Original', 'Link'], ['Second'], ['Link']]);
});

it('deletes only the specified files with a shared design ID', async () => {
    const deleteItem = vi.fn(async () => ({ success: true }));
    vi.stubGlobal('electronAPI', { deleteItem });
    const { state, useActions } = actions();
    const { result } = renderHook(useActions);
    await result.current.removeSelectedItems(state.selectedItems);
    expect(deleteItem.mock.calls).toEqual([['B', 'Link', 'shared'], ['B', 'Second', 'other']]);
    expect(state.folders[0]?.items.map(item => item.name)).toEqual(['Original', 'Link']);
    expect(state.folders[1]?.items).toEqual([]);
});

it('uses the named row for a program delete when its folder holds two paths to one design', async () => {
    const deleteItem = vi.fn(async () => ({ success: true }));
    vi.stubGlobal('electronAPI', { deleteItem });
    const { state, useActions } = actions();
    const { result } = renderHook(useActions);
    await expect(result.current.removeItemForProgram({ ...state.selected, folderId: 'A' })).resolves.toBe('deleted');
    expect(deleteItem).toHaveBeenCalledExactlyOnceWith('A', 'Link', 'shared');
    expect(state.folders[0]?.items.map(item => item.name)).toEqual(['Original']);
});

it('renders every linked row with a separate key and offers its actual move targets', () => {
    const { folders, selected } = linkedRows();
    const keys = explorerRows(folders, { allExpanded: true }).map(row => row.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(dropTargetFolders(folders, [selected]).map(folder => folder.id)).toEqual(['A', 'C']);
});

function folderOrder(folders: Folder[], sortMode = 'date-new') {
    return explorerRows(folders, { sortMode }).filter(row => row.type === 'folder').map(row => row.folder.id);
}

it('puts a newly created empty project first under Date (newest)', async () => {
    vi.stubGlobal('electronAPI', { createFolder: async () => ({ success: true, mtime: 300 }) });
    const { state, useActions } = actions();
    const { result } = renderHook(useActions);
    await result.current.createTopFolder('test');
    expect(state.folders.find(f => f.id === 'test')?.mtime).toBe(300);
    expect(folderOrder(state.folders)).toEqual(['test', 'A', 'B', 'C']);
    expect(folderOrder(state.folders, 'date-old')).toEqual(['A', 'B', 'C', 'test']);
});

it('keeps folder dates while a search hides the latest design and preserves design date order', () => {
    const folders = [
        { id: 'B', name: 'B', expanded: true, mtime: 10, items: [
            { id: '1', name: 'Coating', mtime: 100 }, { id: '2', name: 'Window', mtime: 300 },
        ] },
        { id: 'A', name: 'A', expanded: true, mtime: 200, items: [{ id: '3', name: 'Coating', mtime: 150 }] },
    ];
    const filtered = filterExplorerFolders(folders, 'Coating');
    const rows = explorerRows(filtered, { sortMode: 'date-new', fullTree: folders });
    expect(rows.filter(row => row.type === 'folder').map(row => row.folder.id)).toEqual(['B', 'A']);
    const designs = explorerRows(folders, { sortMode: 'date-new' }).filter(row => row.type === 'item');
    expect(designs.map(row => row.item.id)).toEqual(['2', '1', '3']);
});

it('sorts folders by the latest saved design even inside a collapsed subfolder', () => {
    const folders = [
        { id: 'test', name: 'test', expanded: true, items: [{ id: 'b', name: 'bull', mtime: 200 }] },
        { id: 'Archive', name: 'Archive', items: [] },
        { id: 'Archive/Old', name: 'Old', items: [{ id: 'a', name: 'AR', mtime: 100 }] },
    ];
    expect(folderOrder(folders)).toEqual(['test', 'Archive']);
    expect(folderOrder(folders, 'date-old')).toEqual(['Archive', 'test']);
    expect(folderOrder(folders, 'name-asc')).toEqual(['Archive', 'test']);
    expect(folderOrder(folders, 'name-desc')).toEqual(['test', 'Archive']);
    const saved = updateExplorerItemMtime(folders, 'a', 300);
    expect(folderOrder(saved)).toEqual(['Archive', 'test']);
    expect(folderOrder(saved, 'date-old')).toEqual(['test', 'Archive']);
});
