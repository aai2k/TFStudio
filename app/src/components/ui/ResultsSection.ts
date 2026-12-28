import type { CSSProperties, Dispatch, ReactNode, SetStateAction } from 'react';
import { useExportAvailability } from './useExportMenuState.js';
import { spacerRow, useSteadyColumns, useVirtualRows, virtualBody } from './virtualRows.js';
import { RetainedView } from './RetainedView.js';

declare const React: typeof import('react');

type Colors = { border: string; bg: string; field: string; text: string; textDim: string; panel: string };
type SectionProps = { label: ReactNode; count?: number; pending?: boolean; countLabel?: (count: number | undefined) => ReactNode; summary?: ReactNode; open: boolean; setOpen: Dispatch<SetStateAction<boolean>>; c: Omit<Colors, 'panel'>; actions?: ReactNode; children?: ReactNode; tour?: string };
export type ResultsColumn<Row, Key extends keyof Row = keyof Row> = {
    [ColumnKey in Key]-?: {
        key: ColumnKey;
        label: string;
        align?: CSSProperties['textAlign'];
        color?: string;
        fmt?: (value: Row[ColumnKey], row: Row) => ReactNode;
        scale?: number;
        title?: string;
        csv?: string;
    };
}[Key];
type GridProps<Row> = { columns?: ResultsColumn<Row>[] | null; rows?: Row[] | null; c: Colors; height?: number; fill?: boolean };

const { createElement: h } = React;

// A temporary gap between answers is different from a completed, empty result.
// Keep the header and export controls separate from the retained table.
export const PendingResultCount = React.createContext<number | null>(null);

/**
 * Collapsible strip below the plot, so every analysis window opens its numbers
 * and its editors through the same header. The caller owns the open state and
 * supplies the body, which is mounted only while the section is open.
 *
 * A window can stack more than one: the tolerance windows put their per-layer
 * editor in a strip of its own above the results, because a table with one row
 * per interface needs the window's full width and cannot live in a popover.
 *
 *   label       section name, already localized
 *   count       number of rows behind the plot
 *   countLabel  count => string
 *   summary     text after the label, instead of count / countLabel
 *   actions     controls shown at the right-hand end of the header; they sit
 *               beside the toggle rather than inside it, since a button cannot
 *               be nested in a button
 */
export function ResultsSection({ label, count, countLabel, summary, open, setOpen, c, actions, children, tour, pending = false }: SectionProps) {
    const settled = React.useRef(count);
    React.useLayoutEffect(() => {
        if (!pending) settled.current = count;
    }, [count, pending]);
    const shown = pending && !count ? settled.current ?? count : count;
    const detail = summary != null ? summary : countLabel?.(shown);
    // A completed preview can be read while optimizing, but cannot be copied as a final result.
    const { enabled: canCopy } = useExportAvailability(!pending);
    const pendingCount = canCopy ? null : shown ?? 0;
    return h('section', {
        'aria-busy': pending || undefined,
        style: { flexShrink: 0, borderTop: `1px solid ${c.border}`, backgroundColor: c.bg },
    },
        h('div', {
            style: {
                display: 'flex', alignItems: 'center', backgroundColor: c.field,
                paddingRight: actions ? 8 : 0,
            },
        },
            h('button', {
                onClick: () => setOpen(current => !current),
                'data-tour': tour,
                'aria-expanded': open,
                style: {
                    flex: 1, minWidth: 0, height: 30,
                    display: 'flex', alignItems: 'center', gap: 6,
                    padding: '0 12px', border: 'none', backgroundColor: 'transparent',
                    color: c.text, cursor: 'pointer', outline: 'none', textAlign: 'left',
                    fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 11,
                },
            },
                h('svg', { width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none' },
                    h('path', {
                        d: open ? 'M2 3.5l3 3 3-3' : 'M3.5 2l3 3-3 3',
                        stroke: 'currentColor', strokeWidth: 1.3,
                        strokeLinecap: 'round', strokeLinejoin: 'round',
                    })),
                h('span', { style: { fontWeight: 400 } }, label),
                detail != null && h('span', { style: { color: c.textDim } }, '·'),
                detail != null && h('span', { style: { color: c.textDim } }, detail),
            ),
            h(PendingResultCount.Provider, { value: pendingCount }, actions),
        ),
        open && h(PendingResultCount.Provider, { value: pendingCount },
            h(RetainedView, { pending: pending && !count }, children)),
    );
}

// Every results row is this tall, so only the rows in view need drawing.
export const RESULT_ROW_HEIGHT = 18;

/**
 * Scrolling table for a `ResultsSection` body. Only the rows in view are drawn
 * (virtualRows.js), so a table of a fine sweep opens as quickly as a short one.
 *
 *   columns  [{ key, label, align?, color?, fmt?, scale?, title? }] - `fmt`
 *            formats for display only; `csvFromRows` writes the value, times
 *            `scale` when given, the factor `fmt` shows it at (100 for percent,
 *            10⁶ for ppm); `title`, what the column holds, shows over its
 *            heading and every value in it
 *   rows     plain objects keyed by column.key
 */
export function ResultsGrid<Row>({ columns, rows, c, height = 185, fill = false }: GridProps<Row>) {
    const cols = (columns || []).map((col, index): ResultsColumn<Row> => ({
        align: index === 0 ? 'left' : 'right',
        ...col,
    }));
    const data = rows || [];
    const pendingCount = React.useContext(PendingResultCount);
    const count = data.length || pendingCount || 0;
    const view = useVirtualRows(count, RESULT_ROW_HEIGHT);
    const widths = useSteadyColumns(cols.map(col => col.label));
    const thBase: CSSProperties = {
        padding: '3px 8px', fontWeight: 600, fontSize: 11,
        borderBottom: `1px solid ${c.border}`,
        position: 'sticky', top: 0, backgroundColor: c.panel,
        userSelect: 'none', whiteSpace: 'nowrap',
    };
    const tdBase: CSSProperties = {
        padding: '2px 8px', fontSize: 11,
        fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
    };
    const cell = <Key extends keyof Row>(col: ResultsColumn<Row, Key>, row: Row): ReactNode => {
        const value = row[col.key];
        if (col.fmt) return col.fmt(value, row);
        return value == null ? '' : String(value);
    };
    const body = data.length === 0 ? spacerRow('pending', count, RESULT_ROW_HEIGHT, cols.length)
        : virtualBody(data, view, RESULT_ROW_HEIGHT, cols.length, (row: Row, index: number) => h('tr', {
        key: index,
        style: {
            height: RESULT_ROW_HEIGHT,
            backgroundColor: index % 2 === 0 ? 'transparent' : c.panel + '55',
        },
    }, cols.map((col, columnIndex) => h('td', {
        key: columnIndex, title: col.title,
        style: { ...tdBase, textAlign: col.align, color: c.text },
    }, widths.fit(columnIndex, cell(col, row))))));
    // `fill` is for a window whose table is the point rather than a footnote to
    // a plot: it takes the space left over instead of a fixed strip.
    return h('div', {
        ref: view.paneRef, onScroll: view.onScroll,
        style: fill
            ? { flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'auto', backgroundColor: c.bg }
            : { height, overflowY: 'auto', overflowX: 'auto', backgroundColor: c.bg, flexShrink: 0 },
    },
        h('table', { style: { width: '100%', borderCollapse: 'collapse', tableLayout: 'auto', fontSize: 11 } },
            widths.colgroup(),
            h('thead', null,
                h('tr', null, cols.map((col, index) => h('th', {
                    key: index, title: col.title,
                    style: { ...thBase, textAlign: col.align, color: col.color || c.textDim },
                }, col.label))),
            ),
            h('tbody', { className: 'tf-copyable', inert: pendingCount !== null }, body),
        ),
    );
}

/**
 * One row per sample, each value at full precision in the unit its heading
 * names: the value as it is, or times the column's `scale` when it has one, so
 * a column of fractions of 1 shown in percent is written in percent. Commas
 * inside text become semicolons, in the headings as in the cells, so "d, nm"
 * is written "d; nm" and every heading stays one field.
 */
export function csvFromRows<Row>(columns: ResultsColumn<Row>[] | null | undefined, rows: Row[] | null | undefined) {
    const cols = columns || [];
    if (!cols.length) return '';
    const header = cols.map(col => String(col.csv || col.label || col.key).replace(/,/g, ';')).join(',');
    const lines = (rows || []).map(row => cols.map(col => {
        const value = row[col.key];
        if (value == null) return '';
        if (typeof value === 'number') return col.scale ? value * col.scale : value;
        return String(value).replace(/,/g, ';');
    }).join(','));
    return [header, ...lines].join('\n');
}
