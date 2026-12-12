import { ActionButton } from '../chrome/controls.js';
import { useCsvExport } from '../../../ui/ExportMenu.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { useBandMeasurement } from './useBandMeasurement.js';
import { DEFAULT_CROSSING_FLAG } from '../../../../utils/synthesis/qualifiers.js';
import { fromNm, spectralSymbol, type SpectralUnitId } from '../../../../utils/physics/spectralAxis.js';
import { BandWindow } from './BandWindow.js';
import { BandFields, BandRange } from './BandFields.js';
import { METRICS, bracketExtrema, crossingWidth, formatReading, nmMetric, type BandMark, type Extremum, type LevelCrossing, type Metric, type Reading, type WavelengthBand } from './bandMeasurements.js';
import type { buildTableColumns } from './model.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { ChangeEvent } from 'react';

declare const React: typeof import('react');
const { createElement: h, useId, useLayoutEffect, useMemo, useState } = React;
type Column = ReturnType<typeof buildTableColumns>[number];
type Props = {
    c: Palette; data: Parameters<typeof buildTableColumns>[0] | null; columns: Column[];
    band: WavelengthBand; limits: WavelengthBand; open: boolean; ready: boolean; spectralUnit: string;
    views: { number: number; design: SavedDesign }[]; t: typeof en; onMark: (mark: BandMark | null) => void;
    onBand: (band: WavelengthBand) => void; close: () => void;
};
const columnId = (column: Column) => [column.env?.number, column.theta, column.cv.key].join('/');
const pageSize = 25;

function ExtremumList({ rows, t, onPick, c, spectralUnit, stale }: {
    rows: Extremum[]; t: typeof en; onPick: (nm: number) => void; c: Palette; spectralUnit: SpectralUnitId;
    stale: boolean;
}) {
    const words = t.opticalEval.measurement;
    const [page, setPage] = useState(0);
    const pages = Math.ceil(rows.length / pageSize);
    const current = Math.min(page, Math.max(0, pages - 1));
    const label = (peak: boolean) => peak ? t.statusMonitors.peak : t.statusMonitors.notch;
    const header = [words.feature, t.spectralAxis[spectralUnit], words.value + ' (%)'];
    const copy = useCsvExport(() => [header, ...rows.map(row =>
        [label(row.peak), fromNm(row.nm, spectralUnit), row.value * 100])].map(row => row.join('\t')).join('\n'), () => '');
    return h('details', { className: 'oe-band-extrema' },
        h('summary', { title: words.extremaTip }, words.extrema + ' (' + rows.length + ')'),
        !rows.length ? words.noExtrema : h(React.Fragment, null,
            h('div', { className: 'oe-band-extrema-actions' },
                h(ActionButton, { c, onClick: copy.copyCSV, disabled: stale, label: copy.copied ? t.opticalEval.csvCopied : words.copy }),
                pages > 1 && h('div', { className: 'oe-band-page-nav' },
                    h(ActionButton, { c, title: words.previousPage, disabled: current === 0,
                        onClick: () => setPage(current - 1) }, tablerIcon('chevron-left', 12)),
                    h('span', { 'aria-live': 'polite' }, (current + 1) + ' / ' + pages),
                    h(ActionButton, { c, title: words.nextPage, disabled: current + 1 >= pages,
                        onClick: () => setPage(current + 1) }, tablerIcon('chevron-right', 12)))),
            h('table', null,
                h('thead', null, h('tr', null, ...header.map(text => h('th', { key: text }, text)))),
                h('tbody', null, ...rows.slice(current * pageSize, (current + 1) * pageSize).map(row =>
                    h('tr', { key: row.nm }, h('td', null, label(row.peak)),
                        h('td', null, h('button', { type: 'button', disabled: stale, onClick: () => onPick(row.nm) }, formatReading(fromNm(row.nm, spectralUnit)))),
                        h('td', null, formatReading(row.value * 100))))))));
}

function CrossingTable({ rows, levels, basis, absolute, spectralUnit, chosen, onPick, words, stale }: {
    rows?: LevelCrossing[]; levels: number[]; basis: string; absolute: boolean; spectralUnit: string; chosen?: number;
    onPick: (row: LevelCrossing) => void; words: typeof en.opticalEval.measurement; stale: boolean;
}) {
    const dist = (value: number | null | undefined, missing = words.noCrossing) => h('td', { title: value === null ? missing : undefined },
        value === undefined ? '…' : formatReading(value));
    const edge = (nm: number | null | undefined) => dist(nm == null ? nm : fromNm(nm, spectralUnit));
    return h('table', { 'aria-label': words.crossings },
        h('thead', null, h('tr', null, h('th', { scope: 'col', title: basis }, words.level),
            ...[words.left, words.right, words.width].map(label => h('th', { key: label, scope: 'col' }, label)))),
        h('tbody', null, ...levels.map((level, index) => {
            const row = rows?.[index];
            const active = chosen === level && row != null;
            const label = absolute ? level + ' %' : String(level);
            return h('tr', { key: level, className: row ? 'oe-band-level' : undefined,
                'data-marked': active, onClick: row && !stale ? () => onPick(row) : undefined, title: basis },
                h('th', { scope: 'row' }, row ? h('button', {
                    type: 'button', disabled: stale, 'aria-pressed': active, title: words.mark,
                }, label) : label),
                edge(row?.left), edge(row?.right), dist(row ? crossingWidth(row, spectralUnit) : undefined, words.widthNeedsCrossings));
        })));
}

type SelectedMark = { level: number } | { nm: number };

function pickMarkedCrossing(result: Reading | null, selection: SelectedMark) {
    if (!result || !('level' in selection)) return undefined;
    return result.levels.find(row => row.level === selection.level) ?? result.levels[0];
}

function BandMetrics({ result, metrics, t, spectralUnit }: {
    result: Reading | null; metrics: readonly Metric[]; t: typeof en; spectralUnit: SpectralUnitId;
}) {
    if (!metrics.length) return null;
    const words = t.opticalEval.measurement;
    return h('dl', { className: 'oe-band-metrics' },
        ...METRICS.filter(key => metrics.includes(key)).map(key => {
            const value = result?.[key];
            const wavelength = nmMetric(key);
            const unit = wavelength ? t.units[spectralUnit] : '%';
            const label = words.metrics[key].replace('λ', spectralSymbol(spectralUnit));
            const displayed = wavelength && value != null ? fromNm(value, spectralUnit) : value;
            const text = result ? formatReading(displayed ?? null) + (displayed == null ? '' : ' ' + unit) : '…';
            const title = words.metricTips[key];
            return h(React.Fragment, { key }, h('dt', { title }, label), h('dd', { title }, text));
        }));
}

export function BandReadout({ c, data, columns, views, band, limits, open, ready, spectralUnit, t, onMark, onBand, close }: Props) {
    const words = t.opticalEval.measurement;
    const curveId = useId();
    const [chosen, setChosen] = useState('');
    const [settings, setSettings] = useState(false);
    const [flag, setFlag] = useState(DEFAULT_CROSSING_FLAG);
    const [notch, setNotch] = useState(false);
    const [absolute, setAbsolute] = useState(false);
    const [fractions, setFractions] = useState([0.5, 0.1]);
    const [percent, setPercent] = useState([50, 10]);
    const [metrics, setMetrics] = useState<readonly Metric[]>(METRICS);
    const [extrema, setExtrema] = useState(false);
    const [selection, select] = useState<SelectedMark>({ level: 0.5 });
    const levels = absolute ? percent : fractions;
    const column = columns.find(item => columnId(item) === chosen) ?? columns[0];
    const design = (column?.env ? views.find(view => view.number === column.env!.number) : views[0])?.design;
    const curve = column?.cv.key;
    const aoi = column?.theta;
    const setup = useMemo(() => ({ design, curve, aoi, notch, absolute, levels, flag }),
        [design, curve, aoi, notch, absolute, levels, flag]);
    const brackets = useMemo(() => extrema && data && column ? bracketExtrema(data.lambda, column.ys, band) : undefined,
        [extrema, data, column, band]);
    const { result, pending, reply, error } = useBandMeasurement(open && ready, setup, band, brackets);
    const stale = pending && result != null;
    const items = extrema ? result?.extrema : undefined;
    const crossing = pickMarkedCrossing(result, selection);
    useLayoutEffect(() => {
        if (!pending && crossing && curve) {
            onMark({ crossing, quantity: curve });
        } else if (!pending && 'nm' in selection && items?.some(item => item.nm === selection.nm)) {
            onMark(selection);
        } else {
            onMark(null);
        }
    }, [pending, curve, crossing, items, selection, onMark]);

    const toggleMetric = (key: Metric) => setMetrics(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);
    const toggleSettings = () => setSettings(current => !current);
    const basis = absolute ? words.absolute : notch ? words.notchFraction : words.fraction;
    const status = measurementStatus(words, reply, error, Boolean(column));
    const displayUnit = spectralUnit as SpectralUnitId;
    const unit = t.units[displayUnit] ?? t.units.nm;
    return h(BandWindow, { open, title: words.measure, settingsLabel: words.fields, closeLabel: t.materialResolution.close,
        settings, toggleSettings, working: pending ? t.windowChrome.working : undefined,
        close: () => { setSettings(false); close(); } },
        h(BandRange, { c, band, limits, onChange: onBand, words, unit, spectralUnit }),
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: curveId }, words.curve),
            h('select', { id: curveId, className: 'oe-band-curve', disabled: !column,
                value: column ? columnId(column) : '',
                onChange: (event: ChangeEvent<HTMLSelectElement>) => { setChosen(event.currentTarget.value); select({ level: levels[0]! }); },
            }, ...columns.map(item => h('option', { key: columnId(item), value: columnId(item) }, item.label ?? item.cv.key)))),
        status && h('div', { role: 'status', className: 'oe-band-muted' }, status),
        settings ? h(BandFields, {
            words, notch, setNotch, absolute, setAbsolute, levels, setLevels: absolute ? setPercent : setFractions,
            metrics, toggleMetric, extrema, setExtrema, peakWord: t.statusMonitors.peak, notchWord: t.statusMonitors.notch,
            flag, setFlag, stepLabel: t.specification.step, stepHint: t.specification.stepTips.scan, unit: t.units.nm,
        }) : !status && h('div', { className: 'oe-band-values', 'aria-busy': pending },
            h(BandMetrics, { result, metrics, t, spectralUnit: displayUnit }),
            h(CrossingTable, { rows: result?.levels, levels, basis, absolute, spectralUnit, chosen: crossing?.level,
                onPick: row => select({ level: row.level }), words, stale }),
            items && h(ExtremumList, { rows: items, t, c, spectralUnit: displayUnit, onPick: nm => select({ nm }), stale })));
}

function measurementStatus(words: typeof en.opticalEval.measurement, reply: ReturnType<typeof useBandMeasurement>['reply'],
    error: string | null | undefined, hasCurve: boolean) {
    if (reply && 'sampleLimit' in reply) return words.scanTooLarge;
    if (error) return words.failed;
    return hasCurve ? '' : words.noCurve;
}
