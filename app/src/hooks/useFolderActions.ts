/**
 * Project folders: creating one, renaming it, moving it, moving designs
 * between them, and showing a design or a folder in the system file manager.
 * Deleting one is in the removal hook, with the other deletes.
 *
 * A folder id is its path under Projects, so renaming or moving a folder is one
 * directory rename on disk and rewrites the ids of every folder below it.
 */

import { designFileKey, isUnusableFileName } from '../utils/io/designNaming.js';
import { persistThenCommit } from '../utils/io/projectPersistence.js';
import {
    folderLeafName, folderSegment, isFolderWithin, joinFolderId,
    moveExplorerRow, parentFolderId, rehomeExplorerFolder, rehomedFolderId, rowFileFailure, sameProjectRow,
} from '../components/panels/projectExplorerModel.js';

import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { useProjectPersistence } from './useProjectPersistence.js';
import type { Folder, Item, ProjectRow } from './projectTreeLoad.js';
declare const React: typeof import('react');
type Words = { dialogs: { folder: { pathTooLong: string; nameNotAllowed: string; newSubfolderTitle: (name: string) => string;
    newFolderTitle: string; newFolderName: string; folderNameEmpty: string; folderExists: string } };
    explorer: { notThisDesign: (name: string) => string; fileGone: (name: string) => string; moveNameTaken: (name: string, folder: string) => string; moveFailed: (name: string) => string;
    movedPartly: (moved: number, failed: number) => string; openInFileManagerFailed: (name: string) => string } };
type Dialog = { title: string; defaultValue: string; validate: (name: string) => string;
    onConfirm: (name: string) => void; onCancel: () => void };
type Tree = { foldersRef: MutableRefObject<Folder[]>; setFolders: Dispatch<SetStateAction<Folder[]>>;
    selectedItem: ProjectRow | null; setSelectedFolder: Dispatch<SetStateAction<Folder | null>>;
    setSelectedItem: Dispatch<SetStateAction<ProjectRow | null>>; setSelectedItems: Dispatch<SetStateAction<ProjectRow[]>>;
    setLastClickedItem: Dispatch<SetStateAction<ProjectRow | null>>;
    rehomeUnreadNames: (folderId: string, newId: string) => void };
type Inputs = { tree: Tree; persistChange: ReturnType<typeof useProjectPersistence>;
    setInputDialog: (dialog: Dialog | null) => void; setMessageNotification: (notice: { type: string; message: string }) => void; t: Words };
type Actions = Tree & Omit<Inputs, 'tree'>;
type Answer = { success: boolean; error?: string };
type Host = Window & { electronAPI?: { createFolder?: (id: string) => Promise<Answer>;
    renameFolder?: (id: string, next: string) => Promise<Answer>;
    moveItem?: (source: string, target: string, name: string, id: string) => Promise<Answer>;
    showInFolder?: (folder: string, name: string | null) => Promise<Answer> } };
const { useRef, useCallback } = React;

// The main process answers with a code rather than a sentence, so the message
// is worded here. Windows caps the length of a directory path unless long
// paths are turned on, and nesting is what gets a project tree there. A folder
// name Windows cannot open is refused by the main process as well as by the
// dialogs here.
function folderWriteFailure(t: Words, error: string) {
    if (error === 'path-too-long') return t.dialogs.folder.pathTooLong;
    if (error === 'name-not-allowed') return t.dialogs.folder.nameNotAllowed;
    return null;
}

// A design is addressed on disk by its filename, so a name already taken in the
// target would put one design on top of another. Two designs in the batch can
// carry the same name as well, having come from different folders, so each name
// joins the taken set as it is checked. The first clash refuses the whole move
// rather than half of it (see designNaming.js).
function firstNameClash(moves: ProjectRow[], target: Folder) {
    const taken = new Set(target.items.map(i => designFileKey(i.name)));
    for (const move of moves) {
        const key = designFileKey(move.name);
        if (taken.has(key)) return move;
        taken.add(key);
    }
    return null;
}

// A new project folder, at the top level or inside `parentFolder`. The name has
// to be free among that folder's siblings only: two folders under different
// parents are two directories and may share a name.
function askNewFolder(a: Actions, parentFolder?: Folder | null) {
    const parentId = parentFolder?.id || null;
    const fd = a.t.dialogs.folder;
    a.setInputDialog({
        title: parentId ? fd.newSubfolderTitle(parentFolder!.name) : fd.newFolderTitle,
        defaultValue: fd.newFolderName,
        validate: (name) => {
            if (!name?.trim()) return fd.folderNameEmpty;
            if (isUnusableFileName(folderSegment(name.trim()))) return fd.nameNotAllowed;
            const id = joinFolderId(parentId, name.trim());
            if (a.foldersRef.current.some(f => f.id.toLowerCase() === id.toLowerCase()))
                return fd.folderExists;
            return '';
        },
        onConfirm: async (name) => {
            const created = name?.trim() ? await createFolder(a, parentId, name.trim()) : true;
            if (created) a.setInputDialog(null);
        },
        onCancel: () => a.setInputDialog(null)
    });
}

// Resolves to the new folder, or to null when it could not be made.
async function createFolder(a: Actions, parentId: string | null, name: string): Promise<Folder | null> {
    const id = joinFolderId(parentId, name);
    // The parent is opened with it, or the new folder is created out of sight.
    // The ref moves with the list, so a design added to the folder straight
    // away finds it before the next render.
    let created: Folder | null = null;
    await a.persistChange(
        (window as Host).electronAPI?.createFolder
            ? () => (window as Host).electronAPI!.createFolder!(id)
            : null,
        (result) => {
            const newFolder = { id, name: folderLeafName(id), expanded: true, items: [], mtime: result?.mtime ?? Date.now() };
            const withFolder = (folders: Folder[]) => [
                ...folders.map(f => (f.id === parentId ? { ...f, expanded: true } : f)),
                newFolder,
            ];
            a.foldersRef.current = withFolder(a.foldersRef.current);
            a.setFolders(withFolder);
            a.setSelectedFolder(newFolder);
            created = newFolder;
        },
        (error) => folderWriteFailure(a.t, error),
    );
    return created;
}

/**
 * Move designs into another project folder, from a drag or the explorer's
 * context menu. The design id and name do not change, so an open design keeps
 * its unsaved edits and its undo history; the next save follows it, because
 * saveDesignToDisk looks its folder up by item id each time.
 */
async function moveDesignsTo(a: Actions, rows: ProjectRow[], targetFolderId: string) {
    const target = a.foldersRef.current.find(f => f.id === targetFolderId);
    if (!target) return false;
    const moves = rows.filter(row => row.folderId !== targetFolderId);
    if (moves.length === 0) return false;

    const clash = firstNameClash(moves, target);
    if (clash) {
        a.setMessageNotification({
            type: 'error',
            message: a.t.explorer.moveNameTaken(clash.name, target.id),
        });
        return false;
    }

    // Each design is committed to the tree as its own file lands, and the ref is
    // moved with it rather than waiting for the render: a save fired while the
    // batch is still running resolves the design's folder from this ref, and
    // would otherwise write it back into the folder it left. The batch reports
    // its own failures, so persistThenCommit is used directly and every design
    // that did not move is named. The design id goes with the name, so the main
    // process leaves alone a file that holds another design by now.
    let moved = 0;
    const failed: { name: string; error: string }[] = [];
    for (const move of moves) {
        const result = await persistThenCommit(
            (window as Host).electronAPI?.moveItem
                ? () => (window as Host).electronAPI!.moveItem!(move.folderId, target.id, move.name, move.id)
                : null,
            () => {
                moved++;
                a.foldersRef.current = moveExplorerRow(a.foldersRef.current, move, targetFolderId);
                a.setFolders(prev => moveExplorerRow(prev, move, targetFolderId));
                moveRowSelection(a, move, target);
            },
        );
        if (!result.success) failed.push({ name: move.name, error: result.error as string });
    }
    reportMoveFailures(a, moved, failed);
    return moved > 0;
}

function moveRowSelection(a: Actions, source: ProjectRow, target: Folder) {
    const moved = { ...source, folderId: target.id };
    const rehome = (row: ProjectRow) => sameProjectRow(row, source) ? moved : row;
    a.setSelectedItem(prev => prev && rehome(prev));
    a.setSelectedItems(prev => prev.map(rehome));
    a.setLastClickedItem(prev => prev && rehome(prev));
    if (sameProjectRow(a.selectedItem, source)) a.setSelectedFolder(target);
}

function reportMoveFailures(a: Actions, moved: number, failed: { name: string; error: string }[]) {
    if (failed.length === 1 && moved === 0) {
        const { name, error } = failed[0]!;
        a.setMessageNotification({
            type: 'error',
            message: rowFileFailure(a.t, error, name) || a.t.explorer.moveFailed(name),
        });
    } else if (failed.length > 0) {
        a.setMessageNotification({
            type: 'error',
            message: a.t.explorer.movedPartly(moved, failed.length),
        });
    }
}

// The tree is put in the ref as well as in state, for the same reason a design
// move is: a save fired before the render resolves its folder from the ref, and
// would otherwise write to the path the folder no longer has.
function applyRehome(a: Actions, folderId: string, newId: string) {
    const rehomed: Folder[] = rehomeExplorerFolder(a.foldersRef.current, folderId, newId);
    a.foldersRef.current = rehomed;
    a.rehomeUnreadNames(folderId, newId);
    // Applied to whatever the tree is when React commits, not to the copy taken
    // above: a save committing in the same batch has its own update queued, and
    // replacing the list outright would drop it.
    a.setFolders(prev => rehomeExplorerFolder(prev, folderId, newId));
    const rehome = (row: ProjectRow) => ({ ...row, folderId: rehomedFolderId(row.folderId, folderId, newId) });
    a.setSelectedItem(prev => prev && rehome(prev));
    a.setSelectedItems(prev => prev.map(rehome));
    a.setLastClickedItem(prev => prev && rehome(prev));
    a.setSelectedFolder(prev => {
        if (!prev) return prev;
        const id = rehomedFolderId(prev.id, folderId, newId);
        return id === prev.id ? prev : (rehomed.find(f => f.id === id) || prev);
    });
}

function renameFolderTo(a: Actions, folderId: string, newName: string) {
    const folder = a.foldersRef.current.find(f => f.id === folderId);
    if (!folder) return;
    const newLeaf = folderSegment(newName);
    // A folder an older build made under such a name keeps working; only a new
    // name is checked.
    if (newLeaf !== folder.name && isUnusableFileName(newLeaf)) {
        a.setMessageNotification({ type: 'error', message: a.t.dialogs.folder.nameNotAllowed });
        return false;
    }
    const newId = joinFolderId(parentFolderId(folderId), newName);
    // Compared without case on every platform, for the reason design names are
    // (see designNaming.js): Windows reaches one directory from either spelling,
    // and a data folder that relies on the difference stops making sense the
    // moment it is opened there.
    const collides = a.foldersRef.current.some(candidate =>
        candidate.id !== folderId && candidate.id.toLowerCase() === newId.toLowerCase());
    if (collides) {
        a.setMessageNotification({ type: 'error', message: a.t.dialogs.folder.folderExists });
        return false;
    }
    return a.persistChange(
        (window as Host).electronAPI?.renameFolder
            ? () => (window as Host).electronAPI!.renameFolder!(folderId, newId)
            : null,
        () => applyRehome(a, folderId, newId),
        (error) => folderWriteFailure(a.t, error),
    );
}

// The top level always takes a folder. Anywhere else has to be a folder that is
// in the tree and is not the folder itself or one below it, since that move
// would take its own destination with it.
function canMoveInto(folders: Folder[], folderId: string, targetParentId: string | null) {
    if (targetParentId === null) return true;
    return folders.some(f => f.id === targetParentId) && !isFolderWithin(targetParentId, folderId);
}

// Move a project folder into another one, or back to the top level with a null
// parent. The folder keeps its name and everything below it; only where it sits
// changes, which on disk is one directory rename.
function moveFolderTo(a: Actions, folderId: string, targetParentId: string | null) {
    const folder = a.foldersRef.current.find(f => f.id === folderId);
    if (!folder || !canMoveInto(a.foldersRef.current, folderId, targetParentId)) return false;
    const newId = joinFolderId(targetParentId, folder.name);
    if (newId === folderId) return false;
    if (a.foldersRef.current.some(f => f.id.toLowerCase() === newId.toLowerCase())) {
        a.setMessageNotification({ type: 'error', message: a.t.dialogs.folder.folderExists });
        return false;
    }
    return a.persistChange(
        (window as Host).electronAPI?.renameFolder
            ? () => (window as Host).electronAPI!.renameFolder!(folderId, newId)
            : null,
        () => {
            applyRehome(a, folderId, newId);
            // Opened, or the folder lands somewhere the user cannot see.
            if (targetParentId !== null) {
                a.setFolders(prev => prev.map(f =>
                    f.id === targetParentId ? { ...f, expanded: true } : f));
            }
        },
        (error) => folderWriteFailure(a.t, error) || a.t.explorer.moveFailed(folder.name),
    );
}

// Show the file of `item`, selected in its folder, or with no item the project
// folder itself, in the system file manager. A design whose file is gone from
// disk is told how to write it again, as a move of it is.
async function showInFileManager(a: Actions, folderId: string, item?: Item | null) {
    const name = item ? item.name : null;
    const result = await (window as Host).electronAPI!.showInFolder!(folderId, name);
    if (!result.success) {
        const shown = name ?? folderId;
        a.setMessageNotification({
            type: 'error',
            message: rowFileFailure(a.t, result.error, shown) || a.t.explorer.openInFileManagerFailed(shown),
        });
    }
    return result.success;
}

export function useFolderActions({ tree, persistChange, setInputDialog, setMessageNotification, t }: Inputs) {
    const a = useRef<Actions>({} as Actions);
    a.current = { ...tree, persistChange, setInputDialog, setMessageNotification, t };
    const show = useCallback((folderId: string, item?: Item | null) => showInFileManager(a.current, folderId, item), []);

    return {
        addFolder:         useCallback((parentFolder?: Folder | null) => askNewFolder(a.current, parentFolder), []),
        // A top-level folder made without asking for its name; resolves to the
        // folder, or to null when it could not be made.
        createTopFolder:   useCallback((name: string) => createFolder(a.current, null, name), []),
        renameFolder:      useCallback((folderId: string, newName: string) => renameFolderTo(a.current, folderId, newName), []),
        moveFolder:        useCallback((folderId: string, parentId: string | null) => moveFolderTo(a.current, folderId, parentId), []),
        moveItemsToFolder: useCallback((rows: ProjectRow[], targetId: string) => moveDesignsTo(a.current, rows, targetId), []),
        // Null where the app has no files of its own to show, as in the web demo.
        showInFileManager: (window as Host).electronAPI?.showInFolder ? show : null,
    };
}
