import type { Folder, Item, ProjectRow } from '../../hooks/projectTreeLoad.js';
import type { MouseEvent, DragEvent } from 'react';
import type en from '../../constants/locales/en.js';
declare const React: typeof import('react');
type Words = typeof en;
type Colors = { panel: string; border: string; text: string; textDim: string; error: string; accent: string; hover: string; field: string; bg: string; iconFolder: string; iconFile: string };
type MenuItem = { id?: string; label?: string; icon?: string; separator?: boolean; danger?: boolean; disabled?: boolean; children?: MenuItem[]; onClick?: () => void };
type Click = MouseEvent<HTMLElement>;
type Drag = DragEvent<HTMLElement>;
type Dialog = { confirm: boolean; danger: boolean; title: string; message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void };
type Props = { folders: Folder[]; selectedFolder: Folder | null; selectedItem: ProjectRow | null; selectedItems: ProjectRow[];
  handleItemClick: (item: Item, folder: Folder, event: Pick<Click, 'ctrlKey' | 'metaKey' | 'shiftKey'> | Record<string, never>, visibleItems?: ProjectRow[]) => void;
  setSelectedFolder: (folder: Folder) => void; toggleFolderExpanded: (id: string) => void;
  setAllFoldersExpanded: (expanded: boolean) => void;
  addItem: (folder?: Folder) => void; duplicateItem?: (item: Item, folder: Folder) => void;
  removeSelectedItems: (items?: ProjectRow[]) => void;
  setInputDialog: (dialog: Dialog | null) => void; addFolder: (folder?: Folder) => void;
  renameFolder: (id: string, name: string) => void; renameItem?: (row: ProjectRow, name: string) => void;
  removeFolder?: (id: string) => void; moveItemsToFolder?: (rows: ProjectRow[], folder: string) => void;
  moveFolder?: (id: string, parent: string | null) => void;
  showInFileManager?: (folder: string, item: Item | null) => void; dirtyDesigns?: Record<string, boolean>;
  c: Colors; t: Words; onOpenDesign?: (item: ProjectRow) => void };
type FolderRowProps = { depth: number; isSelected: boolean; isContextTarget: boolean; c: Colors; onContextMenu: (event: Click) => void;
  onStartRename: () => void; onCommitRename: (name: string) => void; onCancelRename: () => void; onDelete: () => void;
  onDragStart: (event: Drag) => void; onDragEnd: () => void; isRenaming: boolean; tipRename: string; tipDelete: string;
  folder: Folder; isDropTarget: boolean; onToggle?: () => void; onSelect: () => void; onAddItem: () => void; tipNewFile: string };
type DragState = { kind: 'items'; rows: ProjectRow[]; targets: Set<string> } | { kind: 'folder'; id: string; targets: Set<string> };

import {
  dropTargetFolders, explorerRows, filterExplorerFolders, folderDropTargets,
  folderSubtree, parentFolderId, projectRowKey, sameProjectRow,
} from './projectExplorerModel.js';
import { ContextMenu } from '../ui/ContextMenu.js';
import { FileIcon, FileRow, IconBtn, INDENT_STEP, RenameInput, revealMenuItem, RowActions } from '../ui/ExplorerRow.js';
import { startDividerDrag } from '../ui/dividerDrag.js';

const { createElement: h, useState, useRef, useCallback, useMemo } = React;

// The drop target standing for the Projects root, so a folder dropped below the
// tree comes back up to the top level. Folder ids are paths and are never empty,
// so the empty string cannot collide with one.
const ROOT_TARGET = '';

// The "Move to" entry, its submenu listing where the row can go, or null when
// there is nowhere.
function moveEntry(label: string, children: MenuItem[]): MenuItem | null {
  return children.length > 0 ? { id: 'move', label, icon: 'folder-symlink', children } : null;
}

// The entry that shows a design's file, selected in its folder, or with no
// design the folder itself, in the system file manager; null where the app has
// no files of its own to show, as in the web demo. Windows calls the program
// File Explorer; a Linux desktop ships one of several.
function fileManagerEntry(t: Words, showInFileManager: Props['showInFileManager'], folder: Folder, item: Item | null): MenuItem | null {
  if (!showInFileManager) return null;
  return revealMenuItem(t, () => showInFileManager(folder.id, item));
}

// Move the panel directly so dragging never renders the whole file tree.
function startSidebarResize(e: Click, initialWidth: number, commit: (width: number) => void) {
  const panel = e.currentTarget.parentElement!;
  const startX = e.clientX;
  startDividerDrag(e, {
    axis: 'h', commitOnRelease: true, commit,
    track: move => {
      const width = Math.max(160, Math.min(500, initialWidth + move.clientX - startX));
      panel.style.width = `${width}px`;
      return width;
    },
  });
}

// ── Icons ─────────────────────────────────────────────────────────────────────

function ChevronRight({ size = 16 }: { size?: number }) {
  return h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', style: { flexShrink: 0 } },
    h('path', { d: 'M6 4l4 4-4 4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }));
}

function ChevronDown({ size = 16 }: { size?: number }) {
  return h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', style: { flexShrink: 0 } },
    h('path', { d: 'M4 6l4 4 4-4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }));
}

function FolderIcon({ open, color }: { open?: boolean; color?: string }) {
  return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', style: { flexShrink: 0 } },
    open
      ? h('path', { d: 'M2 5a1 1 0 011-1h3.586a1 1 0 01.707.293L8 5H13a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1V5z', fill: color || '#dcb67a', opacity: 0.9 })
      : h('path', { d: 'M2 5a1 1 0 011-1h3.414a1 1 0 01.707.293L8 5H13a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1V5z', fill: color || '#dcb67a', opacity: 0.7 }));
}

function FolderExpansionButton({ rows, isSearching, setAllFoldersExpanded, c, t }:
  Pick<Props, 'setAllFoldersExpanded' | 'c' | 't'> & { rows: ReturnType<typeof explorerRows>; isSearching: boolean }) {
  const expand = !rows.some(row => row.folder.expanded);
  return h(IconBtn, {
    title: expand ? t.explorer.expandAll : t.explorer.collapseAll, c,
    disabled: isSearching || rows.length === 0, onClick: () => setAllFoldersExpanded(expand),
  }, h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
    h('path', { d: 'M2 4h6M2 8h6M2 12h4' }),
    h('path', { d: expand ? 'M10 5l3 3-3 3' : 'M13 5l-3 3 3 3' })));
}

function ExplorerSearch({ value, onChange, c, t }: { value: string; onChange: (value: string) => void; c: Colors; t: Words }) {
  return h('div', {
    style: {
      display: 'flex', alignItems: 'center', gap: 5,
      margin: '6px 8px', padding: '0 6px', height: 26, flexShrink: 0,
      backgroundColor: c.field, border: `1px solid ${c.border}`,
      borderRadius: 4, color: c.textDim
    }
  },
    h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', style: { flexShrink: 0 } },
      h('circle', { cx: 7, cy: 7, r: 4, stroke: 'currentColor', strokeWidth: 1.3 }),
      h('path', { d: 'M10 10l3 3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' })),
    h('input', {
      value,
      type: 'search',
      className: 'tfs-search',
      'aria-label': t.explorer.search,
      placeholder: t.explorer.searchPlaceholder,
      onChange: (event) => onChange(event.target.value),
      onKeyDown: (event) => { if (event.key === 'Escape') onChange(''); },
      style: {
        flex: 1, minWidth: 0, border: 'none', outline: 'none', padding: 0,
        backgroundColor: 'transparent', color: c.text, fontSize: 12,
        fontFamily: 'system-ui, -apple-system, sans-serif'
      }
    }),
    value && h(IconBtn, { title: t.explorer.clearSearch, c, onClick: () => onChange('') },
      h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none' },
        h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' })))
  );
}

// ── Folder row ─────────────────────────────────────────────────────────────────

function FolderRow({ folder, depth, isSelected, isContextTarget, isDropTarget, c, onToggle, onSelect, onAddItem, onContextMenu, onStartRename, onCommitRename, onCancelRename, onDelete, onDragStart, onDragEnd, isRenaming, tipNewFile, tipRename, tipDelete }: FolderRowProps) {
  const [hov, setHov] = useState(false);

  return h('div', {
    onMouseEnter: () => setHov(true),
    onMouseLeave: () => setHov(false),
    style: { position: 'relative' }
  },
    h('div', {
      onClick: () => { onSelect(); onToggle?.(); },
      onContextMenu,
      // A row being renamed holds a text field, which needs its own selection.
      draggable: !isRenaming,
      onDragStart,
      onDragEnd,
      onKeyDown: (e) => {
        if (e.key === 'F2') { e.preventDefault(); onStartRename(); }
        if (e.key === 'Delete') { e.preventDefault(); onDelete(); }
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onToggle?.(); }
      },
      tabIndex: 0,
      style: {
        display: 'flex', alignItems: 'center', gap: 2,
        height: 22, paddingLeft: 4 + depth * INDENT_STEP, paddingRight: 6,
        backgroundColor: isDropTarget ? c.accent + '30'
          : isSelected ? c.accent + '22' : hov ? c.hover : 'transparent',
        boxShadow: (isDropTarget || isContextTarget) ? `inset 0 0 0 1px ${c.accent}` : 'none',
        cursor: 'pointer', userSelect: 'none', outline: 'none'
      }
    },
      // chevron
      h('span', {
        style: { color: c.textDim, width: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }
      }, folder.expanded ? h(ChevronDown, { size: 14 }) : h(ChevronRight, { size: 14 })),

      h(FolderIcon, { open: folder.expanded, color: c.iconFolder }),

      h('div', { style: { width: 4, flexShrink: 0 } }),

      // name or rename input
      isRenaming
        ? h(RenameInput, {
            initialValue: folder.name,
            onCommit: onCommitRename,
            onCancel: onCancelRename,
            c
          })
        : h('span', {
            style: {
              flex: 1, minWidth: 0, fontSize: 13, color: c.text,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontFamily: 'system-ui, -apple-system, sans-serif'
            }
          }, folder.name),

      // hover action buttons
      !isRenaming && hov && h(RowActions, { c, tipRename, tipDelete, onStartRename, onDelete },
        h(IconBtn, { title: tipNewFile, c, onClick: (e) => { e.stopPropagation(); onAddItem(); } },
          h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none' },
            h('path', { d: 'M4 2h5.5L13 5.5V14H4V2z', stroke: 'currentColor', strokeWidth: 1.2, fill: 'none' }),
            h('path', { d: 'M8 8v4M6 10h4', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' })))
      )
    )
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export function ProjectExplorer({
  folders, selectedFolder, selectedItem, selectedItems,
  handleItemClick, setSelectedFolder, toggleFolderExpanded, setAllFoldersExpanded,
  addItem, duplicateItem, removeSelectedItems, setInputDialog, addFolder,
  renameFolder, renameItem, removeFolder, moveItemsToFolder, moveFolder,
  showInFileManager,
  dirtyDesigns,
  c, t,
  onOpenDesign
}: Props) {
  const [renamingKey, setRenamingKey] = useState<string | null>(null); // 'folder-<id>' | 'item-<id>'
  const [sidebarWidth, setSidebarWidth] = useState(240);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null); // { x, y, items: [...] } | null
  // Right-click target: the row gets a focus border (VS Code style) WITHOUT
  // becoming the selected/open design. { type:'item'|'folder', id } | null.
  const [contextTarget, setContextTarget] = useState<{ type: 'item' | 'folder'; id: string } | null>(null);
  // What is being dragged, and the folders that would take it:
  // { kind: 'items', ids, targets } or { kind: 'folder', id, targets }. Held in
  // a ref rather than dataTransfer because dragover has to know what the drag
  // carries to decide whether a folder can take it, and the payload is
  // unreadable there.
  const dragRef = useRef<DragState | null>(null);
  // The folder the pointer is over and would drop into; ROOT_TARGET for the top
  // level, null for nowhere.
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const closeCtxMenu = useCallback(() => { setCtxMenu(null); setContextTarget(null); }, []);

  // ── Item sort (name / date), persisted so it survives restarts ─────────────
  const [sortMode, setSortMode] = useState(() => {
    try { return localStorage.getItem('tfstudio-explorer-sort') || 'name-asc'; } catch (_) { return 'name-asc'; }
  });
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const chooseSort = useCallback((mode: string) => {
    setSortMode(mode);
    try { localStorage.setItem('tfstudio-explorer-sort', mode); } catch (_) {}
    setSortMenuOpen(false);
  }, []);
  const SORT_OPTIONS: [string, string][] = [
    ['name-asc',  t.explorer.sortNameAsc],
    ['name-desc', t.explorer.sortNameDesc],
    ['date-new',  t.explorer.sortDateNew],
    ['date-old',  t.explorer.sortDateOld],
  ];

  const startRename = useCallback((key: string) => setRenamingKey(key), []);
  const cancelRename = useCallback(() => setRenamingKey(null), []);

  const commitFolderRename = useCallback((folder: Folder, newName: string) => {
    if (newName !== folder.name) renameFolder(folder.id, newName);
    setRenamingKey(null);
  }, [renameFolder]);

  const commitItemRename = useCallback((item: ProjectRow, newName: string) => {
    if (newName !== item.name && renameItem) renameItem(item, newName);
    setRenamingKey(null);
  }, [renameItem]);

  // What deleting a folder would take, in one walk: whether it can go at all
  // (the last folder standing cannot, the tree would have nowhere to put a new
  // design) and whether it takes subfolders with it, which the confirmation says.
  const folderDeletion = useCallback((folder: Folder) => {
    const subtree = folderSubtree(folders, folder.id);
    return { canDelete: subtree.length < folders.length, hasSubfolders: subtree.length > 1 };
  }, [folders]);

  const deleteFolder = useCallback((folder: Folder) => {
    const { canDelete, hasSubfolders } = folderDeletion(folder);
    if (!canDelete) return;
    const dp = t.dialogs.deleteProject;
    setInputDialog({
      confirm: true,
      danger: true,
      title: dp.title,
      message: hasSubfolders ? dp.messageWithFolders(folder.name) : dp.message(folder.name),
      confirmLabel: dp.confirm,
      onConfirm: () => {
        if (removeFolder) removeFolder(folder.id);
        setInputDialog(null);
      },
      onCancel: () => setInputDialog(null)
    });
  }, [folderDeletion, setInputDialog, removeFolder, t]);

  const deleteItem = useCallback((item: ProjectRow) => {
    const dd = t.dialogs.deleteDesign;
    setInputDialog({
      confirm: true,
      danger: true,
      title: dd.title,
      message: dd.message(item.name),
      confirmLabel: dd.confirm,
      onConfirm: () => {
        removeSelectedItems([item]);
        setInputDialog(null);
      },
      onCancel: () => setInputDialog(null)
    });
  }, [removeSelectedItems, setInputDialog, t]);

  // Delete a multi-selection (≥2 items) with a single plural confirmation.
  const deleteItems = useCallback((targets: ProjectRow[]) => {
    if (!targets || targets.length === 0) return;
    if (targets.length === 1) { return; } // single handled by deleteItem
    const dd = t.dialogs.deleteDesigns;
    setInputDialog({
      confirm: true,
      danger: true,
      title: dd.title,
      message: dd.message(targets.length),
      confirmLabel: dd.confirm,
      onConfirm: () => {
        // Pass the explicit set — don't rely on async selection state.
        if (removeSelectedItems) removeSelectedItems(targets.slice());
        setInputDialog(null);
      },
      onCancel: () => setInputDialog(null)
    });
  }, [removeSelectedItems, setInputDialog, t]);

  // ── Drag a design, or a folder, into another folder ────────────────────────
  // Dragging a row that is part of a multi-selection takes the whole selection,
  // matching what the context menu and Delete do with one.
  // What is dragged and the folders that would take it are both settled at
  // dragstart: dragover fires on every pointer move and the answer cannot
  // change while one drag is in flight.
  const startItemDrag = useCallback((event: Drag, item: ProjectRow) => {
    const rows = selectedItems.some(row => sameProjectRow(row, item)) ? selectedItems : [item];
    dragRef.current = {
      kind: 'items',
      rows,
      // A design lives in a folder, never at the Projects root, so the root is
      // not among its targets.
      targets: new Set(dropTargetFolders(folders, rows).map(f => f.id)),
    };
    event.dataTransfer.effectAllowed = 'move';
    // A drag carrying nothing is cancelled by the browser before any drop.
    event.dataTransfer.setData('text/plain', item.name);
  }, [folders, selectedItems]);

  const startFolderDrag = useCallback((event: Drag, folder: Folder) => {
    const targets = new Set(folderDropTargets(folders, folder.id).map(f => f.id));
    if (parentFolderId(folder.id) !== null) targets.add(ROOT_TARGET);
    dragRef.current = { kind: 'folder', id: folder.id, targets };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', folder.id);
  }, [folders]);

  const endDrag = useCallback(() => {
    dragRef.current = null;
    setDropTargetId(null);
  }, []);

  // Rows are siblings, so the row under the pointer is the innermost thing
  // there and settles the target on its own. A row that cannot take the drag
  // clears the highlight rather than leaving the last one standing, and both
  // answers stop the event so the tree behind the rows does not also claim it.
  const dragOverTarget = useCallback((event: Drag, folderId: string) => {
    event.stopPropagation();
    if (!dragRef.current?.targets.has(folderId)) { setDropTargetId(null); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTargetId(folderId);
  }, []);

  // The blank area below the rows. Only a folder can land there, and only one
  // that is not already at the top level; a design has to live in a folder.
  const dragOverRoot = useCallback((event: Drag) => {
    if (!dragRef.current?.targets.has(ROOT_TARGET)) { setDropTargetId(null); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTargetId(ROOT_TARGET);
  }, []);

  const dropOnTarget = useCallback((event: Drag, folderId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const drag = dragRef.current;
    dragRef.current = null;
    setDropTargetId(null);
    if (!drag?.targets.has(folderId)) return;
    if (drag.kind === 'folder') {
      if (moveFolder) moveFolder(drag.id, folderId === ROOT_TARGET ? null : folderId);
    } else if (moveItemsToFolder) {
      moveItemsToFolder(drag.rows, folderId);
    }
  }, [moveItemsToFolder, moveFolder]);

  const filteredFolders = useMemo(
    () => filterExplorerFolders(folders, searchQuery), [folders, searchQuery]);
  const isSearching = searchQuery.trim().length > 0;

  // Every row in the exact order the user sees it: subfolders before designs at
  // each level, both in the active sort, with collapsed folders left out.
  // Shift-range selection slices the design rows of THIS list.
  const rows = useMemo(
    () => explorerRows(filteredFolders, { sortMode, allExpanded: isSearching, fullTree: folders }),
    [filteredFolders, sortMode, isSearching, folders]);
  const visibleItems = useMemo(
    () => rows.flatMap(row => row.type === 'item' ? [{ ...row.item, folderId: row.folder.id }] : []), [rows]);

  // ── Context-menu builders ───────────────────────────────────────────────────
  // "Move to" opens a submenu of every folder that would actually receive
  // something, or is left out when there is none. The list is drawn from the
  // folders on screen, so a search that hides a folder hides it here too and the
  // menu offers exactly what a drag could reach. A folder is named by its path,
  // since two folders under different parents can share a name.
  const moveMenuItem = useCallback((targets: ProjectRow[]) => {
    const folderTargets = moveItemsToFolder ? dropTargetFolders(filteredFolders, targets) : [];
    return moveEntry(
      targets.length > 1 ? t.explorer.moveSelectedTo(targets.length) : t.explorer.moveTo,
      folderTargets.map(folder => ({
        id: `move-${folder.id}`,
        label: folder.id,
        onClick: () => moveItemsToFolder!(targets, folder.id),
      })));
  }, [filteredFolders, moveItemsToFolder, t]);

  // Where a folder can go: the top level when it is not there already, then any
  // folder that is not itself, below it, or already holding it.
  const folderMoveMenuItem = useCallback((folder: Folder) => {
    if (!moveFolder) return null;
    const children = folderDropTargets(filteredFolders, folder.id).map(target => ({
      id: `move-${target.id}`,
      label: target.id,
      onClick: () => moveFolder(folder.id, target.id),
    }));
    if (parentFolderId(folder.id) !== null) {
      children.unshift({ id: 'move-root', label: t.explorer.topLevel, onClick: () => moveFolder(folder.id, null) });
    }
    return moveEntry(t.explorer.moveTo, children);
  }, [filteredFolders, moveFolder, t]);

  const openItemMenu = useCallback((e: Click, item: ProjectRow, folder: Folder, targets: ProjectRow[]) => {
    const many = targets.length > 1;
    const items: MenuItem[] = [];
    const move = moveMenuItem(targets);
    if (!many) {
      const place = [move, fileManagerEntry(t, showInFileManager, folder, item)].filter((entry): entry is MenuItem => entry !== null);
      items.push({ label: t.explorer.open, icon: 'folder-open', onClick: () => onOpenDesign?.(item) });
      items.push({ label: t.explorer.duplicate, icon: 'copy-plus', onClick: () => duplicateItem && duplicateItem(item, folder) });
      items.push({ label: t.explorer.renameF2, icon: 'pencil', onClick: () => startRename(`item-${projectRowKey(item)}`) });
      if (place.length > 0) items.push({ separator: true }, ...place);
      items.push({ separator: true });
      items.push({ label: t.explorer.delete, icon: 'trash', danger: true, onClick: () => deleteItem(item) });
    } else {
      if (move) items.push(move, { separator: true });
      items.push({ label: t.explorer.deleteSelected(targets.length), icon: 'trash', danger: true, onClick: () => deleteItems(targets) });
    }
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  }, [t, onOpenDesign, duplicateItem, startRename, deleteItem, deleteItems, moveMenuItem, showInFileManager]);

  const openFolderMenu = useCallback((e: Click, folder: Folder) => {
    const place = [folderMoveMenuItem(folder), fileManagerEntry(t, showInFileManager, folder, null)].filter((entry): entry is MenuItem => entry !== null);
    const items: MenuItem[] = [
      { label: t.explorer.newDesignFile, icon: 'file-plus', onClick: () => addItem(folder) },
      { label: t.explorer.newSubfolder, icon: 'folder-plus', onClick: () => addFolder(folder) },
      { separator: true },
      { label: t.dialogs.contextMenu.renameFolder, icon: 'pencil', onClick: () => startRename(`folder-${folder.id}`) },
    ];
    if (place.length > 0) items.push({ separator: true }, ...place);
    items.push({ separator: true });
    items.push({ label: t.explorer.deleteFolder, icon: 'trash', danger: true, disabled: !folderDeletion(folder).canDelete, onClick: () => deleteFolder(folder) });
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  }, [t, addItem, addFolder, startRename, deleteFolder, folderDeletion, folderMoveMenuItem, showInFileManager]);

  const openEmptyMenu = useCallback((e: Click) => {
    const items = [
      { label: t.explorer.newDesignFile, icon: 'file-plus', onClick: () => addItem() },
      { label: t.explorer.newProjectFolder, icon: 'folder-plus', onClick: () => addFolder() },
    ];
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  }, [t, addItem, addFolder]);

  const newDesignInFolder = useCallback((folder: Folder) => {
    addItem(folder);
  }, [addItem]);

  if (isCollapsed) {
    return h('div', {
      'data-tour': 'explorer',
      style: {
        width: 30, minWidth: 30, display: 'flex', justifyContent: 'center',
        backgroundColor: c.panel, borderRight: `1px solid ${c.border}`
      }
    },
      h('div', { style: { paddingTop: 6 } },
        h(IconBtn, { title: t.explorer.showPanel, c, onClick: () => setIsCollapsed(false) },
          h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none' },
            h('path', { d: 'M3 2v12M6 4l4 4-4 4', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }))))
    );
  }

  return h('div', {
    'data-tour': 'explorer',
    style: {
      width: sidebarWidth, flexShrink: 0,
      display: 'flex', flexDirection: 'column',
      backgroundColor: c.panel, position: 'relative'
    }
  },
    // ── Header ──────────────────────────────────────────────────────────────
    h('div', {
      style: {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 8px 0 12px', height: 35, flexShrink: 0,
        borderBottom: `1px solid ${c.border}`
      }
    },
      h('span', {
        style: {
          fontSize: 11, fontWeight: 700, letterSpacing: '0.08em',
          color: c.textDim, textTransform: 'uppercase',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
        }
      }, t.explorer.title),
      h('div', { style: { display: 'flex', gap: 2, position: 'relative' } },
        // Sort dropdown — small, unobtrusive; opens a 4-option menu.
        h(IconBtn, { title: t.explorer.sortBy, c, onClick: () => setSortMenuOpen(o => !o) },
          h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none' },
            h('path', { d: 'M3 4h8M3 8h5M3 12h3', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }),
            h('path', { d: 'M11.5 6.5L13 5l1.5 1.5M13 5v6', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round' }))),
        sortMenuOpen && h('div', {
          onClick: () => setSortMenuOpen(false),
          style: { position: 'fixed', inset: 0, zIndex: 49 }
        }),
        sortMenuOpen && h('div', {
          style: {
            position: 'absolute', top: 26, right: 0, zIndex: 50,
            minWidth: 150, background: c.panel, border: `1px solid ${c.border}`,
            borderRadius: 4, boxShadow: '0 4px 16px rgba(0,0,0,0.35)', padding: '4px 0'
          }
        },
          SORT_OPTIONS.map(([mode, label]) =>
            h('div', {
              key: mode,
              onClick: (e) => { e.stopPropagation(); chooseSort(mode); },
              style: {
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '5px 10px', cursor: 'pointer', fontSize: 12,
                whiteSpace: 'nowrap',
                color: sortMode === mode ? c.text : c.textDim,
                background: sortMode === mode ? c.accent + '22' : 'transparent',
                fontFamily: 'system-ui, -apple-system, sans-serif'
              },
              onMouseEnter: (e) => { if (sortMode !== mode) e.currentTarget.style.background = c.hover; },
              onMouseLeave: (e) => { if (sortMode !== mode) e.currentTarget.style.background = 'transparent'; }
            },
              h('span', { style: { width: 10, flexShrink: 0, color: c.accent } }, sortMode === mode ? '✓' : ''),
              label)
          )
        ),
        h(IconBtn, { title: t.explorer.newDesignFile, c, onClick: () => addItem() },
          h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none' },
            h('path', { d: 'M4 2h5.5L13 5.5V14H4V2z', stroke: 'currentColor', strokeWidth: 1.2, fill: 'none' }),
            h('path', { d: 'M8 8v4M6 10h4', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))),
        h(IconBtn, { title: t.explorer.newProjectFolder, c, onClick: () => addFolder() },
          h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none' },
            h('path', { d: 'M2 5a1 1 0 011-1h3.414l.793.793A1 1 0 007.914 5H13a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1V5z', stroke: 'currentColor', strokeWidth: 1.2, fill: 'none' }),
            h('path', { d: 'M8 7v4M6 9h4', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))),
        h(FolderExpansionButton, { rows, isSearching, setAllFoldersExpanded, c, t }),
        h(IconBtn, { title: t.explorer.hidePanel, c, onClick: () => setIsCollapsed(true) },
          h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none' },
            h('path', { d: 'M13 2v12M10 4L6 8l4 4', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' })))
      )
    ),

    h(ExplorerSearch, { value: searchQuery, onChange: setSearchQuery, c, t }),

    // ── Tree ────────────────────────────────────────────────────────────────
    // One flat list of rows, indented by depth. Every row takes a drop for the
    // folder it belongs to: its own for a folder row, the one holding it for a
    // design row. The innermost folder under the pointer is the one that
    // receives, and a design can still be let go anywhere among the designs
    // already in a folder. The blank area below the rows takes a folder and
    // puts it back at the top level.
    h('div', {
      onContextMenu: (e) => { e.preventDefault(); openEmptyMenu(e); },
      onDragOver: (e) => dragOverRoot(e),
      onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTargetId(null); },
      onDrop: (e) => dropOnTarget(e, ROOT_TARGET),
      style: {
        flex: 1, overflowY: 'auto', overflowX: 'hidden', paddingTop: 4, paddingBottom: 8,
        backgroundColor: dropTargetId === ROOT_TARGET ? c.accent + '14' : 'transparent',
      }
    },
      rows.map((row) => {
        const { folder, depth } = row;
        if (row.type === 'folder') {
          const folderKey = `folder-${folder.id}`;
          return h('div', {
            key: row.key,
            onDragOver: (e) => dragOverTarget(e, folder.id),
            onDrop: (e) => dropOnTarget(e, folder.id),
          },
            h(FolderRow, {
              folder,
              depth,
              isSelected: selectedFolder?.id === folder.id,
              isContextTarget: contextTarget?.type === 'folder' && contextTarget.id === folder.id,
              isDropTarget: dropTargetId === folder.id,
              c,
              onToggle: isSearching ? undefined : () => toggleFolderExpanded(folder.id),
              onSelect: () => setSelectedFolder(folder),
              onAddItem: () => newDesignInFolder(folder),
              onDelete: () => deleteFolder(folder),
              onContextMenu: (e) => {
                e.preventDefault();
                e.stopPropagation();
                // Mark as the right-click target (border) but DON'T open it.
                setContextTarget({ type: 'folder', id: folder.id });
                openFolderMenu(e, folder);
              },
              isRenaming: renamingKey === folderKey,
              onStartRename: () => startRename(folderKey),
              onCommitRename: (newName) => commitFolderRename(folder, newName),
              onCancelRename: cancelRename,
              onDragStart: (e) => startFolderDrag(e, folder),
              onDragEnd: endDrag,
              tipNewFile: t.explorer.newDesignFile,
              tipRename: t.explorer.renameFolderF2,
              tipDelete: t.explorer.deleteFolder,
            })
          );
        }

        const item = { ...row.item, folderId: folder.id };
        const itemKey = row.key;
        const inSelection = selectedItems.some(selected => sameProjectRow(selected, item));
        const isDirty = !!(dirtyDesigns && dirtyDesigns[item.id]);
        return h('div', {
          key: row.key,
          onDragOver: (e) => dragOverTarget(e, folder.id),
          onDrop: (e) => dropOnTarget(e, folder.id),
        },
          h(FileRow, {
            kind: 'design',
            name: item.name,
            isDirty,
            t,
            depth,
            isSelected: inSelection,
            isActive: sameProjectRow(selectedItem, item),
            isContextTarget: contextTarget?.type === 'item' && contextTarget.id === itemKey,
            c,
            onClick: (e) => { setSelectedFolder(folder); handleItemClick(item, folder, e, visibleItems); },
            onDoubleClick: () => onOpenDesign?.(item),
            onContextMenu: (e) => {
              e.preventDefault();
              e.stopPropagation();
              // VS Code behaviour: right-click marks the row with a focus
              // border but does NOT select/open it (selecting an item makes it
              // the active design via a selectedItem effect). Context-menu
              // actions act on the explicit target below, not on selection.
              // If the row IS part of a ≥2 multi-selection, target that set so
              // "Delete N" still works.
              const targets = inSelection ? selectedItems : [item];
              setContextTarget({ type: 'item', id: itemKey });
              openItemMenu(e, item, folder, targets);
            },
            isRenaming: renamingKey === itemKey,
            onStartRename: () => startRename(itemKey),
            onCommitRename: (newName) => commitItemRename(item, newName),
            onCancelRename: cancelRename,
            onDelete: () => {
              if (inSelection && selectedItems.length > 1) deleteItems(selectedItems);
              else deleteItem(item);
            },
            onDuplicate: () => duplicateItem && duplicateItem(item, folder),
            onDragStart: (e) => startItemDrag(e, item),
            onDragEnd: endDrag,
          })
        );
      }),

      isSearching && filteredFolders.length === 0 && h('div', {
        style: {
          padding: '24px 16px', color: c.textDim, fontSize: 12,
          textAlign: 'center', fontFamily: 'system-ui, -apple-system, sans-serif'
        }
      }, t.explorer.noSearchResults),

      // Empty state
      !isSearching && folders.every(f => (f.items || []).length === 0) && folders.length <= 1 && h('div', {
        style: {
          padding: '24px 16px', color: c.textDim, fontSize: 12,
          textAlign: 'center', lineHeight: 1.6,
          fontFamily: 'system-ui, -apple-system, sans-serif'
        }
      },
        h('div', { 'aria-hidden': true, style: { marginBottom: 8 } }, h(FileIcon, { color: c.iconFile })),
        h('div', null, t.explorer.emptyState),
        h('div', { style: { marginTop: 4 } },
          h('span', {
            onClick: () => addItem(),
            style: { color: c.accent, cursor: 'pointer', textDecoration: 'underline' }
          }, t.explorer.emptyStateLink)
        )
      )
    ),

    // ── Context menu ──────────────────────────────────────────────────────────
    ctxMenu && h(ContextMenu, {
      x: ctxMenu.x, y: ctxMenu.y, items: ctxMenu.items, c, onClose: closeCtxMenu
    }),

    // ── Resize handle ────────────────────────────────────────────────────────
    h('div', {
      role: 'separator', 'aria-orientation': 'vertical', 'aria-label': t.explorer.title,
      onMouseDown: e => startSidebarResize(e, sidebarWidth, setSidebarWidth),
      style: {
        position: 'absolute', top: 0, right: 0, width: 4, bottom: 0,
        cursor: 'col-resize', zIndex: 10,
        backgroundColor: 'transparent',
        transition: 'background-color 0.15s'
      },
      onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = c.accent + '55'; },
      onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = 'transparent'; }
    })
  );
}
