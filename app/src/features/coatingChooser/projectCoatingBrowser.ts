import { folderLeafName, parentFolderId, projectRowKey } from '../../components/panels/projectExplorerModel.js';
import type { Folder, Item } from '../../hooks/projectTreeLoad.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import { projectCoatingSource, type CoatingSource, type ProjectCoatingRow } from './coatingSources.js';

export type ProjectRow = ProjectCoatingRow & { designId: string };
export type CoatingProjects = { folders: object | null; designs: Readonly<Record<string, SavedDesign>> };

export function projectCoatingRow(folderId: string, { id, name }: Item): ProjectRow {
    return {
        id: `project/${encodeURIComponent(projectRowKey({ folderId, id, name }))}`,
        name, folderPath: folderId, designId: id,
    };
}

export function projectSearchText(query: string) {
    return query.trim().replaceAll('\\', '/').toLocaleLowerCase();
}

function filterProjectFolders(folders: Folder[], text: string) {
    if (!text) return folders;
    const matches = new Map<string, Folder>();
    const parents = new Set<string>();
    for (const folder of folders) {
        const path = folder.id.toLocaleLowerCase();
        const whole = path.includes(text) || folder.name.toLocaleLowerCase().includes(text);
        const items = whole ? folder.items : folder.items.filter(item => `${path}/${item.name.toLocaleLowerCase()}`.includes(text));
        if (!whole && !items.length) continue;
        matches.set(folder.id, { ...folder, items });
        for (let id = parentFolderId(folder.id); id !== null && !parents.has(id); id = parentFolderId(id)) {
            parents.add(id);
        }
    }
    return folders.flatMap(folder => {
        const match = matches.get(folder.id);
        if (match) return [match];
        return parents.has(folder.id) ? [{ ...folder, items: [] }] : [];
    });
}

function parseProjectKey(id: string): [string, string, string] | undefined {
    if (!id.startsWith('project/')) return undefined;
    try {
        const parts: unknown = JSON.parse(decodeURIComponent(id.slice('project/'.length)));
        if (Array.isArray(parts) && parts.length === 3 && parts.every(part => typeof part === 'string')) {
            return parts as [string, string, string];
        }
    } catch {
        return undefined;
    }
}

// The project store already holds the working copies. Index tree rows only when
// the picker opens or an assigned project coating needs to be resolved.
export function projectCoatingBrowser(folders: CoatingProjects['folders']) {
    let byFolder: Map<string, Folder> | undefined;

    function listFolders() {
        byFolder ??= new Map((Array.isArray(folders) ? folders as Folder[] : []).map(folder =>
            [folder.id, { ...folder, name: folder.name ?? folderLeafName(folder.id) }]));
        return byFolder;
    }

    function projectFolders(query: string) {
        return filterProjectFolders([...listFolders().values()], projectSearchText(query));
    }

    function projectRow(id: string) {
        const key = parseProjectKey(id);
        if (!key) return undefined;
        const [path, name, designId] = key;
        const item = listFolders().get(path)?.items.find(item => item.name === name && item.id === designId);
        const row = item && projectCoatingRow(path, item);
        return row?.id === id ? row : undefined;
    }
    return { projectFolders, projectRow };
}

export function projectCoatingLookup(sample: SavedDesign, designs: CoatingProjects['designs'] | undefined, browser: ReturnType<typeof projectCoatingBrowser>) {
    const sources = new Map<string, CoatingSource>();
    return (id: string) => {
        if (!id.startsWith('project/') || !designs) return undefined;
        const cached = sources.get(id);
        if (cached) return cached;
        const sideIndex = id.lastIndexOf('/');
        const side = id.slice(sideIndex + 1);
        if (side !== 'front' && side !== 'back') return undefined;
        const row = browser.projectRow(id.slice(0, sideIndex));
        if (!row || !Object.hasOwn(designs, row.designId)) return undefined;
        const design = designs[row.designId];
        if (!design) return undefined;
        const source = projectCoatingSource(sample, row, side, design);
        sources.set(id, source);
        return source;
    };
}
