import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ActionButton, ChoiceGroup, SolidButton } from '../../components/windows/analysis/chrome/controls.js';
import { tablerIcon } from '../../components/ui/tablerIcons.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import type { CoatingSide, CoatingSource } from './coatingSources.js';
import { pageSize, type ChooserCatalog, type SourceFilter } from './chooserPage.js';
import { CoatingChooserLibrary } from './CoatingChooserLibrary.js';
import { CoatingChooserProjects } from './CoatingChooserProjects.js';
import { CoatingStackPreview, type CoatingPreviewDestination } from './coatingStackPreview.js';
import './coatingDesignChooser.css';

export type ChooserTab = 'library' | 'designs';
type Props = {
    c: Palette; t: typeof en; catalog: ChooserCatalog;
    initialTab?: ChooserTab; initialId?: string; target?: string; destination?: CoatingPreviewDestination;
    onApply: (selection: CoatingSource) => void; onCancel: () => void;
};

export function coatingSourceTab(source?: CoatingSource): ChooserTab | undefined {
    if (source?.kind === 'builtin' || source?.kind === 'user') return 'library';
    if (source?.kind === 'project' || source?.kind === 'file') return 'designs';
    return undefined;
}

function useChooser(props: Props) {
    const { catalog, initialId, initialTab = 'library' } = props;
    const current = initialId ? catalog.getSource(initialId) : undefined;
    const [tab, setTab] = useState(initialTab);
    const [filter, setFilter] = useState<SourceFilter>(initialTab === 'library' ? 'all' : current?.kind === 'file' ? 'file' : 'project');
    const [side, setSide] = useState<CoatingSide>(current?.side ?? 'front');
    const [query, setQuery] = useState('');
    const [openedFile, setOpenedFile] = useState('');
    const [staged, stage] = useState(coatingSourceTab(current) === initialTab ? initialId : undefined);
    const { loadLibrary } = catalog;
    useEffect(() => { if (tab === 'library') loadLibrary(); }, [tab, loadLibrary]);
    const id = tab === 'designs' && staged ? staged.slice(0, staged.lastIndexOf('/') + 1) + side : staged;
    const selection = id ? catalog.getSource(id) : undefined;
    function changeFilter(next: SourceFilter) { setFilter(next); stage(undefined); }
    function changeTab(next: ChooserTab) {
        if (next === tab) return;
        setTab(next); changeFilter(next === 'library' ? 'all' : 'project'); setQuery('');
    }
    function imported(source: CoatingSource) {
        setFilter('file'); setQuery(''); setOpenedFile(source.id); stage(source.id);
    }
    return { tab, changeTab, filter, changeFilter, side, setSide, query, changeQuery(value: string) { setQuery(value); stage(undefined); },
        selection, stage, imported, openedFile };
}

type ResultsProps = Pick<Props, 'c' | 't' | 'catalog'> & { model: ReturnType<typeof useChooser> };

function ImportedResults({ c, t, catalog, model }: ResultsProps) {
    const files = useMemo(() => {
        const text = model.query.trim().toLocaleLowerCase();
        return catalog.sources.filter(source => source.kind === 'file' && source.side === model.side &&
            source.name.toLocaleLowerCase().includes(text));
    }, [catalog.sources, model.query, model.side]);
    const [page, setPage] = useState(() => Math.floor(Math.max(0, files.findIndex(file => file.id === model.selection?.id)) / pageSize));
    const rows = files.slice(page * pageSize, (page + 1) * pageSize);
    const total = files.length;
    return <>
        <div className="coating-chooser-results" aria-label={t.coatingChooser.imported}>
            {rows.map(source => <button key={source.id.slice(0, source.id.lastIndexOf('/'))} type="button"
                aria-pressed={model.selection?.id === source.id} onClick={() => model.stage(source.id)}>{source.name}</button>)}
            {!rows.length && <p role="status">{t.riiDatabase.noResults}</p>}
        </div>
        {total > pageSize && <nav aria-label={t.coatingChooser.resultPages}>
            <ActionButton c={c} title={t.opticalEval.measurement.previousPage} disabled={!page}
                onClick={() => setPage(page - 1)}>{tablerIcon('chevron-left', 14)}</ActionButton>
            <span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} / {total}</span>
            <ActionButton c={c} title={t.opticalEval.measurement.nextPage} disabled={(page + 1) * pageSize >= total}
                onClick={() => setPage(page + 1)}>{tablerIcon('chevron-right', 14)}</ActionButton>
        </nav>}
    </>;
}

function ChooserResults(props: ResultsProps) {
    const { model, c, t, catalog } = props;
    const shared = { c, t, catalog, query: model.query, selectedId: model.selection?.id, onSelect: model.stage };
    if (model.filter === 'project') return <CoatingChooserProjects {...shared} side={model.side}/>;
    if (model.filter === 'file') return <ImportedResults key={JSON.stringify([model.query, model.openedFile])} {...props}/>;
    return <CoatingChooserLibrary {...shared} filter={model.filter}/>;
}

/** Mount while open. Only Apply passes a selection to the host. A source also retains its original design or library entry. */
export function CoatingDesignChooser(props: Props) {
    const { c, t, catalog, target, onApply, onCancel } = props, w = t.coatingChooser;
    const model = useChooser(props);
    const design = model.tab === 'designs';
    const dialog = useRef<HTMLDialogElement>(null), search = useRef<HTMLInputElement>(null);
    const [reading, setReading] = useState(false);
    const [switchingPreview, setSwitchingPreview] = useState(false);
    const title = useId();
    useLayoutEffect(() => {
        const element = dialog.current!;
        element.showModal();
        search.current?.focus();
        return () => element.close();
    }, []);
    async function openFile() {
        setReading(true);
        const [file] = await catalog.importTfs();
        if (!dialog.current?.open) return;
        setReading(false);
        if (file) model.imported(file);
    }
    const filters = design ? [{ id: 'project', label: w.projectDesigns }, { id: 'file', label: w.imported }]
        : [{ id: 'all', label: w.allCoatings }, { id: 'builtin', label: t.coatingLibrary.sourceBuiltin }, { id: 'user', label: t.coatingLibrary.sourceUser }];
    const theme = { '--chooser-panel': c.panel, '--chooser-field': c.field, '--chooser-text': c.text, '--chooser-dim': c.textDim,
        '--chooser-border': c.border, '--chooser-accent': c.accent } as CSSProperties;
    return <dialog ref={dialog} className="coating-design-chooser" style={theme} aria-labelledby={title}
        onCancel={event => { event.preventDefault(); onCancel(); }}>
        <header><h2 id={title}>{w.title}</h2>{target && <span>{target}</span>}
            <button type="button" className="coating-chooser-close" aria-label={t.coatingLibrary.share.close} onClick={onCancel}>{tablerIcon('x', 16)}</button>
        </header>
        <div className="coating-chooser-sources">
            <ChoiceGroup c={c} ariaLabel={w.title} activeId={model.tab} items={[{ id: 'library', label: w.library }, { id: 'designs', label: w.tfsDesigns }]}
                onSelect={id => model.changeTab(id as ChooserTab)}/>
            {design && <ActionButton c={c} disabled={reading} label={w.openTfs} onClick={openFile}/>}
        </div>
        <div className="coating-chooser-panes">
            <div className="coating-chooser-list">
                <input ref={search} type="search" aria-label={w.findSource} placeholder={design ? w.findSource : t.coatingLibrary.searchPlaceholder} value={model.query}
                    onChange={event => model.changeQuery(event.target.value)}/>
                <ChoiceGroup c={c} ariaLabel={design ? w.tfsDesigns : w.library} activeId={model.filter} items={filters}
                    onSelect={id => model.changeFilter(id as SourceFilter)}/>
                <ChooserResults c={c} t={t} catalog={catalog} model={model}/>
            </div>
            <section className="coating-chooser-preview" aria-label={t.coatingLibrary.stackHeading}>
                {design && <ChoiceGroup c={c} label={w.sourceSide} activeId={model.side}
                    items={[{ id: 'front', label: t.coatingLibrary.sideFront }, { id: 'back', label: t.coatingLibrary.sideBack }]}
                    onSelect={id => model.setSide(id as CoatingSide)}/>}
                <CoatingStackPreview source={model.selection} c={c} t={t} destination={props.destination} onSwitching={setSwitchingPreview}/>
            </section>
        </div>
        <footer>
            {catalog.error && <small role="alert">{catalog.error}</small>}
            {!catalog.error && model.selection?.libraryEntry && <span>{w.applyLayersOnly}</span>}
            <ActionButton c={c} label={t.riiDatabase.cancel} onClick={onCancel}/>
            <SolidButton c={c} color={c.accent} label={t.coatingLibrary.apply} disabled={!model.selection || reading || switchingPreview}
                onClick={() => { if (model.selection) onApply(model.selection); }}/>
        </footer>
    </dialog>;
}
