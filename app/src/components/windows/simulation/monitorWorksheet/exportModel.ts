/**
 * The files the Monitor Worksheet exports: its table, and the signal curves its
 * chart draws, as delimited text.
 *
 * The output options are the Process Exporter's, cut to what fits a worksheet:
 *
 *   files        'table': one file for the whole run.
 *                'chip': one file per witness chip.
 *   header       'conditions': design, chip, monitor and chip glass on # lines,
 *                then the column names.
 *                'names': the column names only.
 *                'none': numbers only.
 *   delimiter    ',' | ';' | '\t' | ' '
 *   decimals     decimals of every measured value; layer and chip numbers stay
 *                whole and wavelengths are written as they are
 *   decimalMark  '.' | ','
 *
 * The # lines are English, as in the Process Exporter's files; the column
 * names are the window's own.
 */

import type { MonitorWorksheetRow, WorksheetDisplayRow } from './worksheetRows.ts';

interface WorksheetOutput {
    files: 'table' | 'chip';
    header: 'conditions' | 'names' | 'none';
    delimiter: ',' | ';' | '\t' | ' ';
    decimals: number;
    decimalMark: '.' | ',';
}

interface RunMeta {
    designName: string;
    char: string;
    theta: number;
    pol: string;
    chipGlass: string;
    witnessRatio: number;
}

type CellKind = 'text' | 'int' | 'exact' | 'value';
type CellValue = string | number | boolean | null;

interface ExportColumn<Row> {
    name: string;
    kind: CellKind;
    value: (row: Row) => CellValue;
}

interface ExportRequest<Row> {
    rows: readonly Row[];
    meta: RunMeta;
    output: WorksheetOutput;
}

export const WORKSHEET_OUTPUT: Readonly<WorksheetOutput> = Object.freeze({
    files: 'table', header: 'conditions', delimiter: ',', decimals: 5, decimalMark: '.',
});

const POLARIZATION: Readonly<Record<string, string>> = { avg: 'average', s: 's', p: 'p' };

/** The saved options over the defaults; a saved value of the wrong shape is ignored. */
export function outputFrom(saved: Partial<WorksheetOutput> | null | undefined): WorksheetOutput {
    const options = saved && typeof saved === 'object' ? saved : {};
    return { ...WORKSHEET_OUTPUT, ...options };
}

// ── Writing a table ──────────────────────────────────────────────────────────

function field(text: string, delimiter: string): string {
    if (!text.includes(delimiter) && !/["\r\n]/.test(text)) return text;
    return `"${text.replace(/"/g, '""')}"`;
}

// Twelve decimals, trailing zeroes trimmed: a wavelength as it was entered.
const exact = (value: number) => String(Number(value.toFixed(12)));

function cellText(value: CellValue, kind: CellKind, output: WorksheetOutput): string {
    if (value == null) return '';
    if (kind === 'text') return String(value);
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    const text = kind === 'int' ? String(Math.round(value))
        : kind === 'exact' ? exact(value)
        : value.toFixed(output.decimals);
    return output.decimalMark === ',' ? text.replace('.', ',') : text;
}

/** `columns` [{ name, kind, value(row) }], `rows` anything value() reads. */
function tableText<Row>(columns: readonly ExportColumn<Row>[], rows: readonly Row[], headerLines: readonly string[], output: WorksheetOutput): string {
    const d = output.delimiter;
    const lines = output.header === 'conditions' ? [...headerLines] : [];
    if (output.header !== 'none') lines.push(columns.map(column => field(column.name, d)).join(d));
    for (const row of rows) {
        lines.push(columns.map(column => field(cellText(column.value(row), column.kind, output), d)).join(d));
    }
    return lines.join('\r\n') + '\r\n';
}

// ── What the run was ─────────────────────────────────────────────────────────

const mark = (value: number, output: WorksheetOutput) => (output.decimalMark === ',' ? String(value).replace('.', ',') : String(value));

/**
 * The # lines of a file. `chip` is the chip the file holds, or null for the
 * whole run; a chip's file names its monitoring wavelength, which every layer
 * on a chip shares.
 */
function conditionLines(meta: RunMeta, output: WorksheetOutput, chip: number | null, lambda?: number): string[] {
    const lines = [`# ${meta.designName}${chip == null ? '' : `, witness chip ${chip}`}`];
    lines.push(`# Monitor: ${meta.char} at AOI ${mark(meta.theta, output)} deg, polarization ${POLARIZATION[meta.pol] || meta.pol}`);
    if (chip != null && lambda !== undefined && Number.isFinite(lambda)) lines.push(`# Monitoring wavelength: ${mark(lambda, output)} nm`);
    lines.push(`# Chip glass: ${meta.chipGlass}, witness ratio ${mark(meta.witnessRatio, output)}`);
    return lines;
}

// The design name as a file name: anything but letters, digits, dot and dash
// becomes '_', as in the table's own CSV name.
const fileBase = (name: string) => (name || 'design').replace(/[^\w.-]+/g, '_');

function chipsOf(rows: readonly { chip: number }[]): number[] {
    return [...new Set(rows.map(row => row.chip))].sort((a, b) => a - b);
}

/**
 * The files of one export: [{ filename, content }]. `rows` are what the
 * columns read; `name` names the file after the design. One table holds every
 * row; one file per chip holds that chip's rows, in run order.
 */
function filesOf<Row extends { chip: number; lambda: number }>({ columns, rows, meta, output, name }: ExportRequest<Row> & {
    columns: readonly ExportColumn<Row>[];
    name: string;
}) {
    const base = `${fileBase(meta.designName)}_${name}`;
    if (output.files !== 'chip') {
        return [{ filename: `${base}.csv`, content: tableText(columns, rows, conditionLines(meta, output, null), output) }];
    }
    return chipsOf(rows).map(chip => {
        const own = rows.filter(row => row.chip === chip);
        const header = conditionLines(meta, output, chip, own[0]?.lambda);
        return { filename: `${base}_chip-${chip}.csv`, content: tableText(columns, own, header, output) };
    });
}

// ── The two exports ──────────────────────────────────────────────────────────

type DisplayColumnKey = keyof WorksheetDisplayRow;

const TABLE_KINDS: Partial<Record<DisplayColumnKey, CellKind>> = {
    step: 'int', chip: 'int', material: 'text', lambda: 'exact', turningPoints: 'int',
};

/**
 * The worksheet table as the window shows it. `columns` are the window's
 * (tableModel.js worksheetColumns), `rows` its display rows (worksheetRows).
 */
export function tableFiles({ columns, rows, meta, output }: ExportRequest<WorksheetDisplayRow> & {
    columns: readonly { key: DisplayColumnKey; label: string }[];
}) {
    const written: ExportColumn<WorksheetDisplayRow>[] = columns.map(column => ({
        name: column.label, kind: TABLE_KINDS[column.key] || 'value', value: row => row[column.key],
    }));
    return filesOf({ columns: written, rows, meta, output, name: 'monitor_worksheet' });
}

/**
 * The signal curves the chart draws, as the monitor reads them: for every
 * layer, from the start of the layer to its cut, the thickness deposited in
 * the layer on the chip, the run position on the chart's axis and the signal.
 * The continuation past the cut, which the chart draws dashed, is a layer that
 * was never deposited and is left out.
 *
 * `rows` are the worksheet's own (buildMonitorWorksheet), with their curves.
 * `names` { step, chip, lambda, thickness, position, signal } are the column
 * names.
 */
interface CurvePoint {
    step: number;
    chip: number;
    lambda: number;
    thickness: number;
    position: number;
    signal: number;
}

export function curveFiles({ rows, names, meta, output }: ExportRequest<MonitorWorksheetRow> & {
    names: Readonly<Record<keyof CurvePoint, string>>;
}) {
    const points: CurvePoint[] = [];
    for (const row of rows) {
        if (!row.curve) continue;
        const { thickness, x, y } = row.curve;
        const at = (d: number, position: number, signal: number): CurvePoint => ({
            step: row.step, chip: row.chip, lambda: row.lambda, thickness: d, position, signal: signal * 100,
        });
        // The backend builds the three sample arrays together.
        for (const [k, d] of thickness.entries()) {
            if (!(d < row.thickness)) break;
            points.push(at(d, x[k]!, y[k]!));
        }
        points.push(at(row.thickness, row.xCut, row.signal));
    }
    const columns: ExportColumn<CurvePoint>[] = [
        { name: names.step, kind: 'int', value: p => p.step },
        { name: names.chip, kind: 'int', value: p => p.chip },
        { name: names.lambda, kind: 'exact', value: p => p.lambda },
        { name: names.thickness, kind: 'value', value: p => p.thickness },
        { name: names.position, kind: 'value', value: p => p.position },
        { name: names.signal, kind: 'value', value: p => p.signal },
    ];
    return filesOf({ columns, rows: points, meta, output, name: 'signal_curves' });
}
