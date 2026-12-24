/**
 * Material Editor — read-only material view (builtin/AGF/RII materials).
 *
 * Renders the property grid, dispersion-formula block, sampled/stored n,k
 * table, and the n/k preview chart for a material that isn't a user-catalog
 * draft (those get the editable UserMaterialForm instead).
 */

import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { drawIndexChart } from './materialChart.js';
import { FORMULA_LATEX, coefficientNames, formulaLatex } from '../../../../utils/materials/dispersionFormulas.js';
import { MECHANICAL_FIELDS, MECHANICAL_UNITS, mechanicalToDisplay } from '../../../../utils/materials/mechanical.js';
import {
    KaTeXSpan, NkProbe, detailTabStrip, dotStyle, statusBadge, propRow,
    coefficientChips, formatNm, formatK, formatN, unitLabel,
} from './materialEditorUI.js';
import { ActionButton } from '../../analysis/chrome/controls.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { useVirtualRows, virtualBody } from '../../../ui/virtualRows.js';
import { computeReadOnlyCurves, sampleReadOnlyTable } from './readOnlySampling.js';
import type { CSSProperties, RefObject } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { EditorColors } from './materialEditorUI.js';
declare const React: typeof import('react');
type Words = typeof en.materialEditor;
type Units = typeof en.units;
type Material = Parameters<typeof computeReadOnlyCurves>[0] & { id: string; name?: string; formulaNum: number; coefficients?: number[];
    tabData?: number[][]; nd?: number; vd?: number; density?: number; comment?: string; status?: number; shiftOf?: unknown;
    mechanical?: Record<string, number> | null; color?: string };
type TableOptions = { c: EditorColors; units: Units; wrapStyle?: CSSProperties; fill?: boolean };
type ViewProps = { onExtrapolate?: () => void; selectedMat: Material; sampledTable: number[][]; chartRef: RefObject<HTMLDivElement | null>;
    openCopyPicker: (material: Material) => void; designOnly?: { conflict?: string | null; frozen?: boolean } | null; detailTab?: string | null;
    editSource?: { name: string; open: () => void } | null;
    setDetailTab: (tab: string) => void; me: Words; t: typeof en; c: EditorColors };

const { createElement: h } = React;

// Sample selectedMat.getNK over its actual data range. lambdaMin/lambdaMax are
// in µm; the range is never clamped to a fixed visible/NIR window (EUV metals and
// far-IR materials live outside 200–5000 nm and would otherwise show blank).
function drawReadOnlyFigure(chartEl: Parameters<typeof drawIndexChart>[0], { lambdas, ns, ks, hasK }: ReturnType<typeof computeReadOnlyCurves>, c: EditorColors, me: Words) {
    drawIndexChart(chartEl, {
        wavelengths: lambdas, n: ns as number[], k: ks as number[], hasK, c,
        xLabel: me.wavelengthNm, nLabel: me.chartN, kLabel: me.chartK,
    });
}

// Compact [λ, n, k] table (≤80 evenly-spaced rows) from getNK, so materials with
// no stored tabData still expose tabulated numbers next to the curve.
// Draw the read-only n/k chart and return its sampled table.
export function sampleReadOnlyChart(chartEl: Parameters<typeof drawIndexChart>[0], selectedMat: Material, c: EditorColors, me: Words) {
    const curves = computeReadOnlyCurves(selectedMat);
    drawReadOnlyFigure(chartEl, curves, c, me);
    return sampleReadOnlyTable(curves.lambdas, selectedMat);
}

// Said of a material the design computes with its own copy, which can be
// copied into a catalog but not edited: no catalog here holds it, or the
// catalog named in `designOnly.conflict` holds another material under its id.
function designOriginBlock(designOnly: ViewProps['designOnly'], me: Words, c: EditorColors) {
    if (!designOnly) return null;
    return h('div', {
        style: {
            margin: '8px 12px 0', padding: '6px 8px', fontSize: 11, lineHeight: 1.45,
            borderRadius: 4, backgroundColor: c.panel, color: c.textDim,
            border: `1px solid ${c.border}`,
        },
    }, designOnly.conflict ? me.designMaterialConflict(designOnly.conflict)
        : designOnly.frozen ? me.designMaterialFrozen : me.designMaterialAbsent);
}

function readOnlyPropsBlock(selectedMat: Material, me: Words, c: EditorColors, units: Units) {
    return h('div', { style: { padding: '8px 12px', flexShrink: 0 } },
        h('div', { style: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 12px', fontSize: 12 } },
            selectedMat.nd && propRow(me.nd, selectedMat.nd.toFixed(5), c),
            selectedMat.vd && propRow(me.vd, selectedMat.vd.toFixed(2), c),
            selectedMat.density && propRow(me.density, `${selectedMat.density.toFixed(3)} ${units.gPerCm3}`, c),
            selectedMat.lambdaMin && propRow(me.lambdaRange, `${formatNm(selectedMat.lambdaMin * 1000)} – ${formatNm(selectedMat.lambdaMax! * 1000)} ${units.nm}`, c),
            selectedMat.comment && propRow(me.comment, selectedMat.comment, c)
        )
    );
}

// The thermo-mechanical constants a catalog brought with it. Only the fields
// the material actually states are listed, the way every row above behaves;
// a material that states none says so rather than showing seven blanks.
function readOnlyMechanicalBlock(selectedMat: Material, me: Words, c: EditorColors, units: Units) {
    const block = selectedMat.mechanical;
    const stated = MECHANICAL_FIELDS.filter(field => Number.isFinite(block?.[field]));
    if (!stated.length) {
        return h('div', { style: { padding: '10px 12px', fontSize: 12, color: c.textDim, fontStyle: 'italic' } },
            me.mechanicalNone);
    }
    return h('div', { style: { padding: '8px 12px', flexShrink: 0 } },
        h('div', { style: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 12px', fontSize: 12 } },
            stated.map(field => propRow(
                unitLabel(me.mechanicalFields[field], (units as Record<string, string>)[MECHANICAL_UNITS[field]!]),
                String(mechanicalToDisplay(field, block![field]!)),
                c,
            )))
    );
}

export function readOnlyFormulaBlock(selectedMat: Pick<Material, 'formulaNum' | 'coefficients'>, me: Words, c: EditorColors) {
    if (!(selectedMat.formulaNum > 0)) return null;
    const info = FORMULA_LATEX[selectedMat.formulaNum];
    return h('div', { style: { padding: '0 12px 8px', flexShrink: 0, borderTop: `1px solid ${c.border}`, paddingTop: 8 } },
        h('div', { style: { fontSize: 10, color: c.textDim, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 } }, me.formula),
        info && h('div', { style: { padding: '6px 8px 8px', backgroundColor: c.panel, borderRadius: 4, border: `1px solid ${c.border}`, fontSize: 13, overflowX: 'auto', overflowY: 'hidden', color: c.text, fontStyle: 'italic', marginBottom: 6 } },
            h('div', { style: { marginBottom: 2, fontSize: 11, color: c.textDim } }, info.name),
            h(KaTeXSpan, { latex: formulaLatex(selectedMat.formulaNum, selectedMat.coefficients?.length ?? 0) as string, displayMode: true })
        ),
        selectedMat.coefficients?.length! > 0 && h('div', null,
            h('div', { style: { fontSize: 10, color: c.textDim, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 } }, me.coefficients),
            coefficientChips(coefficientNames(selectedMat.formulaNum, selectedMat.coefficients!.length), selectedMat.coefficients!, c)
        )
    );
}

const NK_ROW_HEIGHT = 18;

// Only the rows in view are drawn (ui/virtualRows.js): a refractiveindex.info
// page can run to 60,000 rows.
function NkTable({ title, rows, c, units, wrapStyle, fill }: TableOptions & { title: string; rows: number[][] }) {
    const { paneRef, onScroll, first, end } = useVirtualRows(rows.length, NK_ROW_HEIGHT);
    const cell = { padding: '0 8px', height: NK_ROW_HEIGHT, whiteSpace: 'nowrap' };
    const rowStyle = { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' };
    // Reserve the same gutter on both sections so the headings line up with the values.
    const section = { display: 'block', overflowX: 'hidden', scrollbarGutter: 'stable' } as const;
    return h('div', {
        style: {
            flexShrink: 0, borderTop: `1px solid ${c.border}`, padding: '8px 12px 4px',
            ...(fill && { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }), ...wrapStyle,
        },
    },
        h('div', { style: { fontSize: 10, color: c.textDim, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 } }, title),
        h('table', { style: {
            display: 'flex', flexDirection: 'column', overflow: 'hidden', border: `1px solid ${c.border}`, borderRadius: 4,
            fontSize: 11, fontFamily: 'monospace', ...(fill ? { flex: 1, minHeight: 0 } : { maxHeight: 150 }),
        } },
            h('thead', { style: { ...section, flexShrink: 0, overflowY: 'hidden', backgroundColor: c.panel, borderBottom: `1px solid ${c.border}` } },
                h('tr', { style: rowStyle }, [`λ (${units.nm})`, 'n', 'k'].map((hd, i) =>
                    h('th', { key: i, style: { textAlign: i === 0 ? 'left' : 'right', padding: '3px 8px', color: c.textDim, fontWeight: 600 } }, hd)))
            ),
            h('tbody', { className: 'tf-copyable', ref: paneRef, onScroll, style: { ...section, overflowY: 'auto', minHeight: 0 } },
                virtualBody(rows, { first, end }, NK_ROW_HEIGHT, 3, (row, i) =>
                    h('tr', { key: i, style: rowStyle },
                        h('td', { style: { ...cell, color: c.text } }, (+row[0]!).toFixed(1)),
                        h('td', { style: { ...cell, textAlign: 'right', color: c.text } }, formatN(+row[1]!)),
                        h('td', { style: { ...cell, textAlign: 'right', color: c.textDim } }, formatK(+(row[2] || 0)))
                    )
                ))
        )
    );
}

// Scrollable table of [λ, n, k] rows, shared by the stored-tabData and the
// sampled views (title and row source differ, structure is identical).
// `wrapStyle` lets a host with its own gutter override the outer padding.
// With `fill` the table takes the height its host gives it instead of a
// 150 px box. `units` is t.units, which writes the λ column's unit.
export function readOnlyNkTable(title: string, rows: number[][], { c, units, wrapStyle, fill }: TableOptions) {
    return h(NkTable, { title, rows, c, units, wrapStyle, fill });
}

export function renderReadOnlyMaterial({
    selectedMat, sampledTable, chartRef, openCopyPicker, onExtrapolate, designOnly, editSource,
    detailTab, setDetailTab, me, t, c,
}: ViewProps) {
    const hasStoredTab = selectedMat.formulaNum === -1 && selectedMat.tabData?.length! > 0;
    const tab = detailTab || 'nk';
    return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' } },
        // Header
        h('div', { style: { padding: '8px 12px', borderBottom: `1px solid ${c.border}`, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flexShrink: 0, position: 'relative', overflowWrap: 'anywhere' } },
            h('span', { style: { ...dotStyle(resolveColor(selectedMat as unknown as Parameters<typeof resolveColor>[0])), width: 14, height: 14 } }),
            h('span', { style: { fontSize: 15, fontWeight: 600 } }, selectedMat.name || selectedMat.id),
            selectedMat.status != null && statusBadge(selectedMat.status, t),
            h('div', { style: { marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } },
                selectedMat.nd && h('span', { style: { fontSize: 12, color: c.textDim } }, `n_d = ${selectedMat.nd.toFixed(5)}`),
                editSource && h(ActionButton, { c, label: me.editInCatalog, title: editSource.name, onClick: editSource.open }, tablerIcon('pencil', 14)),
                onExtrapolate && h(ActionButton, { c, label: me.extrapolate.action, onClick: onExtrapolate }),
                !selectedMat.shiftOf && h(ActionButton, { c, onClick: () => openCopyPicker(selectedMat), label: me.copyToCatalog })
            )
        ),
        // Where the material came from and what identifies it stay above the
        // tabs. The cap is for a catalog comment long enough to push the strip
        // out of the pane.
        h('div', { style: { flexShrink: 0, maxHeight: 180, overflowY: 'auto' } },
            designOriginBlock(designOnly, me, c),
            readOnlyPropsBlock(selectedMat, me, c, t.units)
        ),
        detailTabStrip({ tab, setTab: setDetailTab, me, c, wrapStyle: { padding: '0 8px' } }),
        tab === 'mechanical' && h('div', { style: { flex: 1, overflowY: 'auto' } },
            readOnlyMechanicalBlock(selectedMat, me, c, t.units)),
        tab === 'nk' && h('div', { style: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' } },
            readOnlyFormulaBlock(selectedMat, me, c),
            // n/k chart, then the numbers under it: a probe at one wavelength and
            // the table (stored rows for table materials, sampled from getNK for
            // built-in functions and dispersion formulas).
            h('div', { style: { padding: '4px 0', flexShrink: 0, borderTop: `1px solid ${c.border}` } },
                h('div', { style: { fontSize: 10, color: c.textDim, textTransform: 'uppercase', letterSpacing: 1, margin: '4px 12px 2px' } }, me.chartTitle),
                h('div', { ref: chartRef, style: { height: 200, margin: '0 4px', overflow: 'hidden' } })
            ),
            selectedMat.getNK && h('div', { style: { padding: '2px 12px 8px', flexShrink: 0 } },
                h(NkProbe, {
                    getNK: selectedMat.getNK,
                    rangeNm: selectedMat.lambdaMin ? [selectedMat.lambdaMin * 1000, selectedMat.lambdaMax! * 1000] : null,
                    c, me,
                })
            ),
            hasStoredTab && readOnlyNkTable(`${me.nkTable} (${selectedMat.tabData!.length})`, selectedMat.tabData!, { c, units: t.units }),
            !hasStoredTab && sampledTable.length > 0 && readOnlyNkTable(`${me.nkTableSampled} (${sampledTable.length})`, sampledTable, { c, units: t.units })
        )
    );
}
