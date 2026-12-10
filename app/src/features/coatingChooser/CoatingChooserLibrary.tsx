import { useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { tablerIcon } from '../../components/ui/tablerIcons.js';
import { ActionButton } from '../../components/windows/analysis/chrome/controls.js';
import { GroupHeader, entrySummary } from '../../components/windows/design/coatingLibrary/EntryList.js';
import { StackStrip } from '../../components/windows/design/coatingLibrary/StackStrip.js';
import { TYPE_COLORS } from '../../components/windows/design/coatingLibrary/ui.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { COATING_TYPES } from '../../utils/coatingLibrary/entryModel.js';
import { matchesEntryQuery } from '../../utils/coatingLibrary/filter.js';
import { pageSize } from './chooserPage.js';
import type { CoatingSource } from './coatingSources.js';
import type { useCoatingSources } from './coatingSourcesHook.js';
import './coatingChooserLibrary.css';

type Props = {
    c: Palette; t: typeof en; catalog: Pick<ReturnType<typeof useCoatingSources>, 'sources' | 'libraryLoading'>;
    filter: 'all' | 'builtin' | 'user'; query: string; selectedId?: string | null; onSelect: (id: string) => void;
};
type Group = { type: string; items: CoatingSource[] };
type GroupPage = { type?: string; page: number };

function libraryGroups(sources: readonly CoatingSource[], filter: Props['filter'], query: string): Group[] {
    const kinds = filter === 'all' ? ['builtin', 'user'] : [filter];
    const byType = new Map(COATING_TYPES.map(type => [type, [] as CoatingSource[]]));
    const other = byType.get('other')!;
    for (const source of sources) {
        if (!kinds.includes(source.kind)) continue;
        const entry = source.libraryEntry;
        if (query && !(entry ? matchesEntryQuery(entry, query) : source.name.toLowerCase().includes(query))) continue;
        const items = byType.get(entry?.type ?? '') ?? other;
        items.push(source);
    }
    return Array.from(byType, ([type, items]) => ({ type, items })).filter(group => group.items.length > 0);
}

function initialPage(groups: Group[], selectedId: Props['selectedId'], query: string): GroupPage {
    if (selectedId) {
        for (const group of groups) {
            const index = group.items.findIndex(source => source.id === selectedId);
            if (index >= 0) return { type: group.type, page: Math.floor(index / pageSize) };
        }
    }
    return { type: query ? groups[0]?.type : undefined, page: 0 };
}

function LibraryRow({ source, selected, filter, onSelect, c, t }: Pick<Props, 'filter' | 'onSelect' | 'c' | 't'> & {
    source: CoatingSource; selected: boolean;
}) {
    const description = useId();
    const { libraryEntry: entry } = source;
    const ts = t.coatingLibrary;
    const shelf = filter === 'all' ? (source.kind === 'builtin' ? ts.sourceBuiltin : ts.sourceUser) : '';
    const summary = [entry && entrySummary(entry, ts, t.units), shelf].filter(Boolean).join(' · ');
    return <button type="button" className="coating-chooser-library-row" title={entry?.use || undefined}
        aria-label={source.name} aria-describedby={summary ? description : undefined} aria-pressed={selected}
        onClick={() => onSelect(source.id)}>
        <span>{source.name}</span>
        {summary && <span id={description} className="coating-chooser-library-summary">{summary}</span>}
        {entry && <span className="coating-chooser-library-strip" aria-hidden="true"><StackStrip entry={entry} c={c} units={t.units}/></span>}
    </button>;
}

function LibraryResults({ catalog, filter, query, selectedId, onSelect, c, t }: Props) {
    const groups = useMemo(() => libraryGroups(catalog.sources, filter, query), [catalog.sources, filter, query]);
    const [browse, setBrowse] = useState<GroupPage>();
    const results = useRef<HTMLDivElement>(null);
    const openedGroup = useRef<HTMLDivElement>(null);
    const active = browse ?? initialPage(groups, selectedId, query);
    const total = groups.find(group => group.type === active.type)?.items.length ?? 0;
    const page = Math.min(active.page, Math.max(0, Math.ceil(total / pageSize) - 1));
    const start = page * pageSize;
    const end = Math.min(start + pageSize, total);
    function changePage(next: number) {
        setBrowse({ type: active.type, page: next });
        if (results.current && openedGroup.current) results.current.scrollTop = openedGroup.current.offsetTop;
    }

    return <>
        <div ref={results} className="coating-chooser-results coating-chooser-library-results" aria-label={t.coatingChooser.library}>
            {groups.map(({ type, items }) => {
                const open = active.type === type;
                const style = { '--coating-chooser-class': TYPE_COLORS[type] ?? TYPE_COLORS.other } as CSSProperties;
                return <div key={type} ref={open ? openedGroup : undefined} style={style}>
                    <GroupHeader type={type} count={items.length} collapsed={!open} c={c} ts={t.coatingLibrary}
                        onToggle={() => setBrowse({ type: open ? undefined : type, page: 0 })}/>
                    {open && items.slice(start, end).map(source => <LibraryRow key={source.id} source={source}
                        selected={source.id === selectedId} filter={filter} onSelect={onSelect} c={c} t={t}/>)}
                </div>;
            })}
            {!groups.length && <p role="status">{catalog.libraryLoading ? t.windowChrome.working : t.coatingLibrary.emptyFiltered}</p>}
        </div>
        {total > pageSize && <nav aria-label={t.coatingChooser.resultPages}>
            <ActionButton c={c} title={t.opticalEval.measurement.previousPage} disabled={page === 0}
                onClick={() => changePage(page - 1)}>{tablerIcon('chevron-left', 14)}</ActionButton>
            <span>{start + 1}–{end} / {total}</span>
            <ActionButton c={c} title={t.opticalEval.measurement.nextPage} disabled={end === total}
                onClick={() => changePage(page + 1)}>{tablerIcon('chevron-right', 14)}</ActionButton>
        </nav>}
    </>;
}

export function CoatingChooserLibrary(props: Props) {
    const query = props.query.trim().toLowerCase();
    return <LibraryResults key={`${props.filter}:${query}`} {...props} query={query}/>;
}
