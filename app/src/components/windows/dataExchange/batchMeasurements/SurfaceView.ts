import { ChoiceGroup, NumInput, SelectField } from '../../analysis/chrome/controls.js';
import { SettingRow } from '../../analysis/chrome/popover.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { fitSurface, mesh, terms, type Method } from './surfaceModel.js';
import { surfaceFields, surfacePoints, type SurfaceRow } from './surfaceSamples.js';
import { SurfacePlot } from './SurfacePlot.js';
import { symbols, type Geometry } from './model.js';

declare const React: typeof import('react');
const { createElement: h, useMemo, useState } = React;
const rounded = (value: number, digits: number) => Number(value.toPrecision(digits)).toString();

export function SurfaceEquation({ coefficients, model, symbol }: { coefficients: number[]; model: keyof typeof terms; symbol: string }) {
    return h('p', { className: 'bm-equation' },
        h('span', null, symbol + ' = ' + rounded(coefficients[0]!, symbol === 'n' ? 7 : 5)),
        coefficients.slice(1).map((value, i) => h('span', { key: terms[model][i + 1] },
            (value < 0 ? ' − ' : ' + ') + rounded(Math.abs(value), 4) + ' ' + terms[model][i + 1])));
}

export function SurfaceView({ c, t, rows, geometry, nm, setNm }: {
    c: Palette; t: typeof en; rows: SurfaceRow[]; geometry: Geometry; nm: number; setNm: (value: number) => void;
}) {
    const w = t.batchMeasurements;
    const [fieldId, setField] = useState('photometry');
    const [phase, setPhase] = useState(180), [method, setMethod] = useState<Method>('idw');
    const [three, setThree] = useState(false), [contours, setContours] = useState(true), [markers, setMarkers] = useState(true);
    const fields = useMemo(() => surfaceFields(rows, { thickness: w.filmThickness, nm: t.units.nm, front: w.coatedFace, back: w.backFace, average: w.average }), [rows, w, t]);
    const field = fields.find(candidate => candidate.id === fieldId) ?? fields[0]!;
    const symbol = field.quantity ? symbols[field.quantity] : field.constant ?? 'd';
    const spectral = field.quantity || field.constant;
    const samples = useMemo(() => surfacePoints(rows, field, nm, phase), [rows, field, nm, phase]);
    const fitted = useMemo(() => fitSurface(samples.points, method), [samples, method]);
    const error = samples.ambiguous ? 'phaseSpan' : samples.outsideFitRange ? 'outsideFitRange' : fitted.error;
    const triangles = useMemo(() => !error && fitted.predict ? mesh(fitted.hull, fitted.predict) : [], [error, fitted]);
    const display = (label: string, ...children: React.ReactNode[]) => h(SettingRow, { c, label }, ...children);
    return h('div', { className: 'bm-surface' },
        h('aside', { className: 'bm-surface-settings' },
            display(w.quantity, h(SelectField, { c, width: '100%', title: w.quantity, options: fields, value: field.id, onChange: setField })),
            spectral && display(w.wavelength, h(NumInput, { c, value: nm, title: w.wavelength, positive: true, width: 80, onChange: value => setNm(Number(value)) }), t.units.nm),
            field.quantity === 'DEL' && display(w.phase, h(NumInput, { c, value: phase, title: w.phase, step: 15, width: 80, onChange: value => setPhase(Number(value)) }), '°'),
            display(w.method, h(SelectField, { c, width: '100%', title: w.method, value: method,
                options: (['idw', 'plane', 'radial', 'quadratic'] as const).map(id => ({ id, label: w[id] })),
                onChange: id => setMethod(id as Method) })),
            display(w.plot, h(ChoiceGroup, { c, activeId: three ? '3d' : '2d', onSelect: id => setThree(id === '3d'),
                items: [{ id: '2d', label: w.heatmap }, { id: '3d', label: w.surface3d }] })),
            h('div', { className: 'bm-surface-options' },
                h('label', null, h('input', { type: 'checkbox', checked: contours, onChange: event => setContours(event.target.checked) }), w.contours),
                h('label', null, h('input', { type: 'checkbox', checked: markers, onChange: event => setMarkers(event.target.checked) }), w.points)),
            h('p', { className: 'bm-sample-count bm-dim' }, w.sampleCount(samples.points.length, samples.count)),
            !error && fitted.coefficients && method !== 'idw' && h('div', { className: 'bm-surface-fit' },
                h(SurfaceEquation, { coefficients: fitted.coefficients, model: method, symbol }),
                h('p', { className: 'bm-dim' }, symbol + (field.unit ? ' (' + field.unit + ')' : '') + ' · x, y (' + t.units.mm + ')'),
                h('dl', { className: 'bm-fit-residual' },
                    h('dt', null, w.rms), h('dd', { title: String(fitted.rms) }, rounded(fitted.rms, 3) + ' ' + field.unit)),
                fitted.coefficients.length === samples.points.length && h('p', { className: 'bm-dim' }, w.exact)),
            h('p', { className: 'bm-hull-note bm-dim' }, w.hull)),
        h('section', { className: 'bm-plot' },
            h('div', { className: 'bm-pane-header' }, field.label + (spectral ? ' · ' + nm + ' ' + t.units.nm : '')),
            error ? h('div', { className: 'bm-empty', role: 'status' }, w[error])
                : h(SurfacePlot, { c, geometry, points: samples.points, triangles, contours, markers, three,
                    distanceUnit: t.units.mm, unit: field.unit || symbol, label: three ? w.rotate : w.heatmap }),
            three && !error && h('div', { className: 'bm-pane-header bm-dim' }, w.rotate)));
}
