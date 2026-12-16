import { useMemo } from 'react';
import { fillSource } from './gridFill.js';
import { useFillDrag } from './useFillDrag.js';
import type { useGridSelection } from './useGridSelection.js';

export function useSpreadsheetFill(grid: Parameters<typeof fillSource>[0], sel: ReturnType<typeof useGridSelection>,
    rowCount: number, onFill: Parameters<typeof useFillDrag>[0]['onFill']) {
    const source = useMemo(
        () => fillSource(grid, { range: sel.range, extraCells: sel.extraCells, focus: sel.focusCell }, rowCount),
        [grid, sel.range, sel.extraCells, sel.focusCell, rowCount]);
    const { drag, begin } = useFillDrag({ source, onFill });
    return { source, drag, begin };
}
