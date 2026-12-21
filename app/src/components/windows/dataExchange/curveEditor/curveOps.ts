/**
 * Operations on whole curves of a curve editor table: resampling every column
 * onto an even step, and smoothing selected values.
 *
 * Both work in the units the table is typed in. Resampling is the Fit
 * dialogs' own (measuredSampling.js, shape-preserving PCHIP), with Δ
 * interpolated as an unwrapped angle as its fit does (measuredEllipsometry/
 * fitModel.js). Smoothing is Savitzky-Golay (utils/math/savitzkyGolay.js).
 * A pulse's spectral phase, in radians, is unwrapped in both when it is written
 * wrapped into one turn (utils/math/unwrapPhase.js); resampled, it is kept
 * unwrapped, as Pulse Analysis reads it.
 */
import { sampleMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { savitzkyGolayProblem, smoothSavitzkyGolay } from '../../../../utils/math/savitzkyGolay.js';
import { sampleDeltaCurve, unwrappedDegrees } from '../measuredEllipsometry/fitModel.js';
import { unwrappedPhase } from '../../../../utils/math/unwrapPhase.js';
import { X_KEY, columnIndex, columnSeries, setCells, tidy } from './curveTable.ts';
import type { Cell } from '../../../ui/grid/gridModel.ts';
import type { CellEdit, Table } from './curveTable.ts';
type Series = { x: number[]; y: number[]; rows: number[] };

// Every row of a table is an array of its own, and a table of tens of millions
// of rows takes gigabytes before it can be drawn. A million rows is a 0.01 nm
// grid over 200-10000 nm, finer than any spectrophotometer reads.
export const MAX_RESAMPLED_ROWS = 1000000;

// An interpolated or smoothed value holds no more than the points it came
// from, and six significant digits is more than a spectrophotometer reports
// (0.001 %T at 100 %T), so a resampled -1.4974030769230768 dB shows as -1.4974.
const reading = (value: number) => Number(value.toPrecision(6));

// A column's complete rows in ascending wavelength.
function sortedSeries(table: Table, index: number): Series {
    const series = columnSeries(table, index);
    const order = series.x.map((_, at) => at).sort((a, b) => series.x[a]! - series.x[b]!);
    return {
        x: order.map(at => series.x[at]!),
        y: order.map(at => series.y[at]!),
        rows: order.map(at => series.rows[at]!),
    };
}

const samplePhaseCurve = (curve: { x: number[]; y: number[] }, options: { mode: string; stepNm: number; rangeMin: number; rangeMax: number }) => sampleMeasuredCurve({ ...curve, y: unwrappedPhase(curve.y) }, options);
const SAMPLERS: Record<string, typeof samplePhaseCurve> = { DEL: sampleDeltaCurve, PHI: samplePhaseCurve };

// Grid points are whole multiples of the step, so a 1 nm grid lands on whole
// nanometres whatever wavelength the first point was typed at.
const firstMultiple = (value: number, step: number) => Math.ceil(value / step - 1e-9);
const lastMultiple = (value: number, step: number) => Math.floor(value / step + 1e-9);

/**
 * What resampling onto `step` would make: the grid's rows, and why it cannot
 * run, or null. 'step' is a step that is not above zero, 'points' a table
 * with no column of two points, 'rows' a grid of more than MAX_RESAMPLED_ROWS.
 */
export function resamplePlan(table: Table, step: number) {
    if (!(Number.isFinite(step) && step > 0)) return { problem: 'step' };
    const series = table.columns.map((_, index) => sortedSeries(table, index)).filter(s => s.x.length >= 2);
    if (!series.length) return { problem: 'points' };
    const first = firstMultiple(Math.min(...series.map(s => s.x[0]!)), step);
    const last = lastMultiple(Math.max(...series.map(s => s.x[s.x.length - 1]!)), step);
    const rowCount = last - first + 1;
    const problem = rowCount > MAX_RESAMPLED_ROWS ? 'rows' : (rowCount < 1 ? 'points' : null);
    return { problem, first, rowCount };
}

// Compare the finished samples, including blank cells (NaN). A matching
// wavelength grid alone does not mean the values stayed the same.
function sameSamples(previous: number[][], next: number[][]) {
    return previous.length === next.length && previous.every((row, i) => {
        const other = next[i]!;
        return row.length === other.length && row.every((value, j) => Object.is(value, other[j]));
    });
}

/** The table resampled onto `step`, every column on one grid; see resamplePlan. */
export function resampleTable(table: Table, step: number) {
    const plan = resamplePlan(table, step);
    if (plan.problem) return { table, problem: plan.problem };
    const first = plan.first!;
    const rows = Array.from({ length: plan.rowCount! }, (_, index) => {
        const row = new Array(table.columns.length + 1).fill(NaN);
        row[0] = tidy((first + index) * step);
        return row;
    });
    table.columns.forEach((column, index) => {
        const series = sortedSeries(table, index);
        if (series.x.length < 2) return;
        const sample = SAMPLERS[column.quantity] || sampleMeasuredCurve;
        const sampled = sample({ x: series.x, y: series.y }, {
            mode: 'uniform', stepNm: step,
            rangeMin: firstMultiple(series.x[0]!, step) * step,
            rangeMax: series.x[series.x.length - 1]!,
        });
        sampled.lambdas.forEach((lambda: number, at: number) => {
            const row = rows[Math.round(lambda / step) - first];
            if (row) row[index + 1] = reading(sampled.targets[at]!);
        });
    });
    return { table: sameSamples(table.rows, rows) ? table : { ...table, rows }, problem: null };
}

// Δ and a spectral phase are smoothed as unwrapped angles, and each point put
// back on the turn it was written on, so a run crossing a full turn is not
// pulled through the half turn.
const UNWRAP: Record<string, (values: number[]) => number[]> = { DEL: unwrappedDegrees, PHI: unwrappedPhase };

function smoothedValues(series: Series, quantity: string, window: number, order: number): number[] {
    if (!UNWRAP[quantity]) return smoothSavitzkyGolay(series.x, series.y, window, order)!;
    const unwrapped = UNWRAP[quantity]!(series.y);
    const smoothed = smoothSavitzkyGolay(series.x, unwrapped, window, order)!;
    return smoothed.map((value: number, at: number) => value - (unwrapped[at]! - series.y[at]!));
}

// The selected rows of each value column. One cell on its own stands for its
// whole column, there being nothing to smooth in a single point.
function smoothingRows(table: Table, cells: Cell[]) {
    const byColumn = new Map<string, Set<number>>();
    const whole = cells.length === 1;
    for (const { rowIdx, colKey } of cells) {
        if (colKey === X_KEY) continue;
        if (!byColumn.has(colKey)) byColumn.set(colKey, new Set());
        byColumn.get(colKey)!.add(rowIdx);
    }
    if (whole) for (const rows of byColumn.values()) table.rows.forEach((_, rowIdx) => rows.add(rowIdx));
    return byColumn;
}

// The points of each value column that smoothing these cells fits, in
// ascending wavelength, with the column's key and position.
function smoothingSeries(table: Table, cells: Cell[]) {
    return [...smoothingRows(table, cells)].map(([colKey, rowSet]) => {
        const index = columnIndex(colKey) - 1;
        const all = sortedSeries(table, index);
        const keep = all.rows.map(rowIdx => rowSet.has(rowIdx));
        const kept = (list: number[]) => list.filter((_, at) => keep[at]);
        return { colKey, index, series: { x: kept(all.x), y: kept(all.y), rows: kept(all.rows) } };
    });
}

// The Smooth panel asks for the points on each side of a value, which any whole
// number answers; a Savitzky-Golay window is centred, so it holds 2n + 1.
export const smoothingWindow = (side: number) => 2 * side + 1;
export const smoothingSide = (window: number) => (window - 1) / 2;

/**
 * Why smoothing these cells would change nothing, or null: 'window' or
 * 'order' as savitzkyGolayProblem has them, or 'points' when no value column
 * holds as many selected values as one fit takes. A column that is too short
 * beside one that is long enough is left as it is (smoothCells).
 */
export function smoothingProblem(table: Table, cells: Cell[], { window, order }: { window: number; order: number }) {
    const settings = savitzkyGolayProblem(Infinity, window, order);
    if (settings) return settings;
    const fits = smoothingSeries(table, cells).some(({ series }) => series.x.length >= window);
    return fits ? null : 'points';
}

/**
 * The selected values smoothed, each column fitted along its own wavelengths.
 * `problem` names the first reason a column was left as it was; see
 * savitzkyGolayProblem.
 */
export function smoothCells(table: Table, cells: Cell[], { window, order }: { window: number; order: number }) {
    let problem = null;
    const edits: CellEdit[] = [];
    for (const { colKey, index, series } of smoothingSeries(table, cells)) {
        const reason = savitzkyGolayProblem(series.x.length, window, order);
        if (reason) { problem = problem || reason; continue; }
        const values = smoothedValues(series, table.columns[index]!.quantity, window, order);
        series.rows.forEach((rowIdx, at) => edits.push({ rowIdx, colKey, value: reading(values[at]!) }));
    }
    return { table: setCells(table, edits), problem };
}
