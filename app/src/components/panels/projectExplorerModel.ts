import type { Folder, Item, ProjectRow } from '../../hooks/projectTreeLoad.js';

/**
 * The project tree the explorer draws.
 *
 * Project folders nest to any depth, and a folder is identified by its path
 * under the Projects root ('Archive/2026/Q3'), the same string every
 * folder-addressed IPC call takes. The tree itself is held flat, one entry per
 * folder, because that id already carries the folder's place in it: sorting,
 * moving a design and marking a save all keep working on a plain list, and only
 * the row builder below has to know about depth.
 */

const FOLDER_SEPARATOR = '/';

/** Design IDs are shared by files linked to the same design. */
export function projectRowKey({ folderId, name, id }: ProjectRow) {
  return JSON.stringify([folderId, name, id]);
}

export function sameProjectRow(left: ProjectRow | null | undefined, right: ProjectRow) {
  return left?.folderId === right.folderId && left.name === right.name && left.id === right.id;
}

/** The id of the folder holding `folderId`; null for a top-level folder. */
export function parentFolderId(folderId: string | null | undefined) {
  const cut = String(folderId ?? '').lastIndexOf(FOLDER_SEPARATOR);
  return cut < 0 ? null : String(folderId).slice(0, cut);
}

/** The folder's own name: the last segment of its id. */
export function folderLeafName(folderId: string | null | undefined) {
  const cut = String(folderId ?? '').lastIndexOf(FOLDER_SEPARATOR);
  return cut < 0 ? String(folderId ?? '') : String(folderId).slice(cut + 1);
}

/** The id a folder named `name` has under `parentId` (null for the top level). */
export function joinFolderId(parentId: string | null, name: string) {
  return parentId ? `${parentId}${FOLDER_SEPARATOR}${folderSegment(name)}` : folderSegment(name);
}

/**
 * A folder name as a single path component, spelled as the main process writes
 * it to disk: each character a filename cannot hold, separators included, is
 * replaced as safeName() in src/main/paths.js replaces it. The id then names
 * the same folder now and after a restart, when it is read back from disk.
 */
export function folderSegment(name: string) {
  return String(name ?? '').replace(/[<>:"/\\|?*]/g, '_');
}

/** Whether `folderId` is `ancestorId` itself or a folder below it. */
export function isFolderWithin(folderId: string, ancestorId: string) {
  return folderId === ancestorId
    || String(folderId).startsWith(`${ancestorId}${FOLDER_SEPARATOR}`);
}

/** A folder and every folder below it. */
export function folderSubtree(folders: Folder[], folderId: string) {
  return (folders || []).filter((folder) => isFolderWithin(folder.id, folderId));
}

/**
 * The ids in `removedIds` that no row of the tree holds once the rows for which
 * `isRemoved(folder, item)` is true are gone. A .tfs or a folder copied outside
 * the app puts one id in two folders, and deleting one row must leave the
 * design the other row shows.
 */
export function idsLeavingTree(folders: Folder[], removedIds: Set<string>, isRemoved: (folder: Folder, item: Item) => boolean) {
  const held = new Set(folders.flatMap((folder) =>
    folder.items.filter((item) => !isRemoved(folder, item)).map((item) => item.id)));
  return new Set([...removedIds].filter((id) => !held.has(id)));
}

/** Where `folderId` ends up once the folder at `fromId` has moved to `toId`. */
export function rehomedFolderId(folderId: string, fromId: string, toId: string) {
  return isFolderWithin(folderId, fromId) ? toId + String(folderId).slice(fromId.length) : folderId;
}

/**
 * Move the folder at `folderId` to `newId`, carrying everything below it: a
 * folder id is a path, so re-homing 'Archive' takes 'Archive/2026' with it.
 * A rename and a move are the same operation here, differing only in whether
 * the new id keeps the old parent or the old name.
 */
export function rehomeExplorerFolder(folders: Folder[], folderId: string, newId: string) {
  if (!folderId || !newId || folderId === newId) return folders;
  if (!(folders || []).some((folder) => folder.id === folderId)) return folders;
  // Into itself or below itself: every descendant would be rewritten onto the
  // new prefix and land a level deeper, on ids matching nothing on disk.
  if (isFolderWithin(newId, folderId)) return folders;
  return folders.map((folder) => {
    if (!isFolderWithin(folder.id, folderId)) return folder;
    const id = rehomedFolderId(folder.id, folderId, newId);
    return { ...folder, id, name: folderLeafName(id) };
  });
}

/**
 * The folders a folder could be moved into: every folder except itself, the
 * ones below it (which would take the destination away with the source), and
 * the one already holding it. Drives the drop highlight and the context menu,
 * as dropTargetFolders does for designs.
 */
export function folderDropTargets(folders: Folder[], folderId: string) {
  const parent = parentFolderId(folderId);
  return (folders || []).filter((folder) =>
    !isFolderWithin(folder.id, folderId) && folder.id !== parent);
}

// Characters a file name cannot hold; mirrors safeName() in src/main/paths.js.
const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*]/g;

/**
 * Where each design in the tree lives on disk, as the main process names it:
 * { [designId]: 'Archive/2026/AR.tfs' }. A row's file is its name with the
 * characters a file cannot hold replaced, so the map is built from the tree
 * rather than kept beside it. The main process uses it to tell a design's own
 * file from a copy that holds the same id.
 */
export function designFileLocations(folders: Folder[]) {
  return Object.fromEntries(folders.flatMap((folder) => folder.items.map((item) => [
    item.id,
    `${folder.id}${FOLDER_SEPARATOR}${String(item.name).replace(ILLEGAL_FILENAME_CHARS, '_')}.tfs`,
  ])));
}

// The main process answers with a code when the file a row names now holds
// another design, and with 'File not found' when it is gone from its folder,
// which a save writes again.
const ROW_FILE_FAILURES: Record<string, 'notThisDesign' | 'fileGone' | undefined> = { 'not-this-design': 'notThisDesign', 'File not found': 'fileGone' };

/**
 * What the user is told when the file a row names could not be changed, or
 * undefined for the general message.
 */
export function rowFileFailure(t: { explorer: { notThisDesign: (name: string) => string; fileGone: (name: string) => string } }, error: string | undefined, name: string) {
  const key = error === undefined ? undefined : ROW_FILE_FAILURES[error];
  return key ? t.explorer[key]?.(name) : undefined;
}

export function sortExplorerItems<T extends { name: string; mtime?: number }>(
  items: T[], mode?: string, date = (item: T) => item.mtime ?? 0,
) {
  const sorted = (items || []).slice();
  const byName = (a: T, b: T) => String(a.name ?? '').localeCompare(
    String(b.name ?? ''), undefined, { numeric: true, sensitivity: 'base' });
  const byDateOldest = (a: T, b: T) => (date(a) - date(b)) || byName(a, b);
  const byDateNewest = (a: T, b: T) => (date(b) - date(a)) || byName(a, b);

  switch (mode) {
    case 'name-desc': return sorted.sort((a, b) => byName(b, a));
    case 'date-new':  return sorted.sort(byDateNewest);
    case 'date-old':  return sorted.sort(byDateOldest);
    default:          return sorted.sort(byName);
  }
}

/**
 * The folders a search leaves on screen.
 *
 * A folder whose own name matches is kept whole, and so is everything filed
 * under it. Elsewhere only the designs whose names match are kept, and the
 * folders above one of those survive as the path to it. Without them the match
 * would have nowhere to sit.
 */
export function filterExplorerFolders(folders: Folder[], query: string) {
  const needle = String(query || '').trim().toLocaleLowerCase();
  if (!needle) return folders || [];
  const list = folders || [];
  const matches = (text: string) => String(text || '').toLocaleLowerCase().includes(needle);

  const byId = new Map(list.map((folder) => [folder.id, folder]));
  const wholeById = new Map<string | null, boolean>();
  const isWhole = (folderId: string | null): boolean => {
    if (!wholeById.has(folderId)) {
      // Answered before recursing, so a tree that somehow loops cannot hang
      // the search.
      wholeById.set(folderId, false);
      const folder = folderId === null ? undefined : byId.get(folderId);
      wholeById.set(folderId, !!folder && (matches(folder.name) || isWhole(parentFolderId(folderId))));
    }
    return wholeById.get(folderId) ?? false;
  };

  const kept = list.map((folder) => {
    const whole = isWhole(folder.id);
    return {
      folder,
      whole,
      items: whole ? (folder.items || []) : (folder.items || []).filter((item) => matches(item.name)),
    };
  });

  const keptIds = new Set();
  for (const entry of kept) {
    if (!entry.whole && entry.items.length === 0) continue;
    for (let id: string | null = entry.folder.id; id; id = parentFolderId(id)) keptIds.add(id);
  }
  return kept
    .filter((entry) => keptIds.has(entry.folder.id))
    .map((entry) => ({ ...entry.folder, expanded: true, items: entry.items }));
}

// Saving a design need not change its directory's timestamp. Include the
// latest save anywhere below a folder, even when search hides that design.
function folderDates(folders: Folder[], mode?: string) {
  if (mode !== 'date-new' && mode !== 'date-old') return undefined;
  const dates = new Map<string, number>();
  for (const folder of folders) {
    let latest = folder.mtime ?? 0;
    for (const item of folder.items) latest = Math.max(latest, item.mtime ?? 0);
    for (let id: string | null = folder.id; id; id = parentFolderId(id)) {
      if ((dates.get(id) ?? 0) >= latest) break;
      dates.set(id, latest);
    }
  }
  return (folder: Folder) => dates.get(folder.id) ?? 0;
}

/**
 * The rows the explorer draws, in the order they appear on screen: at each
 * level the subfolders first and then the designs, both in the active sort.
 *
 * `depth` is the folder's distance from the top level, and a design row carries
 * the depth of the folder holding it, so one indent step covers both. Rows below
 * a collapsed folder are left out unless `allExpanded` is set, which is what a
 * search does to reveal a match deep in the tree.
 */
export function explorerRows(folders: Folder[], { sortMode, allExpanded = false, fullTree = folders }:
  { sortMode?: string; allExpanded?: boolean; fullTree?: Folder[] } = {}) {
  const folderDate = folderDates(fullTree, sortMode);
  const childFolders = new Map<string, Folder[]>();
  for (const folder of folders || []) {
    const parent = parentFolderId(folder.id) ?? '';
    if (!childFolders.has(parent)) childFolders.set(parent, []);
    childFolders.get(parent)!.push(folder);
  }

  const rows: ({ key: string; type: 'folder'; depth: number; folder: Folder } | { key: string; type: 'item'; depth: number; folder: Folder; item: Item })[] = [];
  const walk = (parentId: string, depth: number) => {
    for (const folder of sortExplorerItems(childFolders.get(parentId) || [], sortMode, folderDate)) {
      rows.push({ key: `folder-${folder.id}`, type: 'folder', depth, folder });
      if (!allExpanded && !folder.expanded) continue;
      walk(folder.id, depth + 1);
      for (const item of sortExplorerItems(folder.items || [], sortMode)) {
        rows.push({ key: `item-${projectRowKey({ ...item, folderId: folder.id })}`, type: 'item', depth, folder, item });
      }
    }
  };
  walk('', 0);

  // A folder whose parent is not in the list has nothing to hang on, and
  // walking down from the top level alone would take it and everything below it
  // off screen without a word. It is drawn at the top level instead, so the
  // designs in it stay reachable.
  const present = new Set((folders || []).map((folder) => folder.id));
  for (const parentId of childFolders.keys()) {
    if (parentId !== '' && !present.has(parentId)) walk(parentId, 0);
  }
  return rows;
}

/**
 * The folders that dropping the selected rows would actually move something into: every
 * folder that is not already the source of every row. Drives both the drop highlight
 * and the list of folders the context menu offers.
 */
export function dropTargetFolders(folders: Folder[], rows: ProjectRow[]) {
  return folders.filter(folder => rows.some(row => row.folderId !== folder.id));
}

/**
 * Move one row into `targetFolderId`, after its file moved there.
 */
export function moveExplorerRow(folders: Folder[], row: ProjectRow, targetFolderId: string) {
  const { folderId, id, name } = row;
  if (folderId === targetFolderId || !folders.some(folder => folder.id === targetFolderId)) return folders;
  const matches = (item: Item) => item.id === id && item.name === name;
  const item = folders.find(folder => folder.id === folderId)?.items.find(matches);
  if (!item) return folders;
  return folders.map(folder => {
    if (folder.id === targetFolderId) return { ...folder, items: [...folder.items, item] };
    if (folder.id === folderId) return { ...folder, items: folder.items.filter(item => !matches(item)) };
    return folder;
  });
}

export function updateExplorerItemMtime(folders: Folder[], itemId: string, mtime?: number) {
  return folders.map((folder) => {
    if (!folder.items.some((item) => item.id === itemId)) return folder;
    return {
      ...folder,
      items: folder.items.map((item) => item.id === itemId ? { ...item, mtime } : item),
    };
  });
}
