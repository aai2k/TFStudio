import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { parseCellGrid } from '../../../ui/grid/gridClipboard.js';
import { createGridModel, type Cell, type Selection } from '../../../ui/grid/gridModel.js';

export type NkRow = { _key?: number; lam: string; n?: string; k: string };
export const nkGrid = createGridModel<NkRow>(['lam', 'n', 'k']);
export const kGrid = createGridModel<NkRow>(['lam', 'k']);
export type Grid = typeof nkGrid;
export type Edit = Cell & { text: string };

export const cellText = (row: NkRow | undefined, key: string) => key === 'lam' ? row?.lam ?? ''
    : key === 'n' ? row?.n ?? '' : row?.k ?? '';

export function addedRow(rows: NkRow[], grid: Grid, key: number): NkRow {
    const last = parseNumberStrict(rows.at(-1)?.lam ?? '');
    const next = Number.isFinite(last) ? last + (grid === nkGrid ? 50 : 100) : 400;
    return { _key: key, lam: String(next), ...(grid === nkGrid && { n: '1.5' }), k: '0' };
}

export function changeCells(rows: NkRow[], edits: Edit[], nextKey: () => number) {
    if (edits.every(({ rowIdx, colKey, text }) => cellText(rows[rowIdx], colKey) === text)) return rows;
    const result = rows.slice();
    for (const { rowIdx, colKey, text } of edits) {
        while (result.length <= rowIdx) result.push({ _key: nextKey(), lam: '', n: '', k: '0' });
        result[rowIdx] = { ...result[rowIdx]!, [colKey]: text };
    }
    return result;
}

export type PasteProblem = { row: number; column: number } | 'mismatch';
const columnHeading = /^(?:n|k|nm|(?:λ|lam(?:bda)?|wavelength)(?:\s*(?:\(нм\)|\(nm\)|\[nm\]|,?\s*nm))?)$/i;

// Validate the clipboard before mapping any cells. Skipping one invalid index
// would associate the old value with the newly pasted wavelength.
export function pasteEdits(grid: Grid, rows: NkRow[], selection: Selection, text: string): Edit[] | PasteProblem {
    if (!text.trim()) return [];
    const block = parseCellGrid(text, { keepTrailingCells: true }).map(line => line.map(value => value.trim()));
    const header = block.length > 1 && block[0]!.every(value => columnHeading.test(value));
    if (header) block.shift();
    for (const [i, line] of block.entries()) {
        const bad = line.findIndex(value => !Number.isFinite(parseNumberStrict(value)));
        if (bad >= 0) return { row: i + (header ? 2 : 1), column: bad + 1 };
    }
    if (selection.extraCells?.size) return pasteSelected(grid.selectedCells(selection), block);
    return pasteBlock(grid, rows, selection, block);
}

// Copy packs disjoint cells by row, omitting the gaps. Match that shape exactly
// unless the clipboard holds one value to fill the whole selection.
function pasteSelected(cells: Cell[], block: string[][]): Edit[] | PasteProblem {
    if (block.length === 1 && block[0]!.length === 1) return cells.map(cell => ({ ...cell, text: block[0]![0]! }));
    const edits: Edit[] = [];
    for (const line of block) {
        const row = cells[edits.length]?.rowIdx;
        for (const text of line) {
            const cell = cells[edits.length];
            if (!cell || cell.rowIdx !== row) return 'mismatch';
            edits.push({ ...cell, text });
        }
        if (cells[edits.length]?.rowIdx === row) return 'mismatch';
    }
    return edits.length === cells.length ? edits : 'mismatch';
}

function pasteBlock(grid: Grid, rows: NkRow[], selection: Selection, block: string[][]): Edit[] | PasteProblem {
    const focus = selection.focus ?? { rowIdx: 0, colKey: 'lam' };
    const range = selection.range;
    const width = block[0]!.length;
    const available = range ? range.colKeys.length : grid.columns.length - grid.columns.indexOf(focus.colKey);
    if (width > available || block.some(line => line.length !== width)) return 'mismatch';
    if (range && block.length > range.rowEnd - range.rowStart + 1) return 'mismatch';
    // Let the shared grid map past the end. Only actual edits allocate new draft rows.
    const extra = range ? 0 : Math.max(0, focus.rowIdx + block.length - rows.length);
    const target = extra ? rows.concat(Array(extra).fill({ lam: '', n: '', k: '0' })) : rows;
    return grid.pasteTargets({ rows: target, grid: block, focus, range });
}

export function sortByWavelength(rows: NkRow[]) {
    const sorted = [...rows].sort((a, b) => parseNumberStrict(a.lam) - parseNumberStrict(b.lam));
    return sorted.every((row, i) => row === rows[i]) ? rows : sorted;
}

export function zeroK(rows: NkRow[]) {
    return rows.every(row => row.k === '0') ? rows : rows.map(row => ({ ...row, k: '0' }));
}

// Keep measured samples, including both endpoints. Spacing is by row, so no indices are interpolated.
export function reduceRows(rows: NkRow[], count: number) {
    if (!Number.isInteger(count) || count < 2 || count >= rows.length) return rows;
    return Array.from({ length: count }, (_, i) => rows[Math.round(i * (rows.length - 1) / (count - 1))]!);
}
