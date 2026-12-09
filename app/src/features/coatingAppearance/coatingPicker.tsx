import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type en from '../../constants/locales/en.js';
import type { Palette } from '../../constants/colorPalettes.js';
import { ActionButton, ChoiceGroup } from '../../components/windows/analysis/chrome/controls.js';
import { projectCoatingId, type CoatingSide, type CoatingSource } from './coatingSources.js';
import type { useCoatingSources } from './coatingSourcesHook.js';

type Catalog = ReturnType<typeof useCoatingSources>;
type Props = { c: Palette; t: typeof en; catalog: Catalog; label: string; value: string; assign: (id: string) => void };
type Browser = 'library' | 'designs';
type Filter = 'all' | 'builtin' | 'user' | 'project' | 'file';
type Row = { id: string; name: string; detail: string };
const pageSize = 32;

function sourceLabel(source: CoatingSource | undefined, w: typeof en.coatingAppearance) {
    if (!source) return w.unavailable;
    if (source.kind === 'front' || source.kind === 'back' || source.kind === 'bare') {
        return { front: w.frontStack, back: w.backStack, bare: w.bare }[source.kind];
    }
    if (source.kind === 'file' || source.kind === 'project') {
        return [source.folderPath, source.name, source.side === 'back' ? w.rearFace : w.frontFace].filter(Boolean).join(' · ');
    }
    return source.name;
}

function catalogPage(props: Props, filter: Filter, query: string, offset: number, side: CoatingSide) {
    if (filter === 'project') {
        const { rows, total } = props.catalog.projectDesigns(query, offset, pageSize);
        return { total, rows: rows.map(row => ({ id: projectCoatingId(row, side), name: row.name, detail: row.folderPath })) };
    }
    return sourcePage(props, { filter, text: query.trim().toLocaleLowerCase(), offset, side });
}

function sourcePage({ catalog, t }: Props, { filter, text, offset, side }: { filter: Filter; text: string; offset: number; side: CoatingSide }) {
    const rows: Row[] = [];
    let total = 0;
    const groups: Partial<Record<CoatingSource['kind'], string>> = { builtin: t.coatingLibrary.sourceBuiltin, user: t.coatingLibrary.sourceUser };
    const allowed: string[] = filter === 'all' ? ['builtin', 'user'] : [filter];
    for (const source of catalog.sources) {
        const { kind } = source;
        if (!allowed.includes(kind)) continue;
        if (kind === 'file' && source.side !== side) continue;
        if (text && !source.name.toLocaleLowerCase().includes(text)) continue;
        if (total++ >= offset && rows.length < pageSize) rows.push({ id: source.id, name: source.name, detail: groups[kind] ?? '' });
    }
    return { rows, total };
}

function SourceBrowser(props: Props & { mode: Browser; close: () => void }) {
    const { c, t, mode, close, catalog, value, assign } = props, w = t.coatingAppearance;
    const design = mode === 'designs';
    const current = catalog.getSource(value);
    const [side, setSide] = useState<CoatingSide>(current?.side ?? 'front');
    const [filter, setFilter] = useState<Filter>(design ? (current?.kind === 'file' ? 'file' : 'project') : 'all');
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(0);
    const [reading, setReading] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null), search = useRef<HTMLInputElement>(null);
    const title = useId();
    useLayoutEffect(() => {
        const element = dialog.current!;
        element.showModal();
        search.current?.focus();
        return () => element.close();
    }, []);
    const { rows, total } = useMemo(() => catalogPage(props, filter, query, page * pageSize, side),
        [catalog.sources, catalog.projectDesigns, t, filter, query, page, side]);
    const choose = (id: string) => { assign(id); close(); };
    async function openFile() {
        setReading(true);
        const sources = await catalog.importTfs();
        if (!dialog.current?.open) return;
        setReading(false);
        const selected = sources.find(item => item.side === side);
        if (selected) choose(selected.id);
    }
    const filters = design ? [{ id: 'project', label: w.projectDesigns }, { id: 'file', label: w.imported }]
        : [{ id: 'all', label: w.allCoatings }, { id: 'builtin', label: t.coatingLibrary.sourceBuiltin }, { id: 'user', label: t.coatingLibrary.sourceUser }];
    return <dialog ref={dialog} className="appearance-browser" aria-labelledby={title} onCancel={event => { event.preventDefault(); close(); }}>
        <h3 id={title}>{props.label} · {design ? w.tfsDesigns : w.library}</h3>
        <div className="appearance-browser-tools">
            <input ref={search} type="search" aria-label={w.findSource} placeholder={w.findSource} value={query}
                onChange={event => { setQuery(event.target.value); setPage(0); }}/>
            <ChoiceGroup c={c} ariaLabel={w.coating} activeId={filter} items={filters}
                onSelect={id => { setFilter(id as Filter); setPage(0); }}/>
            {design && <ChoiceGroup c={c} label={w.sourceSide} activeId={side}
                items={[{ id: 'front', label: w.frontFace }, { id: 'back', label: w.rearFace }]}
                onSelect={id => setSide(id as CoatingSide)}/>}
        </div>
        <div className="appearance-results" key={page + filter + query} aria-label={design ? w.tfsDesigns : w.library}>
            {rows.map(row => <button key={row.id} type="button" aria-label={[row.name, row.detail].filter(Boolean).join(' ')}
                aria-pressed={row.id === value} onClick={() => choose(row.id)}>
                <span>{row.name}</span>{row.detail && <small>{row.detail}</small>}
            </button>)}
            {!rows.length && <p role="status">{!design && catalog.libraryLoading ? t.windowChrome.working : t.riiDatabase.noResults}</p>}
        </div>
        {catalog.error && <small role="alert">{catalog.error}</small>}
        <footer>
            {total > pageSize && <nav aria-label={w.resultPages}>
                <button type="button" aria-label={t.opticalEval.measurement.previousPage} disabled={!page} onClick={() => setPage(page - 1)}>‹</button>
                <span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} / {total}</span>
                <button type="button" aria-label={t.opticalEval.measurement.nextPage} disabled={(page + 1) * pageSize >= total} onClick={() => setPage(page + 1)}>›</button>
            </nav>}
            {design && <ActionButton c={c} disabled={reading} label={w.openTfs} onClick={openFile}/>}
            <ActionButton c={c} label={t.riiDatabase.cancel} onClick={close}/>
        </footer>
    </dialog>;
}

export function CoatingPicker(props: Props) {
    const { t, catalog, value, label, assign } = props, w = t.coatingAppearance;
    const [browser, setBrowser] = useState<Browser | null>(null);
    const current = sourceLabel(catalog.getSource(value), w);
    function select(id: string) {
        if (id === 'library') catalog.loadLibrary();
        if (id === 'library' || id === 'designs') setBrowser(id);
        else assign(id);
    }
    return <>
        <label className="appearance-field"><span>{label}</span>
            <select aria-label={label} title={current} value={value} onChange={event => select(event.target.value)}>
                <option value="front">{w.frontStack}</option><option value="back">{w.backStack}</option><option value="bare">{w.bare}</option>
                {!['front','back','bare'].includes(value) && <option value={value}>{current}</option>}
                <option value="library">{w.browseLibrary}</option><option value="designs">{w.browseDesigns}</option>
            </select>
        </label>
        {browser && <SourceBrowser {...props} mode={browser} close={() => setBrowser(null)}/>}
    </>;
}
