import { ChoiceGroup, ToggleButton, ActionButton } from '../../analysis/chrome/controls.js';
import { SpectrumChart } from '../../analysis/opticalEvaluation/SpectrumChart.js';
import { EllipsometryChart } from '../../analysis/ellipsometryEvaluation/EllipsometryChart.js';
import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { dimensions, label, number, pairLabel, slots, type Family, type Geometry, type Row, type XY } from './model.js';

declare const React: typeof import('react');
const { createElement: h, useRef, useState } = React;
type Shared = { c: Palette; t: typeof en };
type MapProps = Shared & {
    geometry: Geometry; rows: Row[]; selected: Row | undefined; armed: boolean;
    choose: (id: string) => void; place: (id: string, xy: XY) => boolean;
    arm: () => void; clear: () => void;
};

function projection(geometry: Geometry) {
    const [width, height] = dimensions(geometry);
    const scale = Math.min(300 / width, 160 / height);
    return { width, height, scale, x: (value: number) => 190 + scale * value, y: (value: number) => 103 - scale * value };
}

function PlateGrid({ c, t, geometry }: Shared & { geometry: Geometry }) {
    const g = projection(geometry), { width, height, scale, x, y } = g;
    const stroke = c.textDim;
    const border = geometry.shape === 'circle'
        ? h('circle', { cx: x(0), cy: y(0), r: width * scale / 2, fill: c.panel, stroke })
        : h('rect', { x: x(-width / 2), y: y(height / 2), width: width * scale, height: height * scale, fill: c.panel, stroke });
    const ticks = [-0.5, -0.25, 0, 0.25, 0.5];
    return h(React.Fragment, null, border,
        h('line', { x1: x(-width / 2), x2: x(width / 2), y1: y(0), y2: y(0), stroke, strokeDasharray: '3 3' }),
        h('line', { x1: x(0), x2: x(0), y1: y(-height / 2), y2: y(height / 2), stroke, strokeDasharray: '3 3' }),
        ...ticks.map(v => h('text', { key: 'x' + v, x: x(v * width), y: y(-height / 2) + 14, textAnchor: 'middle', fill: c.textDim }, number(v * width, 2))),
        ...ticks.map(v => h('text', { key: 'y' + v, x: x(-width / 2) - 6, y: y(v * height) + 4, textAnchor: 'end', fill: c.textDim }, number(v * height, 2))),
        h('text', { x: x(0), y: y(-height / 2) + 27, textAnchor: 'middle', fill: c.text }, 'x (' + t.units.mm + ')'),
        h('text', { x: x(-width / 2), y: y(height / 2) - 8, fill: c.text }, 'y (' + t.units.mm + ')'));
}

type Drag = { id: string; client: XY };
function usePlateGestures({ geometry, selected, armed, choose, place }: MapProps) {
    const svg = useRef<SVGSVGElement>(null), drag = useRef<Drag | null>(null);
    const [ghost, setGhost] = useState<{ id: string; xy: XY } | null>(null);
    function coordinates(event: React.PointerEvent<SVGSVGElement>): XY {
        const matrix = svg.current?.getScreenCTM();
        const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix?.inverse());
        const { scale } = projection(geometry);
        return [Math.round((p.x - 190) / scale * 10) / 10, Math.round((103 - p.y) / scale * 10) / 10];
    }
    function down(event: React.PointerEvent<SVGSVGElement>) {
        if (event.button !== 0) return;
        const id = (event.target as SVGElement).closest<SVGGElement>('[data-position]')?.dataset.position;
        if (armed && selected) { place(selected.id, coordinates(event)); return; }
        if (!id) return;
        drag.current = { id, client: [event.clientX, event.clientY] };
        event.currentTarget.setPointerCapture(event.pointerId);
    }
    function moved(event: React.PointerEvent<SVGSVGElement>, start: Drag) {
        return Math.hypot(event.clientX - start.client[0], event.clientY - start.client[1]) >= 4;
    }
    function move(event: React.PointerEvent<SVGSVGElement>) {
        if (drag.current && moved(event, drag.current)) setGhost({ id: drag.current.id, xy: coordinates(event) });
    }
    function clear() { drag.current = null; setGhost(null); }
    function up(event: React.PointerEvent<SVGSVGElement>) {
        const start = drag.current;
        clear();
        if (!start) return;
        if (moved(event, start)) place(start.id, coordinates(event));
        else choose(start.id);
    }
    return { ghost, handlers: { ref: svg, onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: clear } };
}

function Markers({ rows, selected, geometry, c, choose, ghost }: Pick<MapProps, 'rows' | 'selected' | 'geometry' | 'c' | 'choose'> & {
    ghost: ReturnType<typeof usePlateGestures>['ghost'];
}) {
    const { x, y } = projection(geometry);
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
        active && h('circle', { r: 8, stroke: c.text, fill: 'none' }),
        h('circle', { r: 4, fill: c.accent }),
        h('text', { x: 8, y: -6, fill: c.text, stroke: c.panel, strokeWidth: 2, paintOrder: 'stroke' }, label(row)));
    });
}

function Plate(props: MapProps) {
    const { c, t, geometry, selected, armed, arm, clear } = props;
    const { ghost, handlers } = usePlateGestures(props);
    const w = t.batchMeasurements;
    const [width, height] = dimensions(geometry);
    const size = geometry.shape === 'circle' ? '⌀ ' + number(width) : number(width) + ' × ' + number(height);
    return h('section', { className: 'bm-plot' },
        h('div', { className: 'bm-pane-header' }, w.substrate + ' · ' + size + ' ' + t.units.mm),
        h('svg', { className: 'bm-plate', viewBox: '0 0 380 215', 'aria-label': w.substrate,
            style: { cursor: armed ? 'crosshair' : undefined }, ...handlers },
            h(PlateGrid, { c, t, geometry }), h(Markers, { ...props, ghost })),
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

function Preview({ c, t, row }: Shared & { row: Row | undefined }) {
    const [preferred, setPreferred] = useState<Family>('photometry');
    const photo = !!(row?.curves.T || row?.curves.R);
    const ellips = !!(row?.curves.PSI || row?.curves.DEL);
    const family = photo && ellips ? preferred : ellips ? 'ellipsometry' : 'photometry';
    return h('section', { className: 'bm-plot' },
        h('div', { className: 'bm-pane-header' }, t.batchMeasurements.spectrum + (row ? ' · ' + label(row) : ''),
            photo && ellips && h(ChoiceGroup, { c, activeId: family, onSelect: id => setPreferred(id as Family),
                items: (['photometry', 'ellipsometry'] as const).map(id => ({ id, label: pairLabel(id) })) })),
        h('div', { className: 'bm-chart' }, row ? h(PreviewChart, { c, t, row, family })
            : h('div', { className: 'bm-empty' }, t.batchMeasurements.noPreview)));
}

export function PositionPlots(props: MapProps) {
    return h('div', { className: 'bm-plots' }, h(Plate, props), h(Preview, { c: props.c, t: props.t, row: props.selected }));
}
