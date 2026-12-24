import { useLiveDesign } from '../../../state/useLiveDesign.js';
import { useRetainedResult } from '../analysis/useRetainedResult.js';
import { useProgressDelay } from '../windowProgress.js';
import { useMeritRows, useMeritValues } from './useMeritValues.js';
import type { SavedDesign, SavedMeritOperand } from '../../../utils/io/newDesign.js';

/** Keep the last reading across layer updates, never across designs or evaluation modes. */
export function useMeritTable(design: SavedDesign, operands: SavedMeritOperand[]) {
    const { design: frame, preview } = useLiveDesign();
    const rows = useMeritRows(design, operands);
    const reading = useMeritValues(rows.matches(frame) ? frame : null, operands, preview);
    const pending = reading.busy || !!reading.awaitingFirst;
    const previous = useRetainedResult(rows.matches, { rows, reading }, pending);

    // An operand edit invalidates row indices immediately. Only the two totals
    // may stay until the replacement arrives or the window starts showing progress.
    const sameRows = previous.rows === rows;
    const quickEdit = useProgressDelay(pending && !sameRows);
    const values = sameRows ? previous.reading : reading;
    const scores = quickEdit ? previous.reading : values;
    return { rows, values, scores, retainingScores: scores !== reading };
}
