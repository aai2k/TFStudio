declare const React: typeof import('react');
type Colors = { field: string; error: string; text: string; border: string; textDim: string };
type Row = { chip: number; step: number; onChip: number; lambda: number; poor: boolean; materialId: string };
type Locale = { monitorWorksheet: { onTime: string; colChip: string; colMaterial: string; colLambda: string; colSignal: string; colTurningPoints: string; colAmplitude: string; colSwingIn: string; colSwingOut: string; colCutoff: string; colTermination: string; colCrystal: string; colInitial: string } };
type Change = (step: number, value: number) => void;
import type { WorksheetDisplayRow } from './worksheetRows.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import { DebouncedInput } from '../../../ui/DebouncedInput.js';
import { parseNumber } from '../../../../utils/misc/numberParsing.ts';

const { createElement: h } = React;
const WorksheetInput = DebouncedInput as unknown as React.ComponentType<{ value: string; onChange: (value: string) => void; style: React.CSSProperties }>;

const fixed = (digits: number) => (value: number | 'Infinity' | null | undefined) => (value == null || !Number.isFinite(value) ? '—' : (value as number).toFixed(digits));

function cellInputStyle(c: Colors, width: number, invalid: boolean): React.CSSProperties {
    return {
        width, padding: '1px 4px', fontSize: 11, textAlign: 'right',
        fontVariantNumeric: 'tabular-nums',
        backgroundColor: c.field, color: invalid ? c.error : c.text,
        border: `1px solid ${invalid ? c.error : c.border}`, borderRadius: 3,
    };
}

// The chip a layer is monitored on. Its position on that chip follows from the
// assignment and is shown beside it.
function chipCell(c: Colors, onChip: Change) {
    return (_value: unknown, row: Row) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 3 } },
        h(WorksheetInput, {
            value: String(row.chip),
            onChange: (next: string) => onChip(row.step, parseNumber(next)),
            style: cellInputStyle(c, 34, false),
        }),
        h('span', { style: { color: c.textDim } }, `-${row.onChip}`),
    );
}

// The monitoring wavelength, flagged when the layer cannot be terminated on it
// closely enough.
function lambdaCell(c: Colors, onLambda: Change) {
    return (_value: unknown, row: Row) => h(WorksheetInput, {
        value: String(Math.round(row.lambda)),
        onChange: (next: string) => onLambda(row.step, parseNumber(next)),
        style: cellInputStyle(c, 52, row.poor),
    });
}

// A long material name is cut with an ellipsis rather than widening the
// column; the full name is on the cell's tooltip.
function materialSwatch(_c: Colors, matColorMap: Record<string, string>) {
    return (value: string, row: Row) => h('span', {
        title: value,
        style: { display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 },
    },
        h('span', {
            style: {
                width: 8, height: 8, borderRadius: 2, flexShrink: 0,
                background: matColorMap[row.materialId] || '#888',
            },
        }),
        h('span', {
            style: { maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        }, value),
    );
}

// The thickness a signal error of the monitor's own size leaves behind.
function terminationCell(c: Colors, t: Locale) {
    return (value: number | 'Infinity' | null | undefined, row: Row) => {
        if (value == null) return h('span', { style: { color: c.textDim } }, t.monitorWorksheet.onTime);
        const text = Number.isFinite(value) ? (value as number).toFixed(2) : '∞';
        return h('span', { style: { color: row.poor ? c.error : c.text } }, text);
    };
}

// The thickness the quartz monitor runs to, on every layer. The flagged
// layers are the ones the crystal has to carry; the rest are dimmed.
function crystalCell(c: Colors) {
    return (value: number | null | undefined, row: Row) => h('span', { style: { color: row.poor ? c.text : c.textDim } }, fixed(3)(value));
}

export function worksheetColumns({ t, c, matColorMap, onChip, onLambda }: { t: Locale; c: Colors; matColorMap: Record<string, string>; onChip: Change; onLambda: Change }): ResultsColumn<WorksheetDisplayRow>[] {
    const mw = t.monitorWorksheet;
    return [
        { key: 'step', label: '#', align: 'left' },
        { key: 'chip', label: mw.colChip, align: 'left', fmt: chipCell(c, onChip) },
        { key: 'material', label: mw.colMaterial, align: 'left', fmt: materialSwatch(c, matColorMap) },
        { key: 'lambda', label: mw.colLambda, fmt: lambdaCell(c, onLambda) },
        { key: 'signal', label: mw.colSignal, fmt: fixed(2) },
        { key: 'turningPoints', label: mw.colTurningPoints },
        { key: 'amplitude', label: mw.colAmplitude, fmt: fixed(2) },
        { key: 'swingIn', label: mw.colSwingIn, fmt: fixed(2) },
        { key: 'swingOut', label: mw.colSwingOut, fmt: fixed(2) },
        { key: 'cutoffRatio', label: mw.colCutoff, fmt: fixed(3) },
        { key: 'terminationErrNm', label: mw.colTermination, fmt: terminationCell(c, t) },
        { key: 'crystal', label: mw.colCrystal, fmt: crystalCell(c) },
        { key: 'initialLevel', label: mw.colInitial, fmt: fixed(2) },
    ];
}
