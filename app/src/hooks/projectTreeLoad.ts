/**
 * Reading the Projects folder into the project tree: once at startup, where
 * the stored session's working copies meet the files, and again on Refresh
 * all, where the designs in memory meet them in the same way.
 *
 * Both take `p`, the tree's state setters and the design store they keep in
 * step (see useProjectTree.js).
 */

import { loadSession } from '../utils/io/appSession.js';
import { designsEqual, parseFoldersResult } from '../utils/io/projectPersistence.js';
import {
    mergeSessionOverDisk, sameMaterialCopies, sessionEntryFor, storeMergedSession,
} from '../utils/io/sessionMerge.js';
import { followedDesigns } from '../utils/materials/catalogStamps.js';
import { dataFolderReason } from '../utils/io/dataFolderReason.js';
import { projectRowKey } from '../components/panels/projectExplorerModel.js';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { SavedDesign } from '../utils/io/newDesign.js';
import type { useDesignStore } from './useDesignStore.js';

export type Item = { id: string; name: string; mtime?: number };
export type ProjectRow = Item & { folderId: string };
export type Folder = { id: string; name: string; mtime?: number; expanded?: boolean; items: Item[] };
type Designs = Record<string, SavedDesign>;
type History = { past: SavedDesign[]; future: SavedDesign[] };
type Entry = { design: SavedDesign; history: History; base: string | null };
type Merge = { initialDesigns: Designs; initialDirty: Record<string, boolean>; history: Record<string, History>; replaced: string[]; rewrite: string[]; dropped: string[] };
type Notice = { code: 'notFound' | 'unusable' | 'defaultUnusable' | 'createdEmpty' | 'documentsMoved'; folder: string; active: string; cause: string; reason: string; documents: string };
type Words = { dialogs: { dataFolderNotFound: (folder: string, active: string) => string;
    dataFolderUnusable: (folder: string, reason: string, active: string) => string;
    defaultFolderUnusable: (folder: string, reason: string) => string;
    dataFolderCreatedEmpty: (folder: string) => string; documentsMoved: (documents: string, folder: string) => string;
    savedElsewhere: (names: string) => string; unreadDesignFiles: (names: string) => string; sessionFull: string };
    settings: { folders: { reasons: Record<string, string> } } };
type Project = Pick<ReturnType<typeof useDesignStore>, 'designsRef' | 'historyRef' | 'diskDesignsRef' | 'setDesigns' | 'setDirtyDesigns' | 'flushSession'> & {
    fallbackRef: MutableRefObject<boolean>; unreadNamesRef: MutableRefObject<Record<string, string[]>>;
    loadRef: MutableRefObject<{ busy: boolean; count: number }>; foldersLoaded: boolean;
    foldersRef: MutableRefObject<Folder[]>; setFolders: Dispatch<SetStateAction<Folder[]>>;
    setSelectedFolder: Dispatch<SetStateAction<Folder | null>>; setSelectedItem: Dispatch<SetStateAction<ProjectRow | null>>;
    setSelectedItems: Dispatch<SetStateAction<ProjectRow[]>>; setFoldersLoaded: (loaded: boolean) => void;
    onRestoreLayout: () => void; t: Words;
    setMessageNotification: (notice: { type: string; message: string; duration?: number }) => void;
};
type Read = { ok: boolean; diskDesigns: Designs; loadedFolders: Folder[]; readWhole: boolean; fallback: boolean; unreadFiles: string[] };
type Host = Window & { electronAPI?: { loadFolders?: (lastSeen: object | undefined) => Promise<{ success: boolean; folders: (Folder & { items: (Item & { design?: SavedDesign | null })[] })[]; unreadable?: number; fallback?: boolean; unreadFiles?: string[] }>;
    createFolder?: (name: string) => Promise<object>; takeDataFolderNotices?: () => Promise<Notice[]> } };
type Forget = (ids: Set<string>, predicate: (folder: Folder, item: Item) => boolean) => void;

// Where each design's file was when the tree was last seen. When two files
// hold one id (a design copied outside the app), the loader gives the id to
// the file at its recorded place, so the original keeps its unsaved work and
// history and the copy is the one renumbered.
export const LAST_SEEN_KEY = 'tfstudio:design-locations';

function lastSeenLocations() {
    try { return JSON.parse(localStorage.getItem(LAST_SEEN_KEY)!) || undefined; } catch (_) { return undefined; }
}

// The design names of the files the loader could not read, by folder. They are
// taken: a new design under one of them would be refused, the file being
// another's.
function unreadNamesByFolder(files: string[]) {
    const byFolder: Record<string, string[]> = {};
    for (const file of files) {
        if (!file.endsWith('.tfs')) continue;
        const cut = file.lastIndexOf('/');
        (byFolder[file.slice(0, cut)] ||= []).push(file.slice(cut + 1, -4));
    }
    return byFolder;
}

// Read the Projects folder. `ok` is false when it could not be listed at all,
// and the rest is then empty.
async function readProjectsFolder(): Promise<Read> {
    const read: Read = {
        ok: false, diskDesigns: {}, loadedFolders: [],
        // Every file in the Projects folder was read, so a design missing from
        // it is gone rather than unread.
        readWhole: false,
        // The chosen data folder was unusable at startup (a drive not plugged
        // in) and the app runs from the default one: the session's designs are
        // on that drive, not gone.
        fallback: false,
        unreadFiles: [],
    };
    if (!(window as Host).electronAPI?.loadFolders) return read;
    const result = await (window as Host).electronAPI!.loadFolders!(lastSeenLocations());
    if (!result.success) return read;
    return {
        ...read, ok: true, ...parseFoldersResult(result),
        readWhole: result.unreadable === 0,
        fallback: result.fallback === true,
        unreadFiles: result.unreadFiles || [],
    };
}

// An empty Projects folder gets the one folder a new design can go into.
async function withDefaultFolder(folders: Folder[]) {
    if (folders.length) return folders;
    if ((window as Host).electronAPI?.createFolder) await (window as Host).electronAPI!.createFolder!('My Designs');
    return [{ id: 'My Designs', name: 'My Designs', expanded: true, items: [] }];
}

// Entries for designs with no file are removed only after a complete read that
// found designs: an empty result is more likely a Projects folder that is not
// there than one whose every design was deleted.
function dropsMissing(read: Read) {
    return read.readWhole && !read.fallback && Object.keys(read.diskDesigns).length > 0;
}

// What the main process found about the data folder at startup (see
// src/main/dataFolderCheck.js), worded.
const DATA_FOLDER_MESSAGES = {
    notFound: (t: Words, n: Notice) => t.dialogs.dataFolderNotFound(n.folder, n.active),
    unusable: (t: Words, n: Notice) => t.dialogs.dataFolderUnusable(n.folder, dataFolderReason(t, n.cause, n.reason), n.active),
    defaultUnusable: (t: Words, n: Notice) => t.dialogs.defaultFolderUnusable(n.folder, dataFolderReason(t, n.cause, n.reason)),
    createdEmpty: (t: Words, n: Notice) => t.dialogs.dataFolderCreatedEmpty(n.folder),
    documentsMoved: (t: Words, n: Notice) => t.dialogs.documentsMoved(n.documents, n.folder),
};

// What a merge of working copies over the files has to tell the user.
function reportMerge(p: Project, merged: Merge, unreadFiles: string[], refused: string[]) {
    if (merged.replaced.length) {
        const names = merged.replaced.map(id => merged.initialDesigns[id]!.name).join(', ');
        p.setMessageNotification({ type: 'info', message: p.t.dialogs.savedElsewhere(names) });
    }
    if (unreadFiles.length) {
        p.setMessageNotification({ type: 'error', message: p.t.dialogs.unreadDesignFiles(unreadFiles.join(', ')) });
    }
    if (refused.length) p.setMessageNotification({ type: 'error', message: p.t.dialogs.sessionFull });
}

export async function loadFolders(p: Project, { restoreLayout = true } = {}) {
    const read = await readProjectsFolder();
    // Handed over once by the main process, so the load after a data folder
    // move gets none.
    const folderNotices = await (window as Host).electronAPI?.takeDataFolderNotices?.().catch(() => null);
    const { diskDesigns } = read;
    p.fallbackRef.current = read.fallback;
    p.unreadNamesRef.current = unreadNamesByFolder(read.unreadFiles);
    const loadedFolders = await withDefaultFolder(read.loadedFolders);

    // Disk is the dirty baseline. The .tfs on disk is the last explicit save;
    // an item is dirty iff the working copy differs from it canonically. Key
    // order and the tfs_version wrapper are ignored, or every file would show
    // ● on startup.
    p.diskDesignsRef.current = { ...diskDesigns };

    // Merge session (unsaved working copies) over disk snapshots. A working copy
    // wins while its file is the one it was edited from, since it has the latest
    // edits even if the app was closed without saving; the undo/redo history
    // comes with it so it survives a restart. A file saved since wins over it.
    const session = loadSession();
    const merged: Merge = mergeSessionOverDisk(diskDesigns, session?.entries || null, { dropMissing: dropsMissing(read) });
    p.historyRef.current = merged.history;

    // Copies that match a catalog loaded already take its stamp (followedDesigns);
    // catalogs that load later do the same through the store. Each load does it
    // again from the files, so nothing goes into the session for it.
    p.setDesigns(followedDesigns(merged.initialDesigns).designs);
    p.setDirtyDesigns(merged.initialDirty);
    p.setFolders(loadedFolders);
    const refused = session ? storeMergedSession(session, merged, diskDesigns) : [];
    // Each kept until the user closes it: the designs the tree shows depend on
    // which folder it was read from. The merge's notices show above them.
    for (const notice of folderNotices || []) {
        p.setMessageNotification({ type: 'warning', message: DATA_FOLDER_MESSAGES[notice.code](p.t, notice), duration: 0 });
    }
    reportMerge(p, merged, read.unreadFiles, refused);

    // Startup: select a project FOLDER as the default target for new designs,
    // but do NOT auto-open any design. The workspace shows the empty-state
    // ("Create a project…") until the user creates or picks a design.
    p.setSelectedFolder(loadedFolders[0] || null);

    // Restore a previously saved docking layout if there is one; otherwise the
    // workspace stays empty (no preset) so the empty-state is shown.
    if (restoreLayout) p.onRestoreLayout();

    p.setFoldersLoaded(true);
}

// A design in memory that matches the one just read keeps its object, so the
// windows showing it have nothing to recompute.
function sameOrFresh(live: SavedDesign | undefined, fresh: SavedDesign) {
    return live && designsEqual(live, fresh) && sameMaterialCopies(live, fresh) ? live : fresh;
}

// The session entries the designs in memory would have, from memory rather
// than storage, so an edit storage refused still counts. `ids` are the tree's
// designs and any other design in memory whose file was just read: one an
// earlier, incomplete read left out of the tree keeps its edits when its file
// can be read again.
function liveEntries(p: Project, ids: Set<string>) {
    const entries: Record<string, Entry> = {};
    for (const id of ids) {
        const entry = sessionEntryFor(p.designsRef.current[id], p.historyRef.current[id], p.diskDesignsRef.current[id]);
        if (entry) entries[id] = entry;
    }
    return entries;
}

// The design store after a refresh. A working copy whose file is unchanged is
// left as it is in memory, history and all, except that it takes the file's
// name: a file renamed outside the app would otherwise be saved again under
// its old name, a second file holding the same design. The rest take what was
// read. A design the tree no longer shows is not touched here.
//
// Returns the ids of the designs in memory this changed, which count as edited
// (see announceRefreshAll): a synthesis window that cached one of them from
// before must not carry on from that.
function applyMergedDesigns(p: Project, { fresh, entries, merged, diskDesigns }: { fresh: Designs; entries: Record<string, Entry>; merged: Merge; diskDesigns: Designs }) {
    const replaced = (id: string) => !entries[id] || merged.rewrite.includes(id);
    const replacedIds = Object.keys(fresh).filter(replaced);
    const keptIds = Object.keys(fresh).filter(id => !replaced(id));
    const live = p.designsRef.current;
    const changedIds = [
        ...replacedIds.filter(id => live[id] && sameOrFresh(live[id], fresh[id]!) !== live[id]),
        ...keptIds.filter(id => live[id] && live[id]!.name !== diskDesigns[id]!.name),
    ];
    for (const id of replacedIds) {
        if (merged.history[id]) p.historyRef.current[id] = merged.history[id]!;
        else delete p.historyRef.current[id];
    }
    p.diskDesignsRef.current = { ...p.diskDesignsRef.current, ...diskDesigns };
    p.setDesigns(prev => {
        const next = { ...prev };
        for (const id of replacedIds) next[id] = sameOrFresh(prev[id], fresh[id]!);
        for (const id of keptIds) {
            const { name } = diskDesigns[id]!;
            if (prev[id] && prev[id]!.name !== name) next[id] = { ...prev[id]!, name };
        }
        return next;
    });
    p.setDirtyDesigns(prev => {
        const next = { ...prev };
        for (const id of Object.keys(fresh)) delete next[id];
        return { ...next, ...merged.initialDirty };
    });
    return changedIds;
}

// The new folder list in place of `before`, with the folders the user left
// open or closed as they were, and the selection moved onto its new rows.
function applyFolders(p: Project, before: Folder[], folders: Folder[]) {
    const wasExpanded = new Map(before.map(folder => [folder.id, folder.expanded]));
    const shown = folders.map(folder => (wasExpanded.has(folder.id)
        ? { ...folder, expanded: wasExpanded.get(folder.id) } : folder));
    const rows = shown.flatMap(folder => folder.items.map(item => ({ ...item, folderId: folder.id })));
    const byKey = new Map(rows.map(row => [projectRowKey(row), row]));
    const byId = new Map<string, ProjectRow | null>();
    for (const row of rows) byId.set(row.id, byId.has(row.id) ? null : row);
    // An externally moved design can follow its ID when it has just one row.
    const refreshedRow = (row: ProjectRow) => byKey.get(projectRowKey(row)) ?? byId.get(row.id);
    p.foldersRef.current = shown;
    p.setFolders(shown);
    p.setSelectedFolder(prev => shown.find(folder => folder.id === prev?.id) || shown[0] || null);
    p.setSelectedItem(prev => (prev && refreshedRow(prev)) || null);
    p.setSelectedItems(prev => prev.map(refreshedRow).filter((item): item is ProjectRow => !!item));
}

/**
 * Read the Projects folder again with the app running, for a file added,
 * changed or deleted outside it. The designs in memory meet the files the way
 * the stored session does at startup (mergeSessionOverDisk): one whose file is
 * unchanged keeps its unsaved edits and undo history, and a file changed since
 * wins with the working copy one Ctrl+Z back. A new file joins the tree. A
 * deleted one leaves it, and the windows showing it, after a complete read; a
 * read that missed files keeps every design it did not find in memory. The
 * layout, the folders left open, the selection and the active design stay
 * while their design is there, and a read that fails changes nothing.
 *
 * `forget(ids, isRemoved)` takes designs whose file is gone out of the tree,
 * the store and the windows showing them.
 *
 * The catalogs are reloaded (`reloadCatalogs`) after the folder is read and
 * before anything read is applied. Everything is then applied in the same task
 * as the catalogs' own event, so the windows render once, with the new designs
 * and the new catalogs together, rather than first against the old catalogs.
 *
 * Before the tree is first read, or while a whole load runs (startup, a data
 * folder move), a refresh does nothing and returns null: the designs in memory
 * are not yet the ones that load will show, and the load reads the catalogs
 * too. A load that starts while a refresh reads has the last word: the refresh
 * drops what it read and returns null as well. Otherwise it returns the ids of
 * the designs in memory it changed.
 */
export async function refreshFolders(p: Project, forget: Forget, reloadCatalogs: () => Promise<void>) {
    if (!p.foldersLoaded || p.loadRef.current.busy) return null;
    const loads = p.loadRef.current.count;
    p.flushSession();
    const read = await readProjectsFolder();
    const folders = read.ok ? await withDefaultFolder(read.loadedFolders) : null;
    await reloadCatalogs();
    if (p.loadRef.current.count !== loads) return null;
    return read.ok ? applyRead(p, forget, read, folders!) : [];
}

// Everything a refresh read, applied at once (see refreshFolders).
function applyRead(p: Project, forget: Forget, read: Read, folders: Folder[]) {
    const before = p.foldersRef.current;
    const treeIds = new Set(before.flatMap(folder => folder.items.map(item => item.id)));
    const inMemory = Object.keys(read.diskDesigns).filter(id => p.designsRef.current[id]);
    const entries = liveEntries(p, new Set([...treeIds, ...inMemory]));
    const dropMissing = dropsMissing(read);
    const merged: Merge = mergeSessionOverDisk(read.diskDesigns, entries, { dropMissing });
    const fresh: Designs = followedDesigns(merged.initialDesigns).designs;
    const gone = new Set([...treeIds].filter(id => !fresh[id]));
    if (dropMissing && gone.size) forget(gone, (_folder, item) => gone.has(item.id));

    const changedIds = applyMergedDesigns(p, { fresh, entries, merged, diskDesigns: read.diskDesigns });
    p.fallbackRef.current = read.fallback;
    p.unreadNamesRef.current = unreadNamesByFolder(read.unreadFiles);
    applyFolders(p, before, folders);

    const refused = storeMergedSession({ entries, legacy: false }, merged, read.diskDesigns);
    reportMerge(p, merged, read.unreadFiles, refused);
    return changedIds;
}
