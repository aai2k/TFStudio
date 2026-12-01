/**
 * State of the Report window.
 *
 * The block list, document fields, paper, language and design selection live
 * in a session store so they survive a remount. The document is rebuilt from
 * the live design whenever anything it depends on changes, once the change has
 * settled: the numbers are gathered once per design and block list, and the
 * page is composed again on top of them when only text, branding or paper
 * change. Actions live in ./reportActions.js.
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useWindowSession } from '../../windowSession.js';
import { useReportWindowProgress } from '../../windowProgress.js';
import { getLocale, getCurrentLocale } from '../../../../constants/locales/index.js';
import { BUILTIN_TEMPLATES, DEFAULT_TEMPLATE_ID, blocksFromTemplate } from '../../../../utils/report/blocks.js';
import { gatherDesignData } from '../../../../utils/report/reportData.js';
import { composeReport } from '../../../../utils/report/template.js';
import { errorAnalysisSession } from '../../analysis/errorAnalysis/sessionState.js';
import type { CompletedMonteCarloView } from '../../analysis/errorAnalysis/monteCarloTypes.js';
import { useVisibleRequest } from '../../analysis/useVisibleRequest.js';
import type { MonteCarloReportRun } from '../../../../utils/report/reportData/monteCarlo.js';
import { reportRunFor } from '../../../../utils/report/reportData/monteCarlo.js';
import { offeredSides, resolveAvailableSide } from '../../analysis/availableSide.js';
import { monitorWorksheetSession } from '../../simulation/monitorWorksheet/sessionState.js';
import { useFineSpecification } from '../../design/specification/useSpecificationResults.js';
import { reportSession, APP_LANGUAGE } from './sessionState.js';
import { useBranding } from './branding.js';
import { useBlockActions, useTemplateActions, useExportActions } from './reportActions.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Block = Parameters<typeof useBlockActions>[0]['blocks'][number];
type Session = ReturnType<typeof reportSession.peek>;
type Patch = (changes: Partial<Session>) => void;
type ExternalRow = { id: string; runs: MonteCarloReportRun[]; worksheet: Record<string, unknown> };
type External = Required<Pick<NonNullable<Parameters<typeof gatherDesignData>[2]>, 'monteCarlo' | 'worksheet'>> & {
    monteCarloViews: CompletedMonteCarloView[];
};
type Status = { kind: 'ok' | 'err' | 'busy'; msg: string } | null;
type Host = Window & { electronAPI?: { getAppVersion?: () => Promise<string> } };
const { useCallback, useEffect, useMemo, useRef, useState } = React;

function todayISO() {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// The locale block the document is written in, plus the qualifier kind names
// the specification block labels rows with, its summaries and the words naming
// the environment a check fails in, the Monitor Worksheet's column names, which
// the worksheet block shares with the window, the Merit Function Editor's words
// for the colour quantities, which the merit block names colour rows by, and
// the unit symbols.
export function reportLocale(code: string) {
    const loc = getLocale(code) || {};
    return {
        ...(loc.report || {}),
        kinds: (loc.specification && loc.specification.kinds) || {},
        summaries: (loc.specification && loc.specification.summaries) || {},
        failingIn: loc.specification && loc.specification.failingIn,
        mw: loc.monitorWorksheet || {},
        meritFunctionEditor: loc.meritFunctionEditor || {},
        units: loc.units || {},
        analysisLocale: loc,
    };
}

// Re-render when a store written by another window changes. Watched rather than
// subscribed to: the window being followed can be open more than once, and the
// report prints whichever copy the run came from.
function useStoreTick(store: { watch: (fn: () => void) => () => void }) {
    const [tick, setTick] = useState(0);
    useEffect(() => store.watch(() => setTick(n => n + 1)), [store]);
    return tick;
}

// The keys of the Monte-Carlo and Monitor Worksheet state the report prints. A
// write to any other key of those windows (a divider position, a field being
// typed) leaves the page alone. A Monte-Carlo run carries the settings it was
// made with, so the run is all the report reads from that window.
const WORKSHEET_KEYS = ['char', 'theta', 'polarization', 'layersPerChip', 'witnessRatio', 'signalErrorPct', 'absSignalErrorPct', 'maxTerminationErrPct', 'chipMaterial'];

const pick = (values: object, keys: string[]) => Object.fromEntries(keys.map(key => [key, (values as Record<string, unknown>)[key]]));
const sameValues = (a: Record<string, unknown>, b: Record<string, unknown>) => Object.keys(a).every(key => a[key] === b[key]);

// What the two windows hold for each covered design, read without touching
// their stores.
function readExternal(designs: SavedDesign[]): ExternalRow[] {
    return designs.map(design => {
        const worksheet = monitorWorksheetSession.peek(design);
        const { front, back } = offeredSides(design);
        const side = resolveAvailableSide(worksheet.side, front, back);
        return {
            id: design.id,
            runs: errorAnalysisSession.valuesForCopies(design, 'result').filter(run => run !== null),
            worksheet: { ...pick(worksheet, WORKSHEET_KEYS), side, ...worksheet.plans[side] },
        };
    });
}

function sameRuns(a: ExternalRow['runs'], b: ExternalRow['runs']) {
    return a.length === b.length && a.every((run, i) => run === b[i]);
}

function sameExternal(a: ExternalRow[], b: ExternalRow[]) {
    return a.length === b.length && a.every((entry, i) =>
        entry.id === b[i]!.id && sameRuns(entry.runs, b[i]!.runs) && sameValues(entry.worksheet, b[i]!.worksheet));
}

// What other windows hold and the report prints as is: the Monte-Carlo
// window's last run for a design, which carries the error settings it ran with,
// and the Monitor Worksheet window's chip plan and monitor settings. The page
// follows a change to those values and nothing else those windows write.
function useExternalResults(designs: SavedDesign[]): External {
    const runTick = useStoreTick(errorAnalysisSession);
    const planTick = useStoreTick(monitorWorksheetSession);
    const snapshot = useMemo(() => readExternal(designs), [designs, runTick, planTick]);
    const kept = useRef(snapshot);
    if (!sameExternal(kept.current, snapshot)) kept.current = snapshot;
    const current = kept.current;
    return useMemo(() => {
        const byId = new Map(current.map(entry => [entry.id, entry]));
        const views = current.flatMap(entry => entry.runs.flatMap(run => run.viewResults ?? []));
        return {
            monteCarlo: (design, settings) => {
                const result = reportRunFor(byId.get(design.id)?.runs ?? [], settings);
                return result ? { result } : null;
            },
            worksheet: (design: SavedDesign) => byId.get(design.id)?.worksheet || null,
            monteCarloViews: [...new Map(views.reverse().map(view => [view.key, view])).values()].reverse(),
        };
    }, [current]);
}

// A pause longer than the gap between two keystrokes of ordinary typing.
const REBUILD_DELAY_MS = 200;

// `value` once it has stopped changing for REBUILD_DELAY_MS, so a burst of
// edits rebuilds the page once, when it ends. While `hold` is set the last
// settled value is kept: an optimizer run drives the design through frames no
// reader can follow, so the page waits for the run to stop.
function useSettled<T>(value: T, hold: boolean) {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        if (hold) return undefined;
        const timer = setTimeout(() => setSettled(value), REBUILD_DELAY_MS);
        return () => clearTimeout(timer);
    }, [value, hold]);
    return settled;
}

const STATUS_CLEAR_MS = 4000;

function useStatus() {
    const [status, setStatus] = useState<Status>(null); // { kind: 'ok' | 'err' | 'busy', msg }
    useEffect(() => {
        if (!status || status.kind !== 'ok') return undefined;
        const timer = setTimeout(() => setStatus(null), STATUS_CLEAR_MS);
        return () => clearTimeout(timer);
    }, [status]);
    return [status, setStatus] as const;
}

function useAppVersion() {
    const [version, setVersion] = useState('');
    useEffect(() => {
        Promise.resolve((window as Host).electronAPI?.getAppVersion?.())
            .then(v => { if (typeof v === 'string') setVersion(v); })
            .catch(() => {});
    }, []);
    return version;
}

// The block list comes from the template until the store holds its own.
function useBlocks(state: Session, patch: Patch): [Block[], (blocks: Block[]) => void] {
    const initial = useMemo(
        () => blocksFromTemplate((BUILTIN_TEMPLATES as Record<string, object>)[state.templateId] || (BUILTIN_TEMPLATES as Record<string, object>)[DEFAULT_TEMPLATE_ID]) as Block[],
        []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (!state.blocks) patch({ blocks: initial }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const setBlocks = useCallback((next: Block[]) => patch({ blocks: next }), [patch]);
    return [(state.blocks || initial) as Block[], setBlocks];
}

// Which designs the report covers: the active one, or the picked ones with the
// live copy standing in for the active design among them.
function useChosenDesigns(state: Session, design: SavedDesign | null, allDesigns: Record<string, SavedDesign>) {
    return useMemo(() => {
        if (state.scope === 'selected') {
            const picked = state.selectedIds.map(id => allDesigns[id]).filter((d): d is SavedDesign => Boolean(d))
                .map(d => (design && d.id === design.id ? design : d));
            if (picked.length) return picked;
        }
        return design ? [design] : [];
    }, [state.scope, state.selectedIds, design, allDesigns]);
}

function useDesignSelection(state: Session, patch: Patch, design: SavedDesign | null) {
    const useCurrentDesign = useCallback(() => patch({ scope: 'current' }), [patch]);
    const setDesignSelected = useCallback((id: string, on: boolean) => {
        const base = state.scope === 'selected' ? state.selectedIds : (design ? [design.id] : []);
        const next = on ? [...new Set([...base, id])] : base.filter(x => x !== id);
        patch({ scope: 'selected', selectedIds: next });
    }, [patch, state.scope, state.selectedIds, design]);
    return { useCurrentDesign, setDesignSelected };
}

// The value `fn` returns, or the message of what it threw.
function attempt<T>(fn: () => T) {
    try { return { value: fn(), error: null }; }
    catch (e) { return { value: null, error: (e as Error).message || String(e) }; }
}

// The numbers of each chosen design for the block list, asked of the backend. The page built from
// the last numbers stays while the next ones come, so an edit does not blank it; a failure, a
// design chosen for a comparison whose material no catalog resolves, is the window's error rather
// than React's. A catalog change gathers again: the designs compared beside the active one are
// not handed out afresh when a material they use changes.
type Item = { design: SavedDesign; data: Awaited<ReturnType<typeof gatherDesignData>> };
type Inputs = { chosen: SavedDesign[]; blocks: Block[]; external: External; lang: string; tr: ReturnType<typeof reportLocale>; branding: ReturnType<typeof useBranding>; doc: Session['doc']; paper: string; meta: { appName: string; version: string; generatedAt: string }; catalogRevision: number };
type DataRequest = Pick<Inputs, 'chosen' | 'blocks' | 'external' | 'catalogRevision'>;

function useGathered(request: DataRequest | null) {
    const [gathered, setGathered] = useState<{ request: DataRequest; items: Item[]; error: string | null } | null>(null);
    useEffect(() => {
        if (!request) return;
        let current = true;
        const { chosen, blocks, external } = request;
        Promise.all(chosen.map(async d => ({ design: d, data: await gatherDesignData(d, blocks, external) })))
            .then(
                items => { if (current) setGathered({ request, items, error: null }); },
                error => {
                    if (current) setGathered({ request, items: [], error: error instanceof Error ? error.message : String(error) });
                });
        return () => { current = false; };
    }, [request]);
    return gathered;
}

// The page: numbers gathered once per design and block list, then composed. A failure in either
// step is the window's error rather than React's.
function useDocument(inputs: Inputs | null, openPaper: string) {
    const { chosen, blocks, external, catalogRevision } = inputs ?? {};
    const request = useMemo(() => chosen && blocks && external && catalogRevision != null
        ? { chosen, blocks, external, catalogRevision } : null, [chosen, blocks, external, catalogRevision]);
    const gathered = useGathered(request);
    const composed = useMemo(() => {
        if (!inputs || !gathered || gathered.request !== request) return null;
        const { items, error } = gathered;
        const { lang, tr, branding, doc, paper, blocks, meta } = inputs;
        if (error || !items.length) return { items, html: '', error, paper };
        const result = attempt(() => composeReport({ lang, tr, brand: branding, doc, paper, blocks, designs: items, meta }));
        return { items, html: result.value || '', error: result.error, paper };
    }, [gathered, request, inputs]);
    const [last, setLast] = useState(composed);
    useEffect(() => { if (composed) setLast(composed); }, [composed]);
    const page = composed ?? last;
    return {
        items: page?.items ?? [], html: page?.html ?? '', error: page?.error ?? null,
        previewPaper: page?.paper ?? openPaper, ready: Boolean(composed?.html),
        gathering: !!request?.chosen.length && gathered?.request !== request,
    };
}

// The page's inputs with the Specification results the Specification window
// shows, each check at its own Step (useFineSpecification), for the designs the
// page was last built for. They are worked out only while a block prints them
// and no run is being followed; until they arrive the block uses the checks'
// default steps.
export function useWithSpecification(inputs: Inputs, hold: boolean) {
    const { chosen, blocks, external: held } = inputs;
    const printed = blocks.some(block => block.on && block.type === 'qualifiers');
    const fine = useFineSpecification(chosen, printed && !hold);
    // A change of text, branding or paper keeps this object, so the numbers
    // are not gathered again for it.
    const external = useMemo(
        () => ({ ...held, specification: (d: SavedDesign) => fine?.[chosen.indexOf(d)] || null }),
        [held, chosen, fine]);
    return useMemo(() => ({ ...inputs, external }), [inputs, external]);
}

// The document's language: a code, or the language the app runs in.
function documentLanguage(stored: string | null | undefined) {
    return stored && stored !== APP_LANGUAGE ? stored : getCurrentLocale();
}

export function useReportWindow({ t }: { t: typeof en }) {
    const W = t.report.window;
    const designCtx = useDesign();
    const { design: liveDesign, preview } = useLiveDesign();
    // With no design open the provider hands out a placeholder nobody opened,
    // so the current design is none and the report covers only picked designs.
    const design = designCtx.hasActiveDesign ? liveDesign : null;
    const [state, setField, patch] = useWindowSession(reportSession, null);
    const branding = useBranding();
    const version = useAppVersion();
    const [status, setStatus] = useStatus();
    const [blocks, setBlocks] = useBlocks(state, patch);

    const allDesigns = designCtx.designs || (design ? { [design.id]: design } : {});
    const designList = useMemo(() => Object.values(allDesigns), [allDesigns]);
    const chosen = useChosenDesigns(state, design, allDesigns);

    const lang = documentLanguage(state.lang);
    const tr = useMemo(() => reportLocale(lang), [lang]);
    const doc = useMemo(() => ({
        ...state.doc,
        date: state.doc.date || todayISO(),
        designer: state.doc.designer || branding.designer || '',
    }), [state.doc, branding.designer]);
    const meta = useMemo(() => ({ appName: 'TFStudio', version, generatedAt: doc.date }), [version, doc.date]);
    const external = useExternalResults(chosen);
    const liveInputs = useMemo(
        () => ({ chosen, blocks, external, lang, tr, branding, doc, paper: state.paper, meta, catalogRevision: designCtx.catalogRevision }),
        [chosen, blocks, external, lang, tr, branding, doc, state.paper, meta, designCtx.catalogRevision]);
    const inputs = useSettled(liveInputs, preview);
    const withSpecification = useWithSpecification(inputs, preview);
    const reportInputs = useVisibleRequest(withSpecification);
    const { items, html, error, previewPaper, ready, gathering } = useDocument(reportInputs, state.paper);
    useReportWindowProgress(gathering || status?.kind === 'busy' ? 'running' : null);
    const inputsAreCurrent = !preview && inputs === liveInputs && reportInputs === withSpecification;
    const exportReady = inputsAreCurrent && ready;

    const setDoc = useCallback((key: string, value: string) => patch({ doc: { ...state.doc, [key]: value } }), [patch, state.doc]);
    const setPaper = useCallback((paper: string) => setField('paper', paper), [setField]);
    const setLang = useCallback((code: string) => setField('lang', code), [setField]);

    return {
        design, designList, folders: designCtx.folders || [],
        activeDesignId: designCtx.activeDesignId ?? design?.id ?? null,
        scope: state.scope, selectedIds: state.selectedIds, chosen,
        blocks, templateId: state.templateId,
        monteCarloViews: external.monteCarloViews,
        doc, paper: state.paper, lang, branding,
        html, error, status, previewPaper, exportReady,
        setDoc, setPaper, setLang,
        ...useDesignSelection(state, patch, design),
        ...useBlockActions({ blocks, setBlocks, design }),
        ...useTemplateActions({ W, blocks, state, patch, setStatus }),
        ...useExportActions({
            W, html: exportReady ? html : '', items, setStatus,
            doc: inputs.doc, paper: inputs.paper, tr: inputs.tr, branding: inputs.branding, meta: inputs.meta,
        }),
    };
}
