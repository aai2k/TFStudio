import { ChoiceGroup, NumInput, SelectField } from '../../analysis/chrome/controls.js';
import { SettingRow } from '../../analysis/chrome/popover.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { fitSurface, mesh, surfaceFields, surfacePoints, terms, type Method, type SurfaceRow } from './surfaceModel.js';
import { SurfacePlot } from './SurfacePlot.js';
import type { Geometry } from './model.js';

declare const React: typeof import('react');
const { createElement: h, useMemo, useState } = React;
const rounded = (v: number) => Number(v.toPrecision(6)).toString();

function equation(coefficients: number[], model: keyof typeof terms, symbol: string) {
    const tail = coefficients.slice(1).map((value, i) => (value < 0 ? ' − ' : ' + ') + rounded(Math.abs(value)) + ' ' + terms[model][i + 1]);
    return symbol + ' = ' + rounded(coefficients[0]!) + tail.join('');
}

export function SurfaceView({ c, t, rows, geometry, reference }: {
    c: Palette; t: typeof en; rows: SurfaceRow[]; geometry: Geometry; reference: number;
}) {
    const w = t.batchMeasurements;
    const [fieldId, setField] = useState('photometry'), [nm, setNm] = useState(reference);
    const [phase, setPhase] = useState(180), [method, setMethod] = useState<Method>('idw');
    const [three, setThree] = useState(false), [contours, setContours] = useState(true), [markers, setMarkers] = useState(true);
    const fields = useMemo(() => surfaceFields(rows, { thickness: w.filmThickness, nm: t.units.nm, front: w.coatedFace, back: w.backFace, average: w.average }), [rows, w, t]);
    const field = fields.find(candidate => candidate.id === fieldId) ?? fields[0]!;
    const samples = useMemo(() => surfacePoints(rows, field, nm, phase), [rows, field, nm, phase]);
    const fitted = useMemo(() => fitSurface(samples.points, method), [samples, method]);
    const error = samples.ambiguous ? 'phaseSpan' : fitted.error;
    const triangles = useMemo(() => !error && fitted.predict ? mesh(fitted.hull, fitted.predict) : [], [error, fitted]);
    const display = (label: string, ...children: React.ReactNode[]) => h(SettingRow, { c, label }, ...children);
    return h('div', { className: 'bm-surface' },
        h('aside', { className: 'bm-surface-settings' },
            display(w.quantity, h(SelectField, { c, width: '100%', title: w.quantity, options: fields, value: field.id, onChange: setField })),
            field.quantity && display(w.wavelength, h(NumInput, { c, value: nm, title: w.wavelength, positive: true, width: 80, onChange: value => setNm(Number(value)) }), t.units.nm),
            field.quantity === 'DEL' && display(w.phase, h(NumInput, { c, value: phase, title: w.phase, step: 15, width: 80, onChange: value => setPhase(Number(value)) }), '°'),
            display(w.method, h(SelectField, { c, width: '100%', title: w.method, value: method,
                options: (['idw', 'plane', 'radial', 'quadratic'] as const).map(id => ({ id, label: w[id] })),
                onChange: id => setMethod(id as Method) })),
            display(w.plot, h(ChoiceGroup, { c, activeId: three ? '3d' : '2d', onSelect: id => setThree(id === '3d'),
                items: [{ id: '2d', label: w.heatmap }, { id: '3d', label: w.surface3d }] })),
            h('div', { className: 'bm-surface-options' },
                h('label', null, h('input', { type: 'checkbox', checked: contours, onChange: event => setContours(event.target.checked) }), w.contours),
                h('label', null, h('input', { type: 'checkbox', checked: markers, onChange: event => setMarkers(event.target.checked) }), w.points)),
            h('p', { className: 'bm-dim' }, w.sampleCount(samples.points.length, samples.count)),
            !error && fitted.coefficients && method !== 'idw' && h(React.Fragment, null,
                h('p', { className: 'bm-equation' }, equation(fitted.coefficients, method, field.quantity ?? 'd')),
                h('p', null, 'x, y (' + t.units.mm + ') · ' + field.unit),
                h('p', null, w.rms + ' ' + rounded(fitted.rms) + ' ' + field.unit),
                fitted.coefficients.length === samples.points.length && h('p', { className: 'bm-dim' }, w.exact)),
            h('p', { className: 'bm-dim' }, w.hull)),
        h('section', { className: 'bm-plot' },
            h('div', { className: 'bm-pane-header' }, field.label + (field.quantity ? ' · ' + nm + ' ' + t.units.nm : '')),
            error ? h('div', { className: 'bm-empty', role: 'status' }, w[error])
                : h(SurfacePlot, { c, geometry, points: samples.points, triangles, contours, markers, three,
                    distanceUnit: t.units.mm, unit: field.unit, label: three ? w.rotate : w.heatmap }),
            three && !error && h('div', { className: 'bm-pane-header bm-dim' }, w.rotate)));
}
