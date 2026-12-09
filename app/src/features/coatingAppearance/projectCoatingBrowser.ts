import { projectRowKey } from '../../components/panels/projectExplorerModel.js';
import type { Folder } from '../../hooks/projectTreeLoad.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import { projectCoatingSource, type CoatingSource, type ProjectCoatingRow } from './coatingSources.js';

type ProjectRow = ProjectCoatingRow & { designId: string; searchText: string };
export type CoatingProjects = { folders: object | null; designs: Readonly<Record<string, SavedDesign>> };

// The project store already holds the working copies. Index tree rows only when
// the picker opens or an assigned project coating needs to be resolved.
export function projectCoatingBrowser(folders: CoatingProjects['folders']) {
    let rows: ProjectRow[] | undefined;
    let byId: Map<string, ProjectRow> | undefined;

    function listRows() {
        return rows ??= (Array.isArray(folders) ? folders as Folder[] : []).flatMap(folder =>
            folder.items.map(({ id, name }) => ({
                id: `project/${encodeURIComponent(projectRowKey({ folderId: folder.id, id, name }))}`,
                name,
                folderPath: folder.id,
                designId: id,
                searchText: `${folder.id}/${name}`.toLocaleLowerCase(),
            })));
    }

    function projectDesigns(query: string, offset: number, limit: number): { rows: readonly ProjectCoatingRow[]; total: number } {
        const needle = query.trim().toLocaleLowerCase();
        const list = listRows();
        if (!needle) return { rows: list.slice(offset, offset + limit), total: list.length };
        const matches: ProjectCoatingRow[] = [];
        let total = 0;
        for (const row of list) {
            if (!row.searchText.includes(needle)) continue;
            if (total >= offset && matches.length < limit) matches.push(row);
            total++;
        }
        return { rows: matches, total };
    }

    function projectRow(id: string) {
        byId ??= new Map(listRows().map(row => [row.id, row]));
        return byId.get(id);
    }
    return { projectDesigns, projectRow };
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
