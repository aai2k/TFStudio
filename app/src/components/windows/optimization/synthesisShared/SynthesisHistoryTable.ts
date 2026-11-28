import { DesignContext } from '../../../../state/DesignContext.js';
import { matFriendlyName } from './materialNames.js';
import { matColorAlpha } from './materialColors.js';
import { runSeparatorIds } from './runBlocks.js';
import type { CSSProperties, ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type Row = { id: string | number; runNum?: number | null; rescued?: boolean; genNum: number; side?: string | null; layerCount: number; mf: number; tot?: number | null; tMs?: number | null; dMF?: number | null; insertMat?: string | null };
type Labels = { sideBack: string; sideFront: string; genCol: string; sideCol: string; layersCol: string; mfCol: string; totCol: string; timeCol: string; dMFCol: string; matCol: string; runSeparator: (run: number | null | undefined) => string; rescueRow: string; restore: string; noGens: string };
type TypeColumn = { header: ReactNode; render: (row: Row) => ReactNode } | null;
type Props = { rows: Row[]; bestMF: number; onRestore: (row: Row) => void; showSide: boolean; c: Palette; labels: Labels; typeColumn?: TypeColumn };

const { createElement: h, useContext } = React;   // React is a window global (never imported)

// ── Shared synthesis history table ──────────────────────────────────────────────
// The history table of Needle and GE: genNum/side/layers/mf/tot/time/dMF/
// material/restore columns. GE additionally shows a Needle/GE "type" badge column, passed
// in via the optional `typeColumn = { header, render(row) }` (inserted after the
// side column). Rows are reversed for display (newest first), matching both
// windows. `labels` carries the per-window locale strings.

const td = (content: ReactNode, style: CSSProperties = {}) =>
    h('td', { style: { padding: '2px 5px', fontSize: 11, whiteSpace: 'nowrap', ...style } }, content);

// A header is shown as written, so a unit keeps its case: TOT, nm.
const th = (label: ReactNode, w: number, c: Palette) => h('th', {
    style: {
        padding: '2px 5px', fontSize: 10, fontWeight: 700, color: c.textDim,
        position: 'sticky', top: 0, background: c.panel,
        borderBottom: `1px solid ${c.border}`,
        width: w, textAlign: 'left', whiteSpace: 'nowrap',
    }
}, label);

// The side a row was inserted on: the theme's text on a tint of the side's
// colour, since words in the colour itself are too faint on a light theme.
function sideBadge(side: string | null | undefined, labels: Labels, c: Palette) {
    if (!side) return '—';
    const isBack = side === 'back';
    return h('span', {
        style: {
            padding: '1px 6px', borderRadius: 3, fontSize: 10,
            background: isBack ? '#42a5f533' : '#ffa72633',
            color: c.text,
            fontWeight: 600,
        }
    }, isBack ? labels.sideBack : labels.sideFront);
}

function dMFContent(dMF: number | null | undefined, c: Palette) {
    if (dMF == null) return '—';
    return dMF < 0
        ? h('span', { style: { color: c.success } }, dMF.toFixed(5))
        : h('span', { style: { color: '#ef5350' } }, `+${dMF.toFixed(5)}`);
}

function materialContent(mat: string | null | undefined, design: Partial<SavedDesign> | null, c: Palette) {
    if (!mat) return '—';
    const name = matFriendlyName(mat, design);
    return h('span', {
        title: name,
        style: {
            display: 'inline-block', maxWidth: 92, verticalAlign: 'middle',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            padding: '1px 5px', borderRadius: 3, fontSize: 10,
            background: matColorAlpha(mat, design), color: c.text
        }
    }, name);
}

function headerRow({ labels, showSide, typeColumn, c }: { labels: Labels; showSide: boolean; typeColumn: TypeColumn; c: Palette }) {
    return h('tr', null,
        th(labels.genCol,    36, c),
        showSide && th(labels.sideCol, 36, c),
        typeColumn && th(typeColumn.header, 52, c),
        th(labels.layersCol, 48, c),
        th(labels.mfCol,     80, c),
        th(labels.totCol,    64, c),
        th(labels.timeCol,   56, c),
        th(labels.dMFCol,    72, c),
        th(labels.matCol,   100, c),
        th('',               60, c),
    );
}

// The separator above a row that opens a Run block or follows a thin-start
// rescue, or none.
function separatorRows(row: Row, { separatorIds, labels, colCount, c }: { separatorIds: Set<Row['id']>; labels: Labels; colCount: number; c: Palette }) {
    const marks = [
        separatorIds.has(row.id) && labels.runSeparator(row.runNum),
        row.rescued && labels.rescueRow,
    ].filter(Boolean);
    if (!marks.length) return [];
    return [h('tr', { key: `${row.id}-run` },
        h('td', {
            colSpan: colCount,
            style: {
                padding: '3px 5px', fontSize: 10, fontWeight: 700,
                color: c.textDim, textTransform: 'uppercase',
                letterSpacing: '0.04em', whiteSpace: 'nowrap',
                borderTop: `1px solid ${c.border}`, background: c.panel,
            }
        }, marks.join(' · ')))];
}

function historyRow(row: Row, { bestMF, showSide, typeColumn, labels, onRestore, design, c }: { bestMF: number; showSide: boolean; typeColumn: TypeColumn; labels: Labels; onRestore: (row: Row) => void; design: Partial<SavedDesign> | null; c: Palette }) {
    const isBest = Math.abs(row.mf - bestMF) < 1e-12;
    return h('tr', {
        key: row.id,
        style: { background: isBest ? `${c.accent || '#ffa726'}1a` : 'transparent' }
    },
        td(row.genNum, { color: c.textDim }),
        showSide && td(sideBadge(row.side, labels, c)),
        typeColumn && td(typeColumn.render(row)),
        td(row.layerCount, { color: c.text }),
        td(row.mf.toFixed(6), {
            color: isBest ? c.success : c.text,
            fontWeight: isBest ? 700 : 400,
        }),
        td(row.tot != null ? row.tot.toFixed(0) : '—', { color: c.textDim }),
        td(row.tMs != null ? `${(row.tMs / 1000).toFixed(1)}s` : '—', { color: c.textDim }),
        td(dMFContent(row.dMF, c)),
        td(materialContent(row.insertMat, design, c)),
        h('td', { style: { padding: '2px 5px' } },
            h('button', {
                onClick: () => onRestore(row),
                style: {
                    padding: '1px 7px', fontSize: 10, cursor: 'pointer',
                    background: c.panel, color: c.text,
                    border: `1px solid ${c.border}`, borderRadius: 2,
                    fontFamily: 'inherit',
                }
            }, labels.restore)
        )
    );
}

export function SynthesisHistoryTable({ rows, bestMF, onRestore, showSide, c, labels, typeColumn = null }: Props) {
    // The inserted materials are named and coloured as the open design resolves
    // them. Read directly rather than through useDesign(), which throws outside
    // a design provider.
    const design = useContext(DesignContext)?.design || null;
    // Both the empty state and the table sit inside the flex:1 scroll container.
    if (!rows.length) {
        return h('div', { style: { flex: 1, overflow: 'auto' } },
            h('div', { style: { padding: '12px 10px', color: c.textDim, fontSize: 11, fontStyle: 'italic' } },
                labels.noGens));
    }
    // Rows read newest first, and each Run press gets a separator above its
    // newest row, so rows from an earlier run are not read as part of the one on
    // screen (runBlocks.js).
    const display = [...rows].reverse();
    const separatorIds = runSeparatorIds(display);
    const colCount = 8 + (showSide ? 1 : 0) + (typeColumn ? 1 : 0);
    const rowOpts = { bestMF, showSide, typeColumn, labels, onRestore, design, c };

    return h('div', { style: { flex: 1, overflow: 'auto' } },
        h('table', { style: { borderCollapse: 'collapse', width: '100%' } },
            h('thead', null, headerRow({ labels, showSide, typeColumn, c })),
            h('tbody', null,
                display.flatMap(row => [
                    ...separatorRows(row, { separatorIds, labels, colCount, c }),
                    historyRow(row, rowOpts),
                ])
            )
        )
    );
}
