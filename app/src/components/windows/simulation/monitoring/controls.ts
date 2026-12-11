import type { ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import { NumberField } from '../../../ui/numberField.js';
import { dialogField } from '../../analysis/chrome/dialogControls.js';

declare const React: typeof import('react');
const { createElement: h } = React;

export function NumberControl({ label, value, onChange, c, min = 0, max, step = 0.1, integer, width = 88, size = 12, compact = false }: {
    label: string; value: number; onChange: (value: number) => void; c: Palette;
    min?: number; max?: number; step?: number; integer?: boolean; width?: number; size?: number; compact?: boolean;
}) {
    const style = dialogField(c, width, size);
    if (compact) {
        style.height = 21;
        style.padding = '2px 6px';
    }
    return h(NumberField, { c, value, min, max, step, integer, title: label, spin: true, style,
        onChange: n => { if (n !== null) onChange(n); } });
}

type SetupRow = { key: string | number; cells: ReactNode[]; selected?: boolean; onClick?: () => void };
export function SetupTable({ headers, rows }: { headers: string[]; rows: SetupRow[] }) {
    return h('div', { className: 'monitor-sim-table' },
        h('table', null,
            h('thead', null, h('tr', null, headers.map((label, index) => h('th', { key: index, scope: 'col' }, label)))),
            h('tbody', null, rows.map(row => h('tr', { key: row.key, 'data-selected': row.selected, onClick: row.onClick },
                row.cells.map((cell, index) => h('td', { key: index }, cell)))))));
}

export function LayerTabs({ count, index, label, onSelect }: { count: number; index: number; label: string; onSelect: (index: number) => void }) {
    return h('div', { className: 'monitor-sim-layer-tabs', role: 'group', 'aria-label': label },
        Array.from({ length: count }, (_, i) => h('button', {
            key: i, type: 'button', 'aria-pressed': index === count - i - 1, onClick: () => onSelect(count - i - 1),
        }, i === 0 ? `${label} 1` : String(i + 1))));
}
