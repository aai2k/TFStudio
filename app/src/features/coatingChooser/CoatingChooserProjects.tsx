import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parentFolderId } from '../../components/panels/projectExplorerModel.js';
import { tablerIcon } from '../../components/ui/tablerIcons.js';
import { ActionButton } from '../../components/windows/analysis/chrome/controls.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import type { Folder } from '../../hooks/projectTreeLoad.js';
import { pageSize, type ChooserCatalog } from './chooserPage.js';
import { projectSearchText, type ProjectRow } from './projectCoatingBrowser.js';
import { projectCoatingTree, projectTreePage } from './projectCoatingTree.js';
import { projectCoatingId, type CoatingSide } from './coatingSources.js';
import './coatingChooserProjects.css';

type Props = {
    c: Palette; t: typeof en; catalog: Pick<ChooserCatalog, 'projectBrowser'>;
    query: string; side: CoatingSide; selectedId?: string; onSelect: (id: string) => void;
};
type Tree = ReturnType<typeof projectCoatingTree>;
type Navigation = {
    tree: Tree;
    query: string;
    selected?: ProjectRow;
    page: number;
    browse: Map<string, boolean>;
    search: Map<string, boolean>;
};

function openFolder(nav: Navigation, folder: Folder) {
    return nav.query ? nav.search.get(folder.id) ?? true : nav.browse.get(folder.id) ?? !!folder.expanded;
}

function reveal(tree: Tree, query: string, selected: ProjectRow | undefined, previous?: Navigation): Navigation {
    const browse = new Map(previous?.browse);
    const search = new Map(query === previous?.query ? previous.search : undefined);
    const nav = { tree, query, selected, browse, search, page: query === previous?.query ? previous.page : 0 };
    if (!selected || !tree.nodes.has(selected.folderPath)) return nav;
    const expansion = query ? search : browse;
    for (let id: string | null = selected.folderPath; id !== null; id = parentFolderId(id)) {
        expansion.set(id, true);
    }
    const { selectedIndex } = projectTreePage(tree.roots, { offset: 0, limit: 0, isOpen: folder => openFolder(nav, folder), selected });
    if (selectedIndex >= 0) nav.page = Math.floor(selectedIndex / pageSize);
    return nav;
}

function treePage(nav: Navigation) {
    const read = (page: number) => projectTreePage(nav.tree.roots, {
        offset: page * pageSize, limit: pageSize, isOpen: folder => openFolder(nav, folder),
    });
    const data = read(nav.page);
    const page = Math.max(0, Math.min(nav.page, Math.ceil(data.total / pageSize) - 1));
    return { page, ...(page === nav.page ? data : read(page)) };
}

function rowIndent(depth: number) {
    return { paddingInlineStart: `min(${9 + 12 * depth}px, 30%)` };
}

type FolderRow = NonNullable<ReturnType<typeof projectTreePage>['continuation']>;
function ProjectFolderButton({ entry, color, fullPath, toggle }: {
    entry: FolderRow; color: string; fullPath: boolean; toggle: (entry: FolderRow) => void;
}) {
    const { node: { folder, children, count }, open, depth } = entry;
    const expandable = children.length > 0 || folder.items.length > 0;
    const name = fullPath ? folder.id : folder.name;
    const total = count.toLocaleString();
    return <button type="button" className="coating-project-folder" style={rowIndent(depth)}
        aria-label={`${name} ${total}`}
        title={folder.id} disabled={!expandable} aria-expanded={expandable ? open : undefined} onClick={() => toggle(entry)}>
        <span className="coating-project-chevron" aria-hidden="true">{expandable && tablerIcon('chevron-right', 14)}</span>
        <span style={{ color }}>{tablerIcon('folder-open', 15)}</span>
        <span className="coating-project-name">{name}</span>
        <small className="coating-project-count">{total}</small>
    </button>;
}

export function CoatingChooserProjects({ c, t, catalog, query, side, selectedId, onSelect }: Props) {
    const { projectBrowser } = catalog;
    const text = projectSearchText(query);
    const tree = useMemo(() => projectCoatingTree(projectBrowser.projectFolders(text)), [projectBrowser, text]);
    const key = selectedId?.slice(0, selectedId.lastIndexOf('/'));
    const selected = useMemo(() => key ? projectBrowser.projectRow(key) : undefined, [projectBrowser, key]);
    const [nav, setNav] = useState(() => reveal(tree, text, selected));
    // Keep navigation tied to the design row across Front and Back changes.
    const current = nav.tree === tree && nav.query === text && nav.selected === selected
        ? nav : reveal(tree, text, selected, nav);
    if (current !== nav) setNav(current);
    const { page, total, rows, continuation } = useMemo(() => treePage(current), [current]);
    const results = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        results.current!.scrollTop = 0;
    }, [page, text]);
    useLayoutEffect(() => {
        results.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView?.({ block: 'nearest' });
    }, [selected, text]);

    function toggle({ node, open, index }: FolderRow) {
        const state = current.query ? 'search' : 'browse';
        const expansion = new Map(current[state]).set(node.folder.id, !open);
        setNav({ ...current, page: Math.floor(index / pageSize), [state]: expansion });
    }

    const shownFolders = new Set(rows.flatMap(row => row.kind === 'folder' ? [row.node.folder.id] : []));
    if (continuation) shownFolders.add(continuation.node.folder.id);
    return <>
        <div ref={results} className="coating-chooser-results coating-chooser-projects" role="group" aria-label={t.coatingChooser.projectDesigns}>
            {continuation && <ProjectFolderButton key={`folder/${continuation.node.folder.id}`} entry={continuation}
                color={c.iconFolder} fullPath toggle={toggle}/>}
            {rows.map(entry => {
                if (entry.kind === 'folder') {
                    const { node: { folder } } = entry;
                    const parent = parentFolderId(folder.id);
                    return <ProjectFolderButton key={`folder/${folder.id}`} entry={entry} color={c.iconFolder}
                        fullPath={parent !== null && !shownFolders.has(parent)} toggle={toggle}/>;
                }
                const { row } = entry;
                const id = projectCoatingId(row, side);
                return <button key={row.id} type="button" style={rowIndent(entry.depth)} title={row.folderPath}
                    aria-label={`${row.name} ${row.folderPath}`} aria-pressed={row.id === selected?.id} onClick={() => onSelect(id)}>
                    <span>{row.name}</span>{!shownFolders.has(row.folderPath) && <small>{row.folderPath}</small>}
                </button>;
            })}
            {!rows.length && <p role="status">{t.riiDatabase.noResults}</p>}
        </div>
        {total > pageSize && <nav aria-label={t.coatingChooser.resultPages}>
            <ActionButton c={c} title={t.opticalEval.measurement.previousPage} disabled={!page}
                onClick={() => setNav({ ...current, page: page - 1 })}>{tablerIcon('chevron-left', 14)}</ActionButton>
            <span>{(page * pageSize + 1).toLocaleString()}-{Math.min((page + 1) * pageSize, total).toLocaleString()} / {total.toLocaleString()}</span>
            <ActionButton c={c} title={t.opticalEval.measurement.nextPage} disabled={(page + 1) * pageSize >= total}
                onClick={() => setNav({ ...current, page: page + 1 })}>{tablerIcon('chevron-right', 14)}</ActionButton>
        </nav>}
    </>;
}
