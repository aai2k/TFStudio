import { parentFolderId } from '../../components/panels/projectExplorerModel.js';
import type { Folder, Item } from '../../hooks/projectTreeLoad.js';
import { projectCoatingRow, type ProjectRow } from './projectCoatingBrowser.js';

type FolderNode = { folder: Folder; children: FolderNode[]; count: number };
type FolderRow = { kind: 'folder'; node: FolderNode; depth: number; open: boolean; index: number };
type TreeRow =
    | FolderRow
    | { kind: 'design'; row: ProjectRow; depth: number };

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const compareNames = (a: { name: string }, b: { name: string }) => byName.compare(a.name, b.name);
const sortedItems = new WeakMap<Item[], Item[]>();

function orderedItems(items: Item[]) {
    let ordered = sortedItems.get(items);
    if (!ordered) {
        ordered = [...items].sort(compareNames);
        sortedItems.set(items, ordered);
    }
    return ordered;
}

export function projectCoatingTree(folders: Folder[]) {
    const nodes = new Map<string, FolderNode>();
    for (const folder of [...folders].sort(compareNames)) {
        nodes.set(folder.id, { folder, children: [], count: folder.items.length });
    }
    const roots: FolderNode[] = [];
    for (const node of nodes.values()) {
        const parentId = parentFolderId(node.folder.id);
        const parent = parentId === null ? undefined : nodes.get(parentId);
        if (parent) parent.children.push(node);
        else roots.push(node);
    }
    for (const root of roots) countDesigns(root);
    return { roots, nodes };
}

function countDesigns(node: FolderNode): number {
    for (const child of node.children) node.count += countDesigns(child);
    return node.count;
}

type PageRequest = {
    offset: number; limit: number;
    isOpen: (folder: Folder) => boolean;
    selected?: ProjectRow;
};

function selectedDesignIndex(folder: Folder, selected?: ProjectRow) {
    if (selected?.folderPath !== folder.id) return -1;
    return orderedItems(folder.items).findIndex(item => item.id === selected.designId && item.name === selected.name);
}

function designPage(items: Item[], first: number, last: number) {
    const from = Math.max(0, first);
    const to = Math.min(items.length, last);
    return from < to ? orderedItems(items).slice(from, to) : [];
}

/** Skip designs outside the requested page without making rows or source IDs for them. */
export function projectTreePage(roots: FolderNode[], { offset, limit, isOpen, selected }: PageRequest) {
    const entries: { row: TreeRow; parent?: FolderRow }[] = [];
    const end = offset + limit;
    let total = 0;
    let selectedIndex = -1;

    function appendDesigns(parent: FolderRow) {
        const { folder } = parent.node;
        const start = total;
        total += folder.items.length;
        const index = selectedDesignIndex(folder, selected);
        if (index >= 0) selectedIndex = start + index;
        for (const item of designPage(folder.items, offset - start, end - start)) {
            entries.push({ row: { kind: 'design', row: projectCoatingRow(folder.id, item), depth: parent.depth + 1 }, parent });
        }
    }

    function visit(node: FolderNode, depth: number, parent?: FolderRow) {
        const open = isOpen(node.folder);
        const index = total++;
        const row: FolderRow = { kind: 'folder', node, depth, open, index };
        if (index >= offset && index < end) entries.push({ row, parent });
        if (!open) return;
        for (const child of node.children) visit(child, depth + 1, row);
        appendDesigns(row);
    }

    for (const node of roots) visit(node, 0);
    return { rows: entries.map(entry => entry.row), total, selectedIndex, continuation: entries[0]?.parent };
}
