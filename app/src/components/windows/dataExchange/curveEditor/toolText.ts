/**
 * What the curve editor's tool panels say: which cells a tool will act on, a
 * preview of what it will write, why it cannot run yet, and the count its
 * button names. Each function returns
 *
 *   { title, preview, problem, run, ready }
 *
 *   title    the sentence over the panel, naming the cells
 *   preview  what the tool will write, or null
 *   problem  { text, tone } or null; tone 'hint' for a number not typed yet,
 *            'error' for one the tool cannot use
 *   run      the button's label
 *   ready    false while the button would do nothing
 *
 * Each takes `ce` (t.curveEditor), `labels` (editorLabels.js), the table and
 * the selected cells in table order (editorActions.js selectedOf) with the
 * tool's numbers as its panel holds them.
 */
import { changeProblem, changedValue, fillProblem, fillSeries } from './cellOps.js';
import { MAX_RESAMPLED_ROWS, resamplePlan, smoothingProblem } from './curveOps.js';
import { X_KEY, cellText, columnIndex, columnKeys, tidy } from './curveTable.js';
import type en from '../../../../constants/locales/en.js';
import type { Table } from './curveTable.js';
import type { Cell } from '../../../ui/grid/gridModel.js';
import type { editorLabels } from './editorLabels.js';

type Words = typeof en.curveEditor;
type Labels = ReturnType<typeof editorLabels>;
type Fill = { mode: string; value: number | null; first: number | null; step: number | null; last: number | null };
type Change = { mode: string; percent: number | null; a: number | null; b: number | null };
type FillOptions = { mode: string; a: number | null; b?: number | null };
type Problem = { text: string | undefined; tone: 'hint' | 'error' };

/** The fill tool's numbers as cellOps.js fillCells takes them. */
export function fillOptions(fill: Fill) {
    if (fill.mode === 'constant') return { mode: fill.mode, a: fill.value };
    return { mode: fill.mode, a: fill.first, b: fill.mode === 'step' ? fill.step : fill.last };
}

/** The change tool's numbers as cellOps.js changeCells takes them. */
export function changeOptions(change: Change) {
    if (change.mode === 'percent') return { mode: 'percent', a: change.percent };
    return { mode: 'linear', a: change.a, b: change.b };
}

// The numbers each fill takes, so that a field left empty reads as a hint and
// not as a number the fill cannot use: an empty log step is not yet wrong.
const FILL_NUMBERS: Record<string, Array<'a' | 'b'>> = { constant: ['a'], step: ['a', 'b'], log: ['a', 'b'], wavenumber: ['a', 'b'] };
const fillIncomplete = (options: FillOptions) => FILL_NUMBERS[options.mode]!.some(key => options[key] == null);

// The keys of the columns the cells lie in, in table order.
function coveredKeys(table: Table, cells: Cell[]) {
    const keys = new Set(cells.map(cell => cell.colKey));
    return columnKeys(table).filter(key => keys.has(key));
}

const namesOf = (labels: Labels, keys: string[]) => keys.map(labels.columnTitle).join(', ');

/**
 * Values as a short line: all of them up to four, else the first three, an
 * ellipsis and the last, 400, 410, 420 … 450.
 */
export function seriesText(values: number[]) {
    const texts = values.map(cellText);
    if (texts.length <= 4) return texts.join(', ');
    return `${texts.slice(0, 3).join(', ')} … ${texts[texts.length - 1]}`;
}

function waiting(title: string | null, run: string, problem: Problem | null = null) {
    return { title, preview: null, problem, run, ready: false };
}

/** The Fill panel. The preview is what the first selected column will hold. */
export function fillText(ce: Words, labels: Labels, table: Table, cells: Cell[], fill: Fill) {
    const text = ce.panels.fill;
    const run = text.run(cells.length);
    if (!cells.length) return waiting(ce.panels.selectFirst, run);
    const keys = coveredKeys(table, cells);
    const title = text.title(cells.length, namesOf(labels, keys));
    const options = fillOptions(fill);
    if (fillIncomplete(options)) return waiting(title, run, { text: ce.fillProblems.number, tone: 'hint' });
    const problem = fillProblem(options as Parameters<typeof fillProblem>[0]);
    const descriptions: Partial<Record<NonNullable<ReturnType<typeof fillProblem>>, string>> = ce.fillProblems;
    if (problem) return waiting(title, run, { text: descriptions[problem], tone: 'error' });
    const count = cells.filter(cell => cell.colKey === keys[0]).length;
    return { title, preview: seriesText(fillSeries(options as Parameters<typeof fillSeries>[0], count)), problem: null, run, ready: true };
}

/** The Change panel. Empty cells stay empty, so it counts the numbers; the preview is the first one changed. */
export function changeText(ce: Words, labels: Labels, table: Table, cells: Cell[], change: Change) {
    const text = ce.panels.change;
    const numberAt = (cell: Cell) => table.rows[cell.rowIdx]?.[columnIndex(cell.colKey)];
    const valued = cells.filter(cell => Number.isFinite(numberAt(cell)));
    const run = text.run(valued.length);
    if (!cells.length) return waiting(ce.panels.selectFirst, run);
    if (!valued.length) return waiting(text.noValues, run);
    const title = text.title(valued.length, namesOf(labels, coveredKeys(table, cells)));
    const options = changeOptions(change);
    if (changeProblem(options as Parameters<typeof changeProblem>[0])) return waiting(title, run, { text: ce.changeProblem, tone: 'hint' });
    const first = numberAt(valued[0]!);
    const preview = text.preview(cellText(first!), cellText(changedValue(options as Parameters<typeof changedValue>[0], first!)));
    return { title, preview, problem: null, run, ready: true };
}

// What the Smooth panel says it smooths: one cell stands for its whole
// column, and the wavelength column is never smoothed (curveOps.js).
function smoothTitle(text: Words['panels']['smooth'], labels: Labels, table: Table, cells: Cell[]) {
    const values = cells.filter(cell => cell.colKey !== X_KEY);
    if (cells.length === 1) return text.whole(labels.columnTitle(values[0]!.colKey));
    const rows = values.map(cell => cell.rowIdx + 1);
    return text.title(namesOf(labels, coveredKeys(table, values)), Math.min(...rows), Math.max(...rows));
}

/** The Smooth panel. */
export function smoothText(ce: Words, labels: Labels, table: Table, cells: Cell[], smooth: { window: number; order: number }) {
    const text = ce.panels.smooth;
    if (!cells.length) return waiting(ce.panels.selectFirst, text.run);
    if (cells.every(cell => cell.colKey === X_KEY)) return waiting(text.wavelength, text.run);
    const title = smoothTitle(text, labels, table, cells);
    const problem = smoothingProblem(table, cells, smooth);
    if (!problem) return { title, preview: null, problem: null, run: text.run, ready: true };
    const reason = problem === 'points' ? text.tooFew(smooth.window) : ce.smoothProblems[problem as keyof Words['smoothProblems']];
    return waiting(title, text.run, { text: reason, tone: 'error' });
}

function resampleProblemText(ce: Words, problem: keyof Words['resampleProblems']) {
    return problem === 'rows' ? ce.resampleProblems.rows(MAX_RESAMPLED_ROWS) : ce.resampleProblems[problem];
}

/**
 * The Resample panel: the grid `step` makes, in the wavelength column's unit.
 * It acts on every column, so it takes no cells and has no title.
 */
export function resampleText(ce: Words, labels: Labels, table: Table, step: number) {
    const text = ce.panels.resample;
    const plan = resamplePlan(table, step);
    if (plan.problem) return waiting(null, text.idle, { text: resampleProblemText(ce, plan.problem as keyof Words['resampleProblems']), tone: 'error' });
    const first = cellText(tidy(plan.first! * step));
    const last = cellText(tidy((plan.first! + plan.rowCount! - 1) * step));
    const preview = text.plan(first, last, labels.xUnit(table.xUnit), plan.rowCount!);
    return { title: null, preview, problem: null, run: text.run(plan.rowCount!), ready: true };
}
