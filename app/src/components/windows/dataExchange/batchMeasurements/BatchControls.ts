import { ActionButton, ChoiceGroup, NumInput, SelectField } from '../../analysis/chrome/controls.js';
import { DialogFrame } from '../../analysis/chrome/dialog.js';
import { SettingsMenu, SettingRow, SettingDivider } from '../../analysis/chrome/popover.js';
import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { INDEX_MODELS } from '../../../../utils/materials/characterization/nkFit.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { dimensions, inside, label, number, pairLabel, positionsFor, type FitSettings, type Geometry, type Pattern, type Row, type XY } from './model.js';
import { constantsAt, type FitRecord } from './fitModel.js';
import type { SurfaceRow } from './surfaceSamples.js';
import type { useBatchFit } from './useBatchFit.js';

declare const React: typeof import('react');
const { createElement: h, useState } = React;
type Shared = { c: Palette; t: typeof en };

export function BatchSettings({ c, t, geometry, settings, updateGeometry, updateSettings, running }: Shared & {
    geometry: Geometry; settings: FitSettings; updateGeometry: (next: Geometry) => void;
    updateSettings: (next: FitSettings) => void; running: boolean;
}) {
    const w = t.batchMeasurements, n = t.nkCharacterization;
    const row = (label: string, ...controls: React.ReactNode[]) => h(SettingRow, { c, label }, ...controls);
    const numeric = (title: string, value: number, unit: string, change: (value: number) => void, step = 1) =>
        row(title, h(NumInput, { c, title, value, width: 88, positive: true, step,
            onChange: next => { if (Number(next) > 0) change(Number(next)); } }), unit);
    return h(SettingsMenu, { c, t, label: w.settings, width: 320 },
        row(w.shape, h(ChoiceGroup, { c, activeId: geometry.shape, onSelect: id => updateGeometry({ ...geometry, shape: id as Geometry['shape'] }),
            items: [{ id: 'rectangle', label: w.rectangle }, { id: 'circle', label: w.circle }] })),
        numeric(geometry.shape === 'circle' ? w.diameter : w.width, geometry.width, t.units.mm, width => updateGeometry({ ...geometry, width })),
        geometry.shape === 'rectangle' && numeric(w.height, geometry.height, t.units.mm, height => updateGeometry({ ...geometry, height })),
        h(SettingDivider, { c }),
        h('fieldset', { className: 'bm-fieldset', disabled: running },
            row(n.substrate, h('div', { style: { width: 175 } }, h(MaterialPicker, { c, t, value: settings.substrateId,
                onChange: substrateId => updateSettings({ ...settings, substrateId }) }))),
            numeric(n.substrateThickness, settings.substrateThicknessMm, t.units.mm, substrateThicknessMm => updateSettings({ ...settings, substrateThicknessMm }), 0.1),
            row(n.indexModel, h(SelectField, { c, title: n.indexModel, value: settings.indexModel, width: 175,
                onChange: indexModel => updateSettings({ ...settings, indexModel }),
                options: INDEX_MODELS.map(id => ({ id, label: n.models[id as keyof typeof n.models] })) })),
            numeric(w.startThickness, settings.thicknessNm, t.units.nm, thicknessNm => updateSettings({ ...settings, thicknessNm }))));
}

function gridFor(count: number, geometry: Geometry): Extract<Pattern, { type: 'grid' }> {
    const columns = Math.max(1, Math.ceil(Math.sqrt(count)));
    const rows = Math.max(1, Math.ceil(count / columns));
    const margin = geometry.shape === 'circle' ? Math.SQRT1_2 : 1;
    const [width, height] = dimensions(geometry).map(length => length * margin) as XY;
    const dx = width / (columns + 1), dy = height / (rows + 1);
    return { type: 'grid', columns, origin: [-dx * (columns - 1) / 2, dy * (rows - 1) / 2], step: [dx, -dy], serpentine: false };
}

export function ArrangeDialog({ c, t, geometry, rows, close, apply }: Shared & {
    geometry: Geometry; rows: Row[]; close: () => void; apply: (patch: Map<string, XY>) => void;
}) {
    const w = t.batchMeasurements;
    const unplaced = rows.filter(row => !row.xy);
    const [all, setAll] = useState(!unplaced.length), [ring, setRing] = useState(false);
    const targets = all ? rows : unplaced;
    const [grid, setGrid] = useState(() => gridFor(targets.length, geometry));
    const [circle, setCircle] = useState({ type: 'ring' as const, radius: Math.min(...dimensions(geometry)) / 3, start: 0, step: 360 / Math.max(1, targets.length) });
    const coords = positionsFor(ring ? circle : grid, targets.length);
    const invalid = coords.some(xy => !inside(geometry, xy));
    function scope(id: string) {
        const count = id === 'all' ? rows.length : unplaced.length;
        setAll(id === 'all'); setGrid(gridFor(count, geometry)); setCircle({ ...circle, step: 360 / Math.max(1, count) });
    }
    const row = (name: string, ...controls: React.ReactNode[]) => h(SettingRow, { c, label: name }, ...controls);
    const input = (title: string, value: number, onChange: (value: number) => void, min?: number) =>
        h(NumInput, { c, title, value, width: 76, min, step: 1, onChange: value => onChange(Number(value)) });
    return h(DialogFrame, { c, title: w.arrange, width: 430, closeTitle: w.close, onClose: close,
        footer: h(React.Fragment, null, h(ActionButton, { c, label: w.cancel, onClick: close }),
            h(ActionButton, { c, label: w.apply, disabled: invalid || !targets.length,
                onClick: () => apply(new Map(targets.map((target, i) => [target.id, coords[i]!])) ) })) },
        h('div', { className: 'bm-arrange' },
            row(w.positions, h(SelectField, { c, title: w.positions, value: all ? 'all' : 'unplaced', onChange: scope,
                options: [{ id: 'unplaced', label: w.unplaced }, { id: 'all', label: w.allPositions }] })),
            row(w.pattern, h(ChoiceGroup, { c, activeId: ring ? 'ring' : 'grid', onSelect: id => setRing(id === 'ring'),
                items: [{ id: 'grid', label: w.grid }, { id: 'ring', label: w.ring }] })),
            ring ? h(React.Fragment, null,
                row(w.radius, input(w.radius, circle.radius, radius => setCircle({ ...circle, radius }), 0), t.units.mm),
                row(w.angleStart, input(w.angleStart, circle.start, start => setCircle({ ...circle, start })), '°'),
                row(w.angleStep, input(w.angleStep, circle.step, step => setCircle({ ...circle, step })), '°'))
                : h(React.Fragment, null,
                    row(w.columns, input(w.columns, grid.columns, columns => setGrid({ ...grid, columns: Math.max(1, Math.round(columns)) }), 1)),
                    row(w.origin, ...grid.origin.map((value, i) => input(i ? 'y₀' : 'x₀', value, next => setGrid({ ...grid, origin: i ? [grid.origin[0], next] : [next, grid.origin[1]] }))), t.units.mm),
                    row(w.spacing, ...grid.step.map((value, i) => input(i ? 'Δy' : 'Δx', value, next => setGrid({ ...grid, step: i ? [grid.step[0], next] : [next, grid.step[1]] }))), t.units.mm),
                    row(w.order, h(ChoiceGroup, { c, activeId: grid.serpentine ? 'snake' : 'row', onSelect: id => setGrid({ ...grid, serpentine: id === 'snake' }),
                        items: [{ id: 'row', label: w.rowOrder }, { id: 'snake', label: w.serpentine }] }))),
            invalid && h('p', { role: 'alert' }, w.outside),
            h(ResultsGrid<{ id: string; x: string; y: string }>, { c, height: 120, columns: [{ key: 'id', label: w.position }, { key: 'x', label: 'x (' + t.units.mm + ')' }, { key: 'y', label: 'y (' + t.units.mm + ')' }],
                rows: targets.map((target, i) => ({ id: label(target), x: number(coords[i]![0]), y: number(coords[i]![1]) })) })));
}

function extinctionText(k: number) {
    if (k === 0) return '0';
    return k < 0.001 ? k.toExponential(4) : k.toPrecision(5);
}

function resultRow(row: Row, record: FitRecord, nm: number, t: typeof en) {
    const w = t.batchMeasurements;
    const nk = constantsAt(record.fit, nm);
    const reason = record.reason && (w.reasons[record.reason as keyof typeof w.reasons]
        ?? (t.nkCharacterization.errors as Record<string, string>)[record.reason] ?? w.failed);
    const range = record.fit && !nk && w.outsideFitRange + ' ' + record.fit.rangeNm.join('–') + ' ' + t.units.nm;
    return {
        position: label(row), family: pairLabel(record.family), status: w[record.status],
        thickness: record.thickness == null ? '' : number(record.thickness, 2),
        n: nk?.n.toPrecision(7), k: nk ? extinctionText(nk.k) : '',
        T: record.rms?.T?.toFixed(4), R: record.rms?.R?.toFixed(4),
        PSI: record.rms?.PSI?.toFixed(4), DEL: record.rms?.DEL?.toFixed(4),
        details: [reason, record.detail, range].filter(Boolean).join(' · '),
    };
}

export function FitOutput({ c, t, rows, run, open, setOpen, nm, setNm }: Shared & {
    nm: number; setNm?: (nm: number) => void;
    rows: SurfaceRow[]; run: ReturnType<typeof useBatchFit>; open: boolean; setOpen: React.Dispatch<React.SetStateAction<boolean>>;
}) {
    const w = t.batchMeasurements, p = run.progress;
    const wavelength = nm + ' ' + t.units.nm;
    const columns = [
        { key: 'position', label: w.position, align: 'left' as const }, { key: 'family', label: w.measuredCurves },
        { key: 'status', label: w.status }, { key: 'thickness', label: 'd (' + t.units.nm + ')' },
        { key: 'n', label: 'n (' + wavelength + ')' }, { key: 'k', label: 'k (' + wavelength + ')' },
        { key: 'T', label: 'T RMS (' + w.pp + ')' }, { key: 'R', label: 'R RMS (' + w.pp + ')' },
        { key: 'PSI', label: 'Ψ RMS (°)' }, { key: 'DEL', label: 'Δ RMS (°)' }, { key: 'details', label: w.details, align: 'left' as const },
    ] as const;
    const values = rows.flatMap(row => Object.values(row.fits).map(record => resultRow(row, record, nm, t)));
    const actions = open && setNm && h('label', { className: 'bm-sheet-actions' }, t.spectralAxis.lambdaShort,
        h(NumInput, { c, title: w.wavelength, positive: true, width: 82, value: nm, onChange: value => setNm(Number(value)) }));
    const row = p && rows.find(site => site.id === p.job.rowId);
    const stage = p?.stage;
    const stageName = stage?.stage === 'ranking' ? t.nkCharacterization.progress.ranking(stage.done, stage.total)
        : (t.nkCharacterization.progress as Record<string, unknown>)[stage?.stage ?? ''];
    const message = p?.running ? [row && label(row), p && pairLabel(p.job.family), typeof stageName === 'string' ? stageName : w.running].filter(Boolean).join(' · ')
        : p?.cancelled ? w.cancelled : w.finished;
    return h(React.Fragment, null,
        p && h('div', { className: 'bm-progress' }, h('span', { role: 'status' }, message),
            h('progress', { max: p.total, value: p.done, 'aria-label': w.progress }), h('span', null, p.done + ' / ' + p.total),
            p.running && h(ActionButton, { c, label: w.cancel, onClick: run.cancel })),
        h(ResultsSection, { c, label: w.results, actions, summary: values.length ? String(values.length) : null, open, setOpen },
            h(ResultsGrid<Record<typeof columns[number]['key'], string | undefined>>, { c, columns: [...columns], rows: values, height: 115 })));
}
