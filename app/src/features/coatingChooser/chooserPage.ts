import type en from '../../constants/locales/en.js';
import { projectCoatingId, type CoatingSide, type CoatingSource } from './coatingSources.js';
import type { useCoatingSources } from './coatingSourcesHook.js';

export type ChooserCatalog = ReturnType<typeof useCoatingSources>;
type PageProps = { catalog: ChooserCatalog; t: typeof en };
export type SourceFilter = 'all' | 'builtin' | 'user' | 'project' | 'file';
type Row = { id: string; name: string; detail: string };
export const pageSize = 32;

export function catalogPage(props: PageProps, filter: SourceFilter, query: string, offset: number, side: CoatingSide) {
    if (filter === 'project') {
        const { rows, total } = props.catalog.projectDesigns(query, offset, pageSize);
        return { total, rows: rows.map(row => ({ id: projectCoatingId(row, side), name: row.name, detail: row.folderPath })) };
    }
    return sourcePage(props, { filter, text: query.trim().toLocaleLowerCase(), offset, side });
}

function sourcePage({ catalog, t }: PageProps, { filter, text, offset, side }: { filter: SourceFilter; text: string; offset: number; side: CoatingSide }) {
    const rows: Row[] = [];
    let total = 0;
    const groups: Partial<Record<CoatingSource['kind'], string>> = { builtin: t.coatingLibrary.sourceBuiltin, user: t.coatingLibrary.sourceUser };
    const allowed: string[] = filter === 'all' ? ['builtin', 'user'] : [filter];
    for (const source of catalog.sources) {
        const { kind } = source;
        if (!allowed.includes(kind)) continue;
        if (kind === 'file' && source.side !== side) continue;
        if (text && !source.name.toLocaleLowerCase().includes(text)) continue;
        if (total++ >= offset && rows.length < pageSize) rows.push({ id: source.id, name: source.name, detail: filter === 'all' ? groups[kind] ?? '' : '' });
    }
    return { rows, total };
}
