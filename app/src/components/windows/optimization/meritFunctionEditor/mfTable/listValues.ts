/**
 * The cells that hold a value out of a list: in the λ columns, in place of a
 * wavelength, a math row's references, a thickness or force row's comparison,
 * an integral's preset, a PPEF row's curve block, and a colour row's quantity
 * and its illuminant and observer; and on a design with
 * environments, the Env cell, the environment a row is scored in. For each,
 * the entries its list offers, the one the row holds, and the edit a pick
 * makes. The cells draw these (OperandCells.js); the clipboard copies a cell
 * as the name of the entry it holds and takes a pasted name as a pick
 * (cellClipboard.js).
 *
 * `table` is { operands, integralPresets, environments }: the rows a
 * reference or a curve block is picked from, the presets an integral can take,
 * and the environments a row can be scored in (tableEnvironments.js).
 */
import {
    isColor, isEllipsometricMeasuredCurve, isIntegral, isLinearThickness, isMath, isMathPairRef, isMeasuredCurve, isPPEF,
} from '../../../../../utils/physics/optimizer.js';
import { COLOR_QUANTITIES } from '../../../../../utils/physics/colorimetry.js';
import { takesEnvironment } from './operandViewModel.js';
import { ILLUMINANT_OBSERVER_PAIRS, illuminantObserverLabel } from './colorRows.js';

type ListOperand = { id?: string | number | null; type?: string | null; refId?: string | number | null; refId1?: string | number | null; refId2?: string | number | null; cmp?: unknown; presetKey?: unknown; curveName?: string | null; color?: unknown; illuminant?: unknown; observer?: unknown; env?: string | null; quantity?: string | null };
type ListTable = { operands: ListOperand[]; integralPresets: { key: string; label: string; char: string | undefined; sourceSpec: object; detectorSpec: object; band: number[] }[]; environments: { all: string; list: { value: string | null; label: string }[] } | null };
type Option = { value: unknown; label: string };
type List = { options: (op: ListOperand, colKey: string, table: ListTable) => Option[]; held: (op: ListOperand, colKey: string) => unknown; edit: (op: ListOperand, colKey: string, value: unknown, table: ListTable) => [string, unknown] | null };
type Kind = 'reference' | 'comparison' | 'integral' | 'curve' | 'color' | 'illuminantObserver' | 'environment';

// The ≤ / ≥ / = a thickness or force row carries in place of a wavelength: the
// total thickness in nm (TT) or the film force in N/m (STR) held against the
// row's target. The evaluation reads anything but ≤ or ≥ as =.
const COMPARISONS = [
    { value: 'le', label: '≤' },
    { value: 'ge', label: '≥' },
    { value: 'eq', label: '=' },
];

const INTEGRAL_TYPES: Record<string, string> = { T: 'TIW', R: 'RIW', A: 'AIW' };

// The field a math row's reference is kept in. A pair row reads its first row
// in λ Start and its second in λ End.
function referenceKey(op: ListOperand, colKey: string): 'refId' | 'refId1' | 'refId2' {
    if (!isMathPairRef(op.type)) return 'refId';
    return colKey === 'lambdaEnd' ? 'refId2' : 'refId1';
}

// Each list: the entries it offers, the value the row keeps for it, and the
// edit picking a value makes, as the [key, value] pair onEdit takes. A pick
// of null empties a reference or a curve block; an integral takes only a
// preset.
const LISTS: Record<Kind, List> = {
    // The table's other rows, by number and type, such as #4 TMN.
    reference: {
        options: (op, _colKey, { operands }) => operands.flatMap((row, index) => (
            row.id === op.id ? [] : [{ value: row.id, label: `#${index + 1} ${row.type}` }])),
        held: (op, colKey) => op[referenceKey(op, colKey)],
        edit: (op, colKey, refId) => ['_patch', { [referenceKey(op, colKey)]: refId }],
    },
    comparison: {
        options: () => COMPARISONS,
        held: op => (op.cmp === 'le' || op.cmp === 'ge' ? op.cmp : 'eq'),
        edit: (_op, _colKey, cmp) => ['cmp', cmp],
    },
    // A preset brings its channel, source, detector and band with it.
    integral: {
        options: (_op, _colKey, { integralPresets }) =>
            integralPresets.map(preset => ({ value: preset.key, label: preset.label })),
        held: op => op.presetKey,
        edit(op, _colKey, key, { integralPresets }) {
            const preset = integralPresets.find(item => item.key === key);
            if (!preset) return null;
            return ['_patch', {
                type: INTEGRAL_TYPES[preset.char!] || op.type,
                presetKey: preset.key,
                source: { ...preset.sourceSpec },
                detector: { ...preset.detectorSpec },
                lambdaStart: preset.band[0],
                lambdaEnd: preset.band[1],
            }];
        },
    },
    // The table's T, R and A curve blocks, by number and curve name.
    curve: {
        options: (_op, _colKey, { operands }) => operands.flatMap((row, index) => (
            isMeasuredCurve(row.type) && !isEllipsometricMeasuredCurve(row)
                ? [{ value: row.id, label: `#${index + 1} ${row.curveName || 'MCURVE'}` }]
                : [])),
        held: op => op.refId,
        edit: (_op, _colKey, refId) => ['_patch', { refId }],
    },
    // A colour row's quantity, by its id: the cell and its list show it in
    // symbols and the UI language (OperandCells.js), and it copies as the id,
    // which scripts name it by.
    color: {
        options: () => COLOR_QUANTITIES.map(quantity => ({ value: quantity, label: quantity })),
        held: op => op.color,
        edit: (_op, _colKey, color) => ['_patch', { color }],
    },
    // A colour row's illuminant and observer, as one pair: D65 · 2°.
    illuminantObserver: {
        options: () => ILLUMINANT_OBSERVER_PAIRS.map(pair => ({ value: pair.label, label: pair.label })),
        held: illuminantObserverLabel,
        edit(_op, _colKey, label) {
            const pair = ILLUMINANT_OBSERVER_PAIRS.find(item => item.label === label);
            return pair ? ['_patch', { illuminant: pair.illuminant, observer: pair.observer }] : null;
        },
    },
    // Every environment, the null entry, then each one by number and name.
    environment: {
        options: (_op, _colKey, { environments }) => [{ value: null, label: environments!.all }, ...environments!.list],
        held: op => op.env ?? null,
        edit: (_op, _colKey, env) => ['env', env],
    },
};

// The rows whose λ Start holds a value out of a list, and which list.
const LIST_IN_LAMBDA_START: [(type: string | null | undefined) => boolean, Kind][] = [
    [isMath, 'reference'], [isLinearThickness, 'comparison'], [isIntegral, 'integral'], [isPPEF, 'curve'],
    [isColor, 'color'],
];
const LIST_IN_LAMBDA_END: [(type: string | null | undefined) => boolean, Kind][] = [[isMathPairRef, 'reference'], [isColor, 'illuminantObserver']];
const LISTS_BY_COLUMN: Record<string, [(type: string | null | undefined) => boolean, Kind][]> = { lambdaStart: LIST_IN_LAMBDA_START, lambdaEnd: LIST_IN_LAMBDA_END };

/** Which list a cell picks from, or null for a cell that takes text. */
export function listKind(op: ListOperand, colKey: string) {
    if (colKey === 'env') return takesEnvironment(op) ? 'environment' : null;
    return LISTS_BY_COLUMN[colKey]?.find(([test]) => test(op.type))?.[1] ?? null;
}

/**
 * A list cell's list: its entries, [{ value, label }] in list order; the value
 * the row holds, or null when it holds none of them; and `gone`, set when the
 * row names an entry the list no longer has, such as a row since deleted.
 */
export function listOf(op: ListOperand, colKey: string, table: ListTable) {
    const list = LISTS[listKind(op, colKey)!];
    const options = list.options(op, colKey, table);
    const held = list.held(op, colKey);
    const found = options.some(option => option.value === held);
    return { options, value: found ? held : null, gone: !!held && !found };
}

/** The edit picking `value` makes, or null for a pick that changes nothing. */
export function listEdit(op: ListOperand, colKey: string, value: unknown, table: ListTable) {
    return LISTS[listKind(op, colKey)!].edit(op, colKey, value, table);
}

/** What a list cell copies: the name of the entry it holds, or nothing. */
export function listText(op: ListOperand, colKey: string, table: ListTable) {
    const { options, value } = listOf(op, colKey, table);
    return options.find(option => option.value === value)?.label ?? '';
}

/**
 * The edit a pasted name makes: a pick of the entry of that name, or null for
 * text that names no entry. A name is matched as written first, then
 * regardless of case, so x picks x and X picks X in the Color list.
 */
export function listPaste(op: ListOperand, colKey: string, text: string, table: ListTable) {
    const name = text.trim();
    const { options } = listOf(op, colKey, table);
    const entry = options.find(option => option.label === name)
        ?? options.find(option => option.label.toLowerCase() === name.toLowerCase());
    return entry ? listEdit(op, colKey, entry.value, table) : null;
}
