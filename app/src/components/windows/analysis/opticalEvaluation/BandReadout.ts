import { ActionButton } from '../chrome/controls.js';
import { useCsvExport } from '../../../ui/ExportMenu.js';
import { useExportAvailability } from '../../../ui/useExportMenuState.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { useBandMeasurement } from './useBandMeasurement.js';
import { DEFAULT_CROSSING_FLAG } from '../../../../utils/synthesis/qualifiers.js';
import { fromNm, spectralSymbol, type SpectralUnitId } from '../../../../utils/physics/spectralAxis.js';
import { BandWindow } from './BandWindow.js';
import { BandFields, BandRange, CrossingControls } from './BandFields.js';
import { METRICS, crossingReadings, formatReading, nmMetric, type BandMark, type Extremum, type LevelCrossing, type Metric, type Reading, type WavelengthBand } from './bandMeasurements.js';
import type { BandCurve } from './bandCurves.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ChangeEvent } from 'react';

declare const React: typeof import('react');
const { createElement: h, useId, useLayoutEffect, useState } = React;
export type BandChoice = { curve: string; mark: SelectedMark };
type Props = {
    c: Palette; curves: BandCurve[]; choice: BandChoice; onChoice: (choice: BandChoice) => void;
    band: WavelengthBand; limits: WavelengthBand; open: boolean; ready: boolean; spectrumPending: boolean; spectralUnit: string;
    t: typeof en; onMark: (mark: BandMark | null) => void;
    onBand: (band: WavelengthBand) => void; close: () => void;
};
const pageSize = 25;

function ExtremumList({ rows, t, onPick, c, spectralUnit, stale, spectrumPending }: {
    rows: Extremum[]; t: typeof en; onPick: (nm: number) => void; c: Palette; spectralUnit: SpectralUnitId;
    stale: boolean; spectrumPending: boolean;
}) {
    const words = t.opticalEval.measurement;
    const [page, setPage] = useState(0);
    const pages = Math.ceil(rows.length / pageSize);
    const current = Math.min(page, Math.max(0, pages - 1));
    const label = (peak: boolean) => peak ? t.statusMonitors.peak : t.statusMonitors.notch;
    const header = [words.feature, t.spectralAxis[spectralUnit], words.value + ' (%)'];
    const list = React.useRef<HTMLDetailsElement>(null);
    const { enabled } = useExportAvailability(!stale, spectrumPending);
    const copy = useCsvExport(() => [header, ...rows.map(row =>
        [label(row.peak), fromNm(row.nm, spectralUnit), row.value * 100])].map(row => row.join('\t')).join('\n'), () => '', list);
    return h('details', { className: 'oe-band-extrema', ref: list },
        h('summary', { title: words.extremaTip }, words.extrema + ' (' + rows.length + ')'),
        !rows.length ? words.noExtrema : h(React.Fragment, null,
            h('div', { className: 'oe-band-extrema-actions' },
                h(ActionButton, { c, onClick: copy.copyCSV, disabled: !enabled, label: copy.copied ? t.opticalEval.csvCopied : words.copy }),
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

function CrossingTable({ rows, levels, basis, absolute, quantity, spectralUnit, chosen, onPick, words, stale }: {
    rows?: LevelCrossing[]; levels: number[]; basis: string; absolute: boolean; quantity?: string; spectralUnit: string; chosen?: number;
    onPick: (row: LevelCrossing) => void; words: typeof en.opticalEval.measurement; stale: boolean;
}) {
    const dist = (value: number | null | undefined, missing = words.noCrossing) => h('td', { title: value === null ? missing : undefined },
        value === undefined ? '…' : formatReading(value));
    return h('table', { 'aria-label': words.crossings },
        h('thead', null, h('tr', null, h('th', { scope: 'col', title: basis }, words.level),
            !absolute && h('th', { scope: 'col', title: basis, className: 'oe-band-percent' }, quantity + ' (%)'),
            ...[words.left, words.right, words.width].map(label => h('th', { key: label, scope: 'col' }, label)))),
        h('tbody', null, ...levels.map((level, index) => {
            const row = rows?.[index];
            const cells = crossingReadings(row, spectralUnit);
            const active = chosen === level && row != null;
            const label = absolute ? level + ' %' : String(level);
            return h('tr', { key: level, className: row ? 'oe-band-level' : undefined,
                'data-marked': active, onClick: row && !stale ? () => onPick(row) : undefined, title: basis },
                h('th', { scope: 'row' }, row ? h('button', {
                    type: 'button', disabled: stale, 'aria-pressed': active, title: words.mark,
                }, label) : label),
                !absolute && dist(cells.percent),
                dist(cells.left), dist(cells.right), dist(cells.width, words.widthNeedsCrossings));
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

export function BandReadout({ c, curves, choice, onChoice, band, limits, open, ready, spectrumPending, spectralUnit, t, onMark, onBand, close }: Props) {
    const words = t.opticalEval.measurement;
    const curveId = useId();
    const [settings, setSettings] = useState(false);
    const [flag, setFlag] = useState(DEFAULT_CROSSING_FLAG);
    const [notch, setNotch] = useState(false);
    const [absolute, setAbsolute] = useState(false);
    const [fractions, setFractions] = useState([0.5, 0.1]);
    const [percent, setPercent] = useState([50, 10]);
    const [metrics, setMetrics] = useState<readonly Metric[]>(METRICS);
    const [extrema, setExtrema] = useState(false);
    const levels = absolute ? percent : fractions;
    const selection = choice.mark;
    const select = (mark: SelectedMark) => onChoice({ ...choice, mark });
    const selected = curves.find(item => item.id === choice.curve) ?? curves[0];
    const curve = selected?.key;
    const { result, pending, reply, error } = useBandMeasurement(open && ready, selected, band,
        { notch, absolute, levels, flag, extrema });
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
    const status = measurementStatus(words, reply, error, Boolean(selected));
    const displayUnit = spectralUnit as SpectralUnitId;
    const unit = t.units[displayUnit] ?? t.units.nm;
    return h(BandWindow, { open, title: words.measure, settingsLabel: words.fields, closeLabel: t.materialResolution.close,
        settings, toggleSettings, working: pending ? t.windowChrome.working : undefined,
        close: () => { setSettings(false); close(); } },
        h(BandRange, { c, band, limits, onChange: onBand, words, unit, spectralUnit }),
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: curveId }, words.curve),
            h('select', { id: curveId, className: 'oe-band-curve', disabled: !selected,
                value: selected?.id ?? '', title: selected?.label,
                onChange: (event: ChangeEvent<HTMLSelectElement>) => onChoice({ curve: event.currentTarget.value, mark: { level: levels[0]! } }),
            }, h('button', { type: 'button', tabIndex: -1, 'aria-hidden': true }, selected?.compact ?? selected?.label),
            ...curves.map(item => h('option', { key: item.id, value: item.id }, item.label)))),
        h(CrossingControls, { words, labels: t.statusMonitors, notch, setNotch, absolute, setAbsolute }),
        status && h('div', { role: 'status', className: 'oe-band-muted' }, status),
        settings ? h(BandFields, {
            key: String(absolute), words, absolute, levels, setLevels: absolute ? setPercent : setFractions,
            metrics, toggleMetric, extrema, setExtrema,
            flag: selected && 'samples' in selected ? undefined : flag, setFlag,
            stepLabel: t.specification.step, stepHint: t.specification.stepTips.scan, unit: t.units.nm,
        }) : !status && h('div', { className: 'oe-band-values', 'aria-busy': pending },
            h(BandMetrics, { result, metrics, t, spectralUnit: displayUnit }),
            h(CrossingTable, { rows: result?.levels, levels, basis, absolute, quantity: curve?.[0], spectralUnit, chosen: crossing?.level,
                onPick: row => select({ level: row.level }), words, stale }),
            items && h(ExtremumList, { rows: items, t, c, spectralUnit: displayUnit, onPick: nm => select({ nm }), stale, spectrumPending })));
}

function measurementStatus(words: typeof en.opticalEval.measurement, reply: ReturnType<typeof useBandMeasurement>['reply'],
    error: string | null | undefined, hasCurve: boolean) {
    if (reply && 'sampleLimit' in reply) return words.scanTooLarge;
    if (reply && 'noSamples' in reply) return words.noSamples;
    if (reply && 'conflictingSamples' in reply) return words.conflictingSamples;
    if (error) return words.failed;
    return hasCurve ? '' : words.noCurve;
}
