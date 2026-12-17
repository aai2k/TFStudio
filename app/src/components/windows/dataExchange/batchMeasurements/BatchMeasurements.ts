import { useDesign } from '../../../../state/DesignContext.js';
import { AnalysisWindow, ControlRow } from '../../analysis/chrome/layout.js';
import { ActionButton, ChoiceGroup, Divider } from '../../analysis/chrome/controls.js';
import { useReportWindowProgress, windowProgressOf } from '../../windowProgress.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { ArrangeDialog, BatchSettings, FitOutput } from './BatchControls.js';
import { PositionSheet } from './PositionSheet.js';
import { PositionPlots } from './PositionPlots.js';
import { SurfaceView } from './SurfaceView.js';
import { fitJobs, jobKey, type FitJob, type FitRecord } from './fitModel.js';
import { useBatchFit } from './useBatchFit.js';
import { inside, label, library, resolveRows, worksheet, type Design, type Geometry, type Row, type Worksheet, type XY } from './model.js';
import type { SurfaceRow } from './surfaceSamples.js';
import './batchMeasurements.css';

declare const React: typeof import('react');
const { createElement: h, useMemo, useState } = React;
type Props = { c: Palette; t: typeof en };

function withResults(rows: Row[], jobs: FitJob[], records: Record<string, FitRecord>): SurfaceRow[] {
    const byRow = new Map(rows.map(row => [row.id, { ...row, fits: {} } as SurfaceRow]));
    for (const job of jobs) {
        const record = records[jobKey(job)];
        if (!record) continue;
        byRow.get(job.rowId)!.fits[job.family] = record.signature === job.signature
            ? record : { rowId: job.rowId, family: job.family, signature: job.signature, status: 'notRun', reason: 'stale' };
    }
    return [...byRow.values()];
}

function BatchWorkspace({ c, t, design }: Props & { design: Design }) {
    const { checkpoint, updateDesign, catalogRevision } = useDesign();
    const w = t.batchMeasurements;
    const sheet = useMemo(() => worksheet(design), [design]);
    const { geometry, positions, settings } = sheet;
    const curves = useMemo(() => library(design), [design.measuredCurves, design.measuredEllipsometry]);
    const rows = useMemo(() => resolveRows(positions, curves), [positions, curves]);
    const jobs = useMemo(() => fitJobs(design, rows, settings), [design, rows, settings, catalogRevision]);
    const run = useBatchFit(design);
    const mapped = useMemo(() => withResults(rows, jobs, run.records), [rows, jobs, run.records]);
    const [nm, setNm] = useState(design.referenceWavelength || 550);
    const [view, setView] = useState('positions'), [selectedId, select] = useState('');
    const [polar, setPolar] = useState(false), [armed, setArmed] = useState(false), [arranging, setArranging] = useState(false);
    const [error, setError] = useState(''), [results, setResults] = useState(false);
    const selected = mapped.find(row => row.id === selectedId) ?? mapped[0];
    function save(patch: Partial<Worksheet>) {
        checkpoint();
        updateDesign({ batchMeasurements: { ...sheet, ...patch } });
    }
    function choose(id: string) {
        if (id === selectedId) return;
        select(id); setArmed(false); setError('');
    }
    function setLocation(id: string, xy: XY | null) {
        if (xy && !inside(geometry, xy)) { setError(w.outside); return false; }
        save({ positions: positions.map(row => row.id === id ? { ...row, xy } : row) });
        select(id); setArmed(false); setError('');
        return true;
    }
    function setGeometry(next: Geometry) {
        if (positions.some(row => row.xy && !inside(next, row.xy))) { setError(w.outside); return false; }
        save({ geometry: next }); setError('');
        return true;
    }
    function add() {
        const id = crypto.randomUUID();
        const number = positions.reduce((max, row) => Math.max(max, row.number), 0) + 1;
        save({ positions: [...positions, { id, number, xy: null, refs: {} }] });
        choose(id);
    }
    function remove() {
        if (!selected) return;
        save({ positions: positions.filter(row => row.id !== selected.id) });
        choose('');
    }
    function arrange(patch: Map<string, XY>) {
        save({ positions: positions.map(row => patch.has(row.id) ? { ...row, xy: patch.get(row.id)! } : row) });
        setArranging(false); setArmed(false); setError('');
    }
    function start(all: boolean) {
        setResults(true);
        void run.start(all ? jobs : jobs.filter(job => job.rowId === selected?.id));
    }
    const running = run.progress?.running ?? false;
    useReportWindowProgress(windowProgressOf(running, run.progress));
    return h(AnalysisWindow, { c },
        h('div', { className: 'bm-window', style: {
            '--bm-panel': c.panel, '--bm-bg': c.bg, '--bm-border': c.border,
            '--bm-dim': c.textDim, '--bm-text': c.text, '--bm-accent': c.accent, '--bm-hover': c.hover,
            '--bm-selected': c.selected, '--bm-field': c.field,
        } as React.CSSProperties },
        h(ControlRow, { c, trailing: h(BatchSettings, { c, t, geometry, settings, running,
            updateGeometry: setGeometry, updateSettings: next => save({ settings: next }) }) },
            h(ChoiceGroup, { c, activeId: view, onSelect: setView, items: [{ id: 'positions', label: w.positions }, { id: 'surface', label: w.surface }] }),
            h(Divider, { c }),
            h(ActionButton, { c, label: w.fitPosition, title: selected ? w.fitPosition + ' · ' + label(selected) : w.fitPosition,
                disabled: !selected || running, onClick: () => start(false) }),
            h(ActionButton, { c, label: w.fitAll, title: w.fitAll, disabled: !jobs.length || running,
                onClick: () => start(true) })),
        error && h('div', { className: 'bm-error', role: 'alert', style: { color: c.warning } }, error),
        view === 'surface'
            ? h(SurfaceView, { c, t, geometry, rows: mapped, nm, setNm })
            : h(React.Fragment, null,
                h(PositionSheet, { c, t, rows, curveLists: curves, selected: selected?.id ?? '', polar, changePolar: setPolar, choose,
                    assign: (row, q, id) => save({ positions: positions.map(position => position.id === row.id
                        ? { ...position, refs: { ...position.refs, [q]: id } } : position) }),
                    place: setLocation, add, remove, arrange: () => setArranging(true) }),
                h(PositionPlots, { c, t, geometry, rows, selected, armed, choose, place: setLocation, resize: setGeometry,
                    arm: () => setArmed(value => !value), clear: () => { if (selected) setLocation(selected.id, null); } })),
        h(FitOutput, { c, t, rows: mapped, open: results, setOpen: setResults, run, nm, setNm: view === 'positions' ? setNm : undefined }),
        arranging && h(ArrangeDialog, { c, t, geometry, rows, apply: arrange, close: () => setArranging(false) })));
}

export function BatchMeasurements(props: Props) {
    const { design } = useDesign();
    return h(BatchWorkspace, { ...props, design: design as Design, key: design.id });
}
