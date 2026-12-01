/**
 * Deleting: one design, the designs the explorer has selected, or a whole
 * project folder with everything filed under it.
 *
 * Each design leaves the same trace behind: the selection, the dirty flag, the
 * disk baseline and any window showing it. `evictDesigns` is where that is
 * cleared. What differs is only which designs go and what happens to the folder
 * list.
 *
 * A design is deleted by its folder and name, which is how its file is named,
 * and its id goes with them: the main process leaves alone a file that holds
 * another design by now.
 *
 * Deleted files go to the Recycle Bin. Where the bin refuses them, nothing is
 * deleted and the user is asked once per delete whether to delete for good; a
 * delete a program makes through the live link is refused instead.
 */

import { folderSubtree, isFolderWithin, projectRowKey, rowFileFailure } from '../components/panels/projectExplorerModel.js';

import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { useProjectPersistence } from './useProjectPersistence.js';
import type { Item, Folder, ProjectRow } from './projectTreeLoad.js';
declare const React: typeof import('react');
type Options = { permanent?: boolean };
type Tree = {
    foldersRef: MutableRefObject<Folder[]>; setFolders: Dispatch<SetStateAction<Folder[]>>;
    selectedItems: ProjectRow[]; selectedItem: ProjectRow | null; setSelectedFolder: Dispatch<SetStateAction<Folder | null>>;
    evictDesigns: (ids: Set<string>, predicate: (folder: Folder, item: Item) => boolean) => void;
    forgetUnreadNames: (folderId: string) => void;
};
type Words = { dialogs: { noBin: { one: (name: string) => string; several: (count: number) => string };
    deleteDesign: { confirm: string }; deleteDesigns: { confirm: string }; deleteProject: { confirm: string } };
    explorer: { notThisDesign: (name: string) => string; fileGone: (name: string) => string; folderFilesLeft: (name: string, count: number) => string } };
type Dialog = { confirm: boolean; danger: boolean; title: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void };
type Inputs = { tree: Tree; persistChange: ReturnType<typeof useProjectPersistence>; setInputDialog: (dialog: Dialog | null) => void;
    setMessageNotification: (notice: { type: string; message: string }) => void; t: Words };
type Actions = Tree & Omit<Inputs, 'tree'>;
type Host = Window & { electronAPI?: { deleteItem?: (folder: string, name: string, id: string, options?: Options) => Promise<{ success: boolean }>;
    deleteFolder?: (folder: string, options?: Options) => Promise<{ success: boolean; filesLeft?: number }> } };
const { useRef, useCallback } = React;

// The main process's answer when the Recycle Bin refused a delete.
const NO_BIN = 'no-bin';

// Ask whether to delete for good what the Recycle Bin refused.
function askDeleteForGood(a: Actions, question: string, confirmLabel: string, deleteForGood: () => void) {
    a.setInputDialog({
        confirm: true, danger: true,
        title: question,
        confirmLabel,
        onConfirm: () => { a.setInputDialog(null); deleteForGood(); },
        onCancel: () => a.setInputDialog(null),
    });
}

// Delete each design's file, one call at a time; `options`, when given, go with
// every call. A row is its folder and its id: two folders can show one design
// through linked files, and deleting the file of one row leaves the other row
// and the design it shows. Resolves to the ids deleted and the deletions whose
// file the Recycle Bin refused, which stay.
async function deleteFiles(a: Actions, deletions: ProjectRow[], ...options: [Options?]) {
    const removedIds = new Set<string>();
    const removedRows = new Set<string>();
    const refused: ProjectRow[] = [];
    for (const d of deletions) {
        await a.persistChange(
            (window as Host).electronAPI?.deleteItem
                ? () => (window as Host).electronAPI!.deleteItem!(d.folderId, d.name, d.id, ...options)
                : null,
            () => { removedIds.add(d.id); removedRows.add(projectRowKey(d)); },
            (error) => {
                if (error !== NO_BIN) return rowFileFailure(a.t, error, d.name);
                refused.push(d);
                return false;
            },
        );
    }
    if (removedRows.size > 0) {
        const isRemoved = (f: Folder, item: Item) => removedRows.has(projectRowKey({ ...item, folderId: f.id }));
        a.setFolders(prev => prev.map(f => ({ ...f, items: f.items.filter(item => !isRemoved(f, item)) })));
        a.evictDesigns(removedIds, isRemoved);
    }
    return { removedIds, refused };
}

// Delete each design's file, and ask in one question whether to delete for good
// those the Recycle Bin refused.
async function removeDesigns(a: Actions, deletions: ProjectRow[], ...options: [Options?]): Promise<void> {
    const { refused } = await deleteFiles(a, deletions, ...options);
    if (refused.length === 0) return;
    const { noBin, deleteDesign, deleteDesigns } = a.t.dialogs;
    const one = refused.length === 1;
    askDeleteForGood(a,
        one ? noBin.one(refused[0]!.name) : noBin.several(refused.length),
        (one ? deleteDesign : deleteDesigns).confirm,
        () => removeDesigns(a, refused, { permanent: true }));
}

// A design deleted for a program working through the live link
// (utils/live/liveAnswers.js). Its file goes to the Recycle Bin and nowhere
// else: nobody is there to be asked whether to delete it for good. Resolves to
// 'deleted', 'noBin' when the bin refused the file and it was kept, or
// 'failed' when it could not be deleted, which the user has been told.
async function removeForProgram(a: Actions, row: ProjectRow) {
    const { removedIds, refused } = await deleteFiles(a, [row]);
    if (refused.length) return 'noBin';
    return removedIds.has(row.id) ? 'deleted' : 'failed';
}

async function removeSelection(a: Actions, explicitList?: ProjectRow[]) {
    // `explicitList` lets the context menu delete a precise set without racing
    // the async selection state; falls back to the live selection.
    const toRemove = explicitList ?? (a.selectedItems.length ? a.selectedItems : (a.selectedItem ? [a.selectedItem] : []));
    if (toRemove.length === 0) return;
    return removeDesigns(a, toRemove);
}

// Deleting a folder deletes everything below it, subfolders included. Where the
// Recycle Bin refuses it, the user is asked whether to delete it for good. A
// folder deleted for good loses only its designs, and the user hears about the
// other files kept.
function removeFolderTree(a: Actions, folderId: string, ...options: [Options?]): Promise<boolean> | undefined {
    const folder = a.foldersRef.current.find(f => f.id === folderId);
    if (!folder) return;
    const subtree: Folder[] = folderSubtree(a.foldersRef.current, folderId);
    const removedIds = new Set(subtree.flatMap(f => f.items.map(item => item.id)));
    return a.persistChange(
        (window as Host).electronAPI?.deleteFolder
            ? () => (window as Host).electronAPI!.deleteFolder!(folderId, ...options)
            : null,
        (result) => {
            a.setFolders(prev => prev.filter(f => !isFolderWithin(f.id, folderId)));
            a.setSelectedFolder(prev => (prev && isFolderWithin(prev.id, folderId)
                ? a.foldersRef.current.find(f => !isFolderWithin(f.id, folderId)) || null
                : prev));
            a.evictDesigns(removedIds, f => isFolderWithin(f.id, folderId));
            // Files left behind stay on disk, the unreadable designs among them,
            // so their names stay taken; a folder gone whole takes them along.
            if (result?.filesLeft && result.filesLeft > 0) {
                a.setMessageNotification({
                    type: 'info',
                    message: a.t.explorer.folderFilesLeft(folder.name, result.filesLeft),
                });
            } else {
                a.forgetUnreadNames(folderId);
            }
        },
        (error) => {
            if (error !== NO_BIN) return null;
            askDeleteForGood(a, a.t.dialogs.noBin.one(folder.name), a.t.dialogs.deleteProject.confirm,
                () => removeFolderTree(a, folderId, { permanent: true }));
            return false;
        },
    );
}

export function useProjectRemoval({ tree, persistChange, setInputDialog, setMessageNotification, t }: Inputs) {
    const a = useRef<Actions>({} as Actions);
    a.current = { ...tree, persistChange, setInputDialog, setMessageNotification, t };

    return {
        removeItemForProgram: useCallback((row: ProjectRow) => removeForProgram(a.current, row), []),
        removeSelectedItems: useCallback((explicitList?: ProjectRow[]) => removeSelection(a.current, explicitList), []),
        removeFolder:        useCallback((folderId: string) => removeFolderTree(a.current, folderId), []),
    };
}
