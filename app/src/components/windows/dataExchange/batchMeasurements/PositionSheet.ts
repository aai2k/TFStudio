import { ActionButton } from '../../analysis/chrome/controls.js';
import { PopoverButton } from '../../analysis/chrome/popover.js';
import { CurvePicker } from '../nkCharacterization/CharacterizationControls.js';
import { requestTool } from '../../../../utils/misc/toolRequest.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { label, number, polarToXY, quantities, symbols, xyToPolar, type Position, type Quantity, type Row, type XY, type library } from './model.js';

declare const React: typeof import('react');
const { createElement: h, useState, useLayoutEffect, useRef, useId } = React;
type Shared = { c: Palette; t: typeof en };
type SheetProps = Shared & {
    rows: Row[]; selected: string; curveLists: ReturnType<typeof library>; polar: boolean;
    choose: (id: string) => void; changePolar: (polar: boolean) => void;
    assign: (row: Row, q: Quantity, id: string) => void; place: (id: string, xy: XY) => boolean;
    add: () => void; remove: () => void; arrange: () => void;
};

function CurveCell({ row, q, c, t, choose, assign, curveLists }: Pick<SheetProps, 'choose' | 'assign' | 'curveLists' | 'c' | 't'> & { row: Row; q: Quantity }) {
    const [open, setOpen] = useState(false);
    const button = useRef<HTMLButtonElement>(null);
    const curve = row.curves[q];
    const title = label(row) + ' · ' + symbols[q];
    return h('td', { className: 'bm-curve-cell' }, open
        ? h(CurvePicker, { c, nk: t.nkCharacterization, curves: curveLists.get(q) ?? [], quantity: q,
            value: curve?.id ?? '', onChange: id => assign(row, q, id),
            picker: { autoOpen: true, bare: true, onClose: reason => {
                setOpen(false);
                if (reason !== 'outside') requestAnimationFrame(() => button.current?.focus());
            } } })
        : h('button', { ref: button, type: 'button', title: curve?.name ?? title, 'aria-label': title,
            onClick: () => { choose(row.id); setOpen(true); } },
        h('span', null, curve?.name ?? '·'), h('span', { 'aria-hidden': true, className: 'bm-caret' }, '▾')));
}

type CoordinateProps = Pick<SheetProps, 'polar' | 'choose' | 'place' | 't'> & { row: Position };
type Draft = [string | null, string | null];

function commitCoordinates({ draft, values, row, polar, place, reset }: Pick<CoordinateProps, 'row' | 'polar' | 'place'> & {
    draft: Draft; values: XY | null; reset: () => void;
}) {
    if (draft.every(value => value === null)) return;
    const pair = draft.map((value, i) => value ?? String(values?.[i] ?? ''));
    if (pair.some(value => !value.trim())) { if (row.xy) reset(); return; }
    const coords = pair.map(Number) as XY;
    if (polar && coords[0] < 0) { reset(); return; }
    if (place(row.id, polar ? polarToXY(coords) : coords) || row.xy) reset();
}

function CoordinateCells({ row, polar, choose, place, t }: CoordinateProps) {
    const [draft, setDraft] = useState<Draft>([null, null]);
    const cancelled = useRef(false);
    useLayoutEffect(() => setDraft([null, null]), [row.xy, polar]);
    const values = row.xy && (polar ? xyToPolar(row.xy) : row.xy);
    const labels = polar ? ['r', 'θ'] : ['x', 'y'];
    function commit() {
        if (cancelled.current) { cancelled.current = false; return; }
        commitCoordinates({ draft, values, row, polar, place, reset: () => setDraft([null, null]) });
    }
    function key(event: React.KeyboardEvent<HTMLInputElement>) {
        if (event.key === 'Escape') {
            cancelled.current = true;
            event.stopPropagation();
            setDraft([null, null]);
            event.currentTarget.blur();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
        }
    }
    return labels.map((axis, index) => h('td', { key: axis, className: 'bm-coordinate' },
        h('input', { inputMode: 'decimal', 'aria-label': label(row) + ' · ' + axis,
            placeholder: index === 0 ? t.batchMeasurements.unplaced : '·',
            value: draft[index] ?? (values ? number(values[index]!, 6) : ''),
            onFocus: event => { choose(row.id); event.currentTarget.select(); },
            onChange: event => {
                const value = event.currentTarget.value;
                setDraft(previous => index === 0 ? [value, previous[1]] : [previous[0], value]);
            },
            onKeyDown: key, onBlur: commit })));
}

function SheetHeader({ t, polar, changePolar }: Pick<SheetProps, 't' | 'polar' | 'changePolar'>) {
    const words = t.batchMeasurements;
    const coord = polar ? ['r (' + t.units.mm + ')', 'θ (°)'] : ['x (' + t.units.mm + ')', 'y (' + t.units.mm + ')'];
    return h('thead', null,
        h('tr', null,
            h('th', { scope: 'col', rowSpan: 2 }, words.position),
            h('th', { scope: 'colgroup', colSpan: 2 }, h('span', { className: 'bm-coordinate-mode' },
                h('select', { value: polar ? 'polar' : 'cartesian', 'aria-label': words.coordinates,
                    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => changePolar(event.currentTarget.value === 'polar') },
                h('option', { value: 'cartesian' }, words.cartesian), h('option', { value: 'polar' }, words.polar)),
                h('span', { 'aria-hidden': true }, '▾'))),
            h('th', { scope: 'colgroup', colSpan: 4 }, words.measuredCurves)),
        h('tr', null, ...[...coord, ...quantities.map(q => symbols[q])].map(name => h('th', { key: name, scope: 'col' }, name))));
}

function SheetActions({ c, t, rows, add, remove, arrange }: Pick<SheetProps, 'c' | 't' | 'rows' | 'add' | 'remove' | 'arrange'>) {
    const words = t.batchMeasurements;
    return h('div', { className: 'bm-sheet-actions' },
        h(ActionButton, { c, label: words.add, onClick: add }),
        h(ActionButton, { c, label: words.remove, disabled: !rows.length, onClick: remove }),
        h(ActionButton, { c, label: words.arrange, disabled: !rows.length, onClick: arrange }),
        h(PopoverButton, { c, label: words.measuredData, width: 190 },
            h('div', { className: 'bm-data-actions' }, ...(['spectrum-exchange', 'measured-ellipsometry'] as const).map(id =>
                h('button', { key: id, type: 'button', onClick: () => requestTool(id) }, t.windowTitles[id])))));
}

export function PositionSheet(props: SheetProps) {
    const { t, rows, selected, choose } = props;
    const heading = useId();
    const area = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const scroller = area.current;
        const focused = scroller?.querySelector('tr[aria-selected="true"]');
        if (!focused || !scroller) return;
        const box = scroller.getBoundingClientRect(), row = focused.getBoundingClientRect();
        const top = box.top + (scroller.querySelector('thead')?.getBoundingClientRect().height ?? 0);
        if (row.top < top) scroller.scrollTop += row.top - top;
        else if (row.bottom > box.bottom) scroller.scrollTop += row.bottom - box.bottom;
    }, [selected]);
    return h('section', { className: 'bm-sheet', 'aria-labelledby': heading },
        h('div', { className: 'bm-pane-header' }, h('span', { id: heading }, t.batchMeasurements.positions + (rows.length ? ' · ' + rows.length : '')),
            h(SheetActions, props)),
        h('div', { ref: area, className: 'bm-sheet-scroll' },
            h('table', { 'aria-labelledby': heading },
                h('colgroup', null, ...Array.from({ length: 7 }, (_, i) => h('col', { key: i }))),
                h(SheetHeader, props),
                h('tbody', null, rows.map(row => h('tr', { key: row.id, 'aria-selected': row.id === selected, onClick: () => choose(row.id) },
                    h('td', null, h('button', { type: 'button', onClick: () => choose(row.id) }, label(row))),
                    h(CoordinateCells, { ...props, row }),
                    ...quantities.map(q => h(CurveCell, { ...props, key: q, row, q })))))),
            rows.length === 0 && h('div', { className: 'bm-empty' }, t.batchMeasurements.emptySheet)));
}
