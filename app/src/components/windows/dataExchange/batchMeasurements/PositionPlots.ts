import { CharacterizationChart } from '../nkCharacterization/charts.js';
import type { SurfaceRow } from './surfaceSamples.js';
import { ChoiceGroup, ToggleButton, ActionButton } from '../../analysis/chrome/controls.js';
import { SpectrumChart } from '../../analysis/opticalEvaluation/SpectrumChart.js';
import { EllipsometryChart } from '../../analysis/ellipsometryEvaluation/EllipsometryChart.js';
import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { dimensions, families, label, number, pairLabel, slots, type Family, type Geometry, type Row, type XY } from './model.js';
import { usePlateViewport, type plateFrame } from './plateViewport.js';

declare const React: typeof import('react');
const { createElement: h, useState } = React;
type Shared = { c: Palette; t: typeof en };
type MapProps = Shared & {
    geometry: Geometry; rows: Row[]; selected: SurfaceRow | undefined; armed: boolean;
    choose: (id: string) => void; place: (id: string, xy: XY) => boolean;
    resize: (geometry: Geometry) => boolean;
    arm: () => void; clear: () => void;
};

type Frame = ReturnType<typeof plateFrame>;
function PlateBorder({ c, t, geometry, frame }: Shared & { geometry: Geometry; frame: Frame }) {
    const [width, height] = dimensions(geometry);
    const { x, y, scale } = frame;
    const title = h('title', null, t.batchMeasurements.resizeSubstrate);
    if (geometry.shape === 'circle') {
        const circle = { cx: x(0), cy: y(0), r: width * scale / 2 };
        return h(React.Fragment, null, h('circle', { ...circle, fill: c.panel, stroke: c.textDim }),
            h('circle', { ...circle, fill: 'none', className: 'bm-edge', 'data-edge': 'radius' }, title));
    }
    const left = x(-width / 2), right = x(width / 2), top = y(height / 2), bottom = y(-height / 2);
    return h(React.Fragment, null,
        h('rect', { x: left, y: top, width: right - left, height: bottom - top, fill: c.panel, stroke: c.textDim }),
        h('line', { x1: left, x2: left, y1: top, y2: bottom, className: 'bm-edge', 'data-edge': 'x-' }, title),
        h('line', { x1: right, x2: right, y1: top, y2: bottom, className: 'bm-edge', 'data-edge': 'x+' }, title),
        h('line', { x1: left, x2: right, y1: top, y2: top, className: 'bm-edge', 'data-edge': 'y+' }, title),
        h('line', { x1: left, x2: right, y1: bottom, y2: bottom, className: 'bm-edge', 'data-edge': 'y-' }, title));
}
function tickFractions(span: number, spacing: number) {
    if (span >= spacing * 4) return [-0.5, -0.25, 0, 0.25, 0.5];
    if (span >= spacing * 2) return [-0.5, 0, 0.5];
    return span >= spacing ? [-0.5, 0.5] : [0];
}

function PlateGrid({ c, t, geometry, frame }: Shared & { geometry: Geometry; frame: Frame }) {
    const [width, height] = dimensions(geometry);
    const { x, y } = frame;
    const stroke = c.textDim;
    const labelLength = Math.max(number(-width / 2, 2).length, number(-width / 4, 2).length);
    const xTicks = tickFractions(width * frame.scale, labelLength * 7 + 4);
    const yTicks = tickFractions(height * frame.scale, 15);
    return h('g', { pointerEvents: 'none' },
        h('line', { x1: x(-width / 2), x2: x(width / 2), y1: y(0), y2: y(0), stroke, strokeDasharray: '3 3' }),
        h('line', { x1: x(0), x2: x(0), y1: y(-height / 2), y2: y(height / 2), stroke, strokeDasharray: '3 3' }),
        ...xTicks.map(v => h('text', { key: 'x' + v, x: x(v * width), y: y(-height / 2) + 14, textAnchor: 'middle', fill: c.textDim }, number(v * width, 2))),
        ...yTicks.map(v => h('text', { key: 'y' + v, x: x(-width / 2) - 6, y: y(v * height) + 4, textAnchor: 'end', fill: c.textDim }, number(v * height, 2))),
        h('text', { x: x(0), y: y(-height / 2) + 27, textAnchor: 'middle', fill: c.text }, 'x (' + t.units.mm + ')'),
        h('text', { x: x(-width / 2), y: y(height / 2) - 8, fill: c.text }, 'y (' + t.units.mm + ')'));
}

function Markers({ rows, selected, frame, c, choose, ghost }: Pick<MapProps, 'rows' | 'selected' | 'c' | 'choose'> & {
    ghost: ReturnType<typeof usePlateViewport>['ghost']; frame: Frame;
}) {
    const { x, y } = frame;
    return rows.filter(row => row.xy).sort((a, b) => Number(a.id === selected?.id) - Number(b.id === selected?.id)).map(row => {
        const [px, py] = ghost?.id === row.id ? ghost.xy : row.xy!;
        const active = selected?.id === row.id;
        return h('g', { key: row.id, transform: 'translate(' + x(px) + ' ' + y(py) + ')',
            'data-position': row.id, tabIndex: 0, role: 'button', 'aria-label': label(row),
            onKeyDown: (event: React.KeyboardEvent) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(row.id); }
            } },
        h('title', null, label(row)),
        h('circle', { r: 10, fill: 'transparent' }),
        h('circle', { r: 11, className: 'bm-marker-focus', stroke: c.accent, fill: 'none', pointerEvents: 'none' }),
        active && h('circle', { r: 8, stroke: c.text, fill: 'none' }),
        h('circle', { r: 4, fill: c.accent }),
        h('text', { x: 8, y: -6, fill: c.text, stroke: c.panel, strokeWidth: 2, paintOrder: 'stroke' }, label(row)));
    });
}

function Plate(props: MapProps) {
    const { c, t, selected, armed, arm, clear } = props;
    const { ghost, handlers, frame, outline, zoom, reset, container } = usePlateViewport(props);
    const w = t.batchMeasurements;
    const [width, height] = dimensions(outline);
    const size = outline.shape === 'circle' ? '⌀ ' + number(width) : number(width) + ' × ' + number(height);
    return h('section', { className: 'bm-plot' },
        h('div', { className: 'bm-pane-header' }, w.substrate + ' · ' + size + ' ' + t.units.mm,
            h('div', { className: 'bm-sheet-actions' },
                h(ActionButton, { c, label: '−', title: w.zoomOut, onClick: () => zoom(1 / 1.4) }),
                h(ActionButton, { c, label: '+', title: w.zoomIn, onClick: () => zoom(1.4) }),
                h(ActionButton, { c, label: w.fitView, onClick: reset }))),
        h('div', { className: 'bm-plate-area', ref: container },
            h('svg', { className: 'bm-plate', viewBox: frame.viewBox, 'aria-label': w.substrate,
                style: { cursor: armed ? 'crosshair' : undefined }, ...handlers },
                h(PlateBorder, { c, t, geometry: outline, frame }),
                h(PlateGrid, { c, t, geometry: outline, frame }), h(Markers, { ...props, ghost, frame }))),
        h('div', { className: 'bm-pane-header' }, h('span', { className: 'bm-dim' }, w.coatedFace),
            h('div', { className: 'bm-sheet-actions' },
                h(ToggleButton, { c, active: armed, label: armed ? w.clickSubstrate : w.place, disabled: !selected, onClick: arm }),
                h(ActionButton, { c, label: w.clearLocation, disabled: !selected?.xy, onClick: clear }))));
}

function PreviewChart({ c, t, row, family }: Shared & { row: Row; family: Family }) {
    const curves = slots(row, family).map(curve => ({ ...curve, ...measuredCurveData(curve), visible: true }))
        .filter(curve => curve.x.length);
    if (!curves.length) return h('div', { className: 'bm-empty' }, t.batchMeasurements.noPreview);
    if (family === 'ellipsometry') return h(EllipsometryChart, {
        c, data: null, xLabel: 'λ (' + t.units.nm + ')', spectral: true, names: t.legendNames,
        overlays: curves.map(curve => ({ ...curve, aoi: curve.aoi ?? 0, psi: curve.quantity === 'PSI' })),
        show: { psi: !!row.curves.PSI, delta: !!row.curves.DEL },
    });
    const min = Math.min(...curves.map(curve => curve.x[0]!));
    const max = Math.max(...curves.map(curve => curve.x.at(-1)!));
    return h(SpectrumChart, { c, data: null, designId: row.id, showCurves: {}, showTargets: false,
        onCreateTarget: () => {}, onEditTarget: () => {}, onDeleteTarget: () => {},
        lamRange: { min, max: max > min ? max : min + 1 }, targets: [],
        yRange: { auto: false, min: 0, max: 100 }, yScale: 'percent', spectralUnit: 'nm',
        overlays: curves, spectralTitles: t.spectralAxis, curveLabels: t.opticalEval.curveLabels, legendNames: t.legendNames });
}

function Preview({ c, t, row }: Shared & { row: SurfaceRow | undefined }) {
    const [view, setView] = useState('spectrum');
    const [preferred, setPreferred] = useState<Family>('photometry');
    const photo = !!(row?.curves.T || row?.curves.R);
    const ellips = !!(row?.curves.PSI || row?.curves.DEL);
    const family = photo && ellips ? preferred : ellips ? 'ellipsometry' : 'photometry';
    const fit = row?.fits[family]?.fit;
    const spectrum = t.batchMeasurements.spectrum;
    const title = row ? (fit ? label(row) : spectrum + ' · ' + label(row)) : spectrum;
    return h('section', { className: 'bm-plot' },
        h('div', { className: 'bm-pane-header bm-preview-header' },
            title,
            photo && ellips && h(ChoiceGroup, { c, activeId: family, onSelect: id => setPreferred(id as Family),
                items: families.map(id => ({ id, label: pairLabel(id) })) }),
            fit && h(ChoiceGroup, { c, activeId: view, onSelect: setView,
                items: [{ id: 'spectrum', label: spectrum }, { id: 'constants', label: t.nkCharacterization.viewConstants }] })),
        h('div', { className: 'bm-chart' }, fit && view === 'constants'
            ? h(CharacterizationChart, { c, fit, lambdaAxis: t.spectralAxis.lambdaShort })
            : row ? h(PreviewChart, { c, t, row, family })
            : h('div', { className: 'bm-empty' }, t.batchMeasurements.noPreview)));
}

export function PositionPlots(props: MapProps) {
    return h('div', { className: 'bm-plots' }, h(Plate, props), h(Preview, { c: props.c, t: props.t, row: props.selected }));
}
