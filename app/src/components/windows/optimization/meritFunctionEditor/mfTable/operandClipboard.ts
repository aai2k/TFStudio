/**
 * Whole operand rows on the clipboard: one tab-separated line per operand,
 * holding its type, band, angle, polarization, flag, target and weight, in the
 * order the table shows them. A colour row holds its quantity and its
 * illuminant and observer in place of the band, as its Color and ILL-OBS cells
 * copy them: x, then D65 · 2°. A DEL row adds a ninth field, the sign of Δ it
 * reads, so a pasted copy scores as its source does; a DEL line without it,
 * typed or copied from elsewhere, pastes as a new DEL row. Ctrl+C on selected
 * rows writes them and Ctrl+V reads them back as new operands; a line without
 * the flag, as earlier releases wrote, still reads.
 *
 * The text cannot hold everything a row does: the end of a sloped target, the
 * row a math row reads, a comment's text, an integral's source and detector,
 * the comparison of a TT or STR row. So the rows themselves are kept beside the
 * text they were copied as, and while the clipboard still holds that text a
 * paste gives them back whole. Text from anywhere else is read field by field.
 *
 * `environments` is the table's (tableEnvironments.js), null on a design with
 * one environment. A row scored in one environment names it by an id only its
 * own design gives meaning to, so a pasted row keeps its environment only in
 * the design it was copied from, and only while that design still has it;
 * anywhere else it is scored in every environment.
 */
import {
    GENERATED_ONLY_OPERAND_TYPES, OPERAND_POLS, OPERAND_TYPES,
    flagStepNm, isBandGridRow, isColor, isFractionalUnit, isValidMeritWeight, makeOperand, takesStepFlag,
} from '../../../../../utils/physics/optimizer.js';
import { COLOR_QUANTITIES } from '../../../../../utils/physics/colorimetry.js';
import { parseCellGrid } from '../../../../ui/grid/gridModel.js';
import { ILLUMINANT_OBSERVER_PAIRS, illuminantObserverLabel } from './colorRows.js';
import { parseNumberStrict } from '../../../../../utils/misc/numberParsing.ts';
import { textClipboard } from '../../../../../utils/misc/textClipboard.js';
import { rowInEnvironment } from '../../../../../utils/environments/environments.js';
import type { TableEnvironments } from './tableEnvironments.js';
import type { TableOperand } from './selectionModel.js';

type Row = TableOperand & { target?: number | null; flag?: number | null; deltaConvention?: string; color?: string; lambdaStart?: number; lambdaEnd?: number; aoi?: number; pol?: string; weight?: number; env?: string | null; illuminant?: string; observer?: number; refId?: string | null; refId1?: string | null; refId2?: string | null };
type Copy = { text: string; rows: Row[]; designId: string | number | null };
type Environments = TableEnvironments | null;

const DELTA_CONVENTIONS = ['azzam', 'reversed'];
const REF_KEYS = ['refId', 'refId1', 'refId2'] as const;

// The rows behind the text the last row copy wrote, that text, and the design
// they were copied from when it has environments.
let lastCopy: Copy | null = null;

// Moves the decimal point by `places` in decimal rather than by a binary
// multiply or divide, so a target of 0.333 writes as 33.3 percent and reads
// back as exactly 0.333.
function shiftDecimal(value: number, places: number) {
    const [mantissa, exponent = '0'] = String(value).split('e');
    return Number(`${mantissa}e${Number(exponent) + places}`);
}

/**
 * Whether the clipboard holds operand rows, as Ctrl+C on rows writes them:
 * every line has the eight row fields, the seven without the flag, or the
 * nine of a DEL row with its sign, and opens with a type code. Anything else
 * is a grid of cell values.
 */
export function looksLikeOperandRows(grid: string[][]) {
    const rowLength = (line: string[]) => line.length === 7 || line.length === 8
        || (line.length === 9 && DELTA_CONVENTIONS.includes(line[8]!));
    return grid.length > 0 && grid.every(line => rowLength(line) && OPERAND_TYPES.includes(line[0]!));
}

// The two fields after a row's type: its band, or a colour row's quantity and
// its illuminant and observer.
const bandFields = (op: Row) => (isColor(op.type) ? [op.color, illuminantObserverLabel(op)] : [op.lambdaStart, op.lambdaEnd]);

export function serializeOperandsTsv(operands: Row[], selectedIds: Set<string>) {
    return operands.filter(op => selectedIds.has(op.id)).map(op => {
        const target = op.target ?? 0;
        const targetText = String(isFractionalUnit(op.type) ? shiftDecimal(target, 2) : target);
        const flagText = Number.isFinite(op.flag) ? op.flag : '';
        const sign = op.type === 'DEL' && op.deltaConvention ? [op.deltaConvention] : [];
        return [op.type, ...bandFields(op), op.aoi, op.pol, flagText, targetText, op.weight, ...sign].join('\t');
    }).join('\n');
}

const orDefault = (value: number, fallback: number) => (isFinite(value) ? value : fallback);

// The flag of a pasted line, for a type that takes one and a Step it reads:
// 1 to 4, a negative step in nm, or 0 on a band row.
function flagField(type: string, text: string | undefined) {
    const flag = parseNumberStrict(text ?? '');
    const valid = flagStepNm(flag) != null || (flag === 0 && isBandGridRow(type));
    return valid && takesStepFlag({ type } as Parameters<typeof takesStepFlag>[0]) ? { flag } : {};
}

// The fields of a line, by name: in table order with the flag, or the seven
// an earlier release wrote.
function lineFields(line: string) {
    const parts = line.split('\t');
    const [type, startText, endText, aoiText, pol] = parts;
    const [flagText, targetText, weightText] = parts.length >= 8 ? parts.slice(5, 8) : ['', parts[5], parts[6]];
    return { type, startText, endText, aoiText, pol, flagText, targetText, weightText, signText: parts[8] };
}

// The quantity and the illuminant and observer a pasted colour line holds in
// place of a band, when they name a Color list entry and a pair; a row given
// neither reads Y under D65 · 2°, as a new colour row does.
function colorFields(type: string, startText = '', endText = '') {
    if (!isColor(type)) return {};
    const color = startText.trim();
    const pair = ILLUMINANT_OBSERVER_PAIRS.find(entry => entry.label.toLowerCase() === endText.trim().toLowerCase());
    return {
        ...(COLOR_QUANTITIES.includes(color) ? { color } : {}),
        ...(pair ? { illuminant: pair.illuminant, observer: pair.observer } : {}),
    };
}

// The sign of Δ a pasted DEL line was copied with, when it carries one.
function deltaConventionField(type: string, text: string | undefined) {
    return type === 'DEL' && DELTA_CONVENTIONS.includes(text!) ? { deltaConvention: text } : {};
}

function operandFromLine(line: string) {
    const { type, startText, endText, aoiText, pol, flagText, targetText, weightText, signText } = lineFields(line);
    // A generated row carries data the clipboard does not: a measured block
    // is its sampled curve. Retyping it would paste an unrelated operand
    // built from the block's range and its target of zero, so skip it.
    if (GENERATED_ONLY_OPERAND_TYPES.includes(type!)) return null;
    const safeType = OPERAND_TYPES.includes(type!) ? type! : 'RAV';
    const target = parseNumberStrict(targetText!);
    const weight = parseNumberStrict(weightText!);
    return {
        type: safeType,
        lambdaStart: orDefault(parseNumberStrict(startText!), 400),
        lambdaEnd: orDefault(parseNumberStrict(endText!), 700),
        aoi: orDefault(parseNumberStrict(aoiText!), 0),
        pol: OPERAND_POLS.includes(pol!) ? pol : 'avg',
        target: isFinite(target) ? (isFractionalUnit(safeType) ? shiftDecimal(target, -2) : target) : 0,
        weight: isValidMeritWeight(weight) ? weight : 1,
        ...flagField(safeType, flagText),
        ...deltaConventionField(safeType, signText),
        ...colorFields(safeType, startText, endText),
    };
}

export function parseOperandsTsv(text: string) {
    return text.replace(/\s+$/, '').split(/\r?\n/)
        .filter(line => line.trim())
        .map(operandFromLine)
        .filter(Boolean);
}

// A copied row as the design it is pasted into scores it: in its own
// environment when that design is the one it was copied from (`copiedFrom`)
// and still has that environment, otherwise in every environment.
function inPastedDesign(row: Row, copiedFrom: string | number | null, environments: Environments) {
    const sameDesign = !!environments && copiedFrom != null && environments.designId === copiedFrom;
    const kept = sameDesign && environments.list.some(entry => entry.value === row.env);
    return kept ? row : rowInEnvironment(row);
}

// The copied rows as new rows: each with a new id, and a math row that read a
// row copied with it reads that row's copy. A row it read that was not copied
// with it is still read where it is. Generated rows are left out, as the text
// path leaves them out.
function pastedRows({ rows, designId }: Copy, environments: Environments) {
    const kept = rows.filter(op => !GENERATED_ONLY_OPERAND_TYPES.includes(op.type));
    const newIds = new Map(kept.map(op => [op.id, makeOperand().id]));
    return kept.map(op => {
        const row = inPastedDesign({ ...structuredClone(op), id: newIds.get(op.id)! }, designId, environments);
        for (const key of REF_KEYS) if (newIds.has(row[key]!)) row[key] = newIds.get(row[key]!);
        return row;
    });
}

const sameText = (a: string, b: string) => a.replace(/\r\n/g, '\n').trimEnd() === b.replace(/\r\n/g, '\n').trimEnd();

/**
 * The rows a paste of `text` into a table of `environments` adds: the copied
 * rows themselves, whole, while the clipboard holds the text they were copied
 * as; otherwise the rows the text describes, as from a spreadsheet.
 */
export function operandsFromClipboard(text: string, environments: Environments = null) {
    if (lastCopy && sameText(text, lastCopy.text)) return pastedRows(lastCopy, environments);
    return parseOperandsTsv(text);
}

export async function copySelectedOperands(operands: Row[], selectedIds: Set<string>, environments: Environments = null) {
    const clipboard = textClipboard();
    if (!clipboard) return false;
    const text = serializeOperandsTsv(operands, selectedIds);
    const copy = {
        text, rows: structuredClone(operands.filter(op => selectedIds.has(op.id))),
        designId: environments?.designId ?? null,
    };
    try {
        await clipboard.writeText(text);
        lastCopy = copy;
        return true;
    } catch {
        return false;
    }
}

export type RowPaste = {
    onAdd: (items: ReturnType<typeof operandsFromClipboard>, atIndex: number) => void;
    environments?: Environments;
    rowsAreCurrent: () => boolean;
};

export function pasteOperands(ctx: RowPaste, atIndex: number, { requireRows = false } = {}) {
    textClipboard()?.readText().then(text => {
        if (!ctx.rowsAreCurrent()) return;
        if (requireRows && !looksLikeOperandRows(parseCellGrid(text))) return;
        const items = operandsFromClipboard(text, ctx.environments);
        if (items.length) ctx.onAdd(items, atIndex);
    }).catch(() => {});
}
