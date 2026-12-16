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

export function pasteCells(grid: Grid, rows: NkRow[], selection: Selection, text: string, nextKey: () => number) {
    const block = parseCellGrid(text).map(line => line.map(value => value.trim()));
    // Skip a text header, but keep empty lines within a block aligned with their neighbours.
    if (block.length > 1 && block[0]!.every(value => !Number.isFinite(parseNumberStrict(value)))) block.shift();
    const focus = selection.focus ?? { rowIdx: 0, colKey: 'lam' };
    const range = selection.range;
    // Let the shared grid map past the end. Only actual edits allocate new draft rows.
    const extra = range ? 0 : Math.max(0, focus.rowIdx + block.length - rows.length);
    const target = extra ? rows.concat(Array(extra).fill({ lam: '', n: '', k: '0' })) : rows;
    const edits = grid.pasteTargets({ rows: target, grid: block, focus, range })
        .filter(cell => Number.isFinite(parseNumberStrict(cell.text)));
    return edits.length ? changeCells(rows, edits, nextKey) : rows;
}

// Keep measured samples, including both endpoints. Spacing is by row, so no indices are interpolated.
export function reduceRows(rows: NkRow[], count: number) {
    if (!Number.isInteger(count) || count < 2 || count >= rows.length) return rows;
    return Array.from({ length: count }, (_, i) => rows[Math.round(i * (rows.length - 1) / (count - 1))]!);
}
