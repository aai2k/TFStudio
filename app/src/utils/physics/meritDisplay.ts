// The merit function as the Merit Function Editor shows it: each row's value and error, the
// band levels, and the total and optical merit. The values are worked out in Rust (the
// `meritDisplay` analysis); this file holds what the interface does with them.

import { extremumStepNm, bandFlagStepNm } from './optimizer/stepFlag.js';
import { takesStepFlag } from './optimizer/extremumGrid.js';
import { isMath, isBandGridRow } from './optimizer/operandModel.js';
import { withRowNotes } from './optimizer/rowNotes.js';
import type { SavedMeritOperand } from '../io/newDesign.js';
type Operand = SavedMeritOperand & { flag?: number | null };
type Display = { computed: ArrayLike<number | null>; errors: (string | null)[]; bandLevels: (number | null)[]; chromas?: (number | null)[]; shares?: (number | null)[] };

/**
 * A meritDisplay result as the backend sent it, its values again carrying the rows' errors,
 * band levels and hue rows' chromas (withRowNotes), so the share column and the band levels
 * read from them as from an evaluation in this window.
 */
export function receivedDisplay<T extends Display>(display: T) {
    const computed = withRowNotes(
        Array.from(display.computed), display.errors, display.bandLevels, display.chromas, display.shares);
    return { ...display, computed };
}

/**
 * Whether a row's Step reads its band otherwise than its default step does,
 * by the rule a Specification check follows (qualifiers hasOwnStep): a band
 * row with a step of its own, its default being Step 0, the design's fringe
 * grid, or a peak row searching at other than 1 nm.
 */
export function rowHasOwnStep(op: Operand) {
    if (!takesStepFlag(op as Parameters<typeof takesStepFlag>[0])) return false;
    return isBandGridRow(op.type) ? bandFlagStepNm(op) != null : extremumStepNm(op) !== 1;
}

// An enabled row with a Step of its own. A disabled row has no value at any step.
const readsOwnStep = (op: Operand) => op.enabled !== false && rowHasOwnStep(op);

/**
 * `operands` with every enabled row of a Step of its own (rowHasOwnStep) at its
 * default step, or `operands` itself when there is none. A peak row then
 * searches at 1 nm and a band row on the design's fringe grid, which takes
 * milliseconds where a fine Step over a wide band takes seconds.
 */
export function atDefaultSteps(operands: Operand[]) {
    if (!operands.some(readsOwnStep)) return operands;
    return operands.map(op => (readsOwnStep(op) ? { ...op, flag: null } : op));
}

// An enabled math row reading a row in `changed`.
const readsChanged = (op: Operand, changed: Set<Operand['id']>) => op.enabled !== false && isMath(op.type)
    && [op.refId, op.refId1, op.refId2].some(id => id && changed.has(id));

/**
 * For each row, whether atDefaultSteps changes its value: an enabled row with a
 * Step of its own, or an enabled math row reading one, directly or through
 * other math rows. Null when no row has a Step of its own.
 */
export function provisionalRows(operands: Operand[]) {
    if (!operands.some(readsOwnStep)) return null;
    const changed = new Set(operands.filter(readsOwnStep).map(op => op.id));
    let size;
    do {
        size = changed.size;
        for (const op of operands) if (readsChanged(op, changed)) changed.add(op.id);
    } while (changed.size !== size);
    return operands.map(op => changed.has(op.id));
}

/** Whether the MF and OMF can change with the rows `marks` (provisionalRows) marks: one of them has a weight. */
export function provisionalMerit(operands: Operand[], marks: boolean[] | null | undefined) {
    return !!marks?.some((marked, i) => marked && operands[i]!.weight! > 0);
}
