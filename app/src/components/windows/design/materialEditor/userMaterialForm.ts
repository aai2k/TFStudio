/**
 * UserMaterialForm — the editable form for a user-catalog material.
 *
 * Edits a draft (see materialDraft.js) as either a tabular λ/n/k material or a
 * dispersion-formula material with an optional λ/k absorption table, with a
 * live n/k preview chart. Emits the updated draft via onChange; Save/Delete/Copy
 * are handled by the parent MaterialEditor.
 */

import { ndColor } from '../../../../utils/materials/catalogManager.js';
import { clearMaterialChart, drawIndexChart, drawResidualChart } from './materialChart.js';
import {
    FORMULA_LATEX, coefficientNames, formulaLatex, formulasBySource,
} from '../../../../utils/materials/dispersionFormulas.js';
import { NKDataGrid } from './nkDataGrid.js';
import {
    buildNKFromDraft, PRESET_COLORS, nextPresetColor, draftRangeNm, negativeKRowCount,
    coefficientSlots, fitRows, withFormula, withAddedTerm,
} from './materialDraft.js';
import { fitActions, renderFitPanel } from './fitPanel.js';
import { parseNumber, parseNumberStrict } from '../../../../utils/misc/numberParsing.ts';
import { INTERPOLATION_RULES, interpolationRuleOf } from '../../../../utils/materials/pchip.js';
import { renderMechanicalTab } from './mechanicalTab.js';
import { KaTeXSpan, NkProbe, detailTabStrip, dotStyle, catTabStyle, smallBtn } from './materialEditorUI.js';
import { readOnlyNkTable } from './materialEditorReadOnly.js';
import { useChartTeardown } from '../../../ui/plotSurface.js';
import { draftSaveId } from './materialEditorMaterialActions.js';
import { evaluateDispersionFit } from '../../../../utils/materials/dispersionFits.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { stepKeys } from '../../../ui/numberField.js';
import type { CSSProperties, ReactNode } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { MaterialDraft } from './materialDraft.js';
import type { EditorColors } from './materialEditorUI.js';
declare const React: typeof import('react');
type Row = MaterialDraft['rows'][number];
type KRow = MaterialDraft['kRows'][number];
type Words = typeof en.materialEditor;
type Preview = ReturnType<typeof sampleDraftPreview>;
type SetField = (field: string, value: unknown) => void;
type FormProps = { draft: MaterialDraft; onChange: (draft: MaterialDraft) => void; onSave: () => void; onRevert: () => void;
    onDelete: () => void; onCopy?: () => void; dirty: boolean; catalogs: unknown[]; workingNm: number[] | null;
    detailTab: string | null; setDetailTab: (tab: string) => void; tableHeight: number | null; setTableHeight: (height: number) => void;
    c: EditorColors; t: typeof en };
type Context = { draft: MaterialDraft; set: SetField; me: Words; c: EditorColors; inputStyle: CSSProperties; labelStyle: CSSProperties;
    sectionLabel: (text: string) => ReactNode; colorIsAuto: boolean; autoColor: string; lambdaAxis: string;
    editRow: (key: number | undefined, field: string, value: string) => void; delRow: (key: number | undefined) => void;
    addRow: () => void; pasteRows: (rows: Partial<Row>[]) => void; sortRows: () => void;
    editKRow: (key: number | undefined, field: string, value: string) => void; delKRow: (key: number | undefined) => void;
    addKRow: () => void; pasteKRows: (rows: Partial<KRow>[]) => void; addTerm: () => void; changeFormula: (num: number) => void;
    tableHeight: number | null; setTableHeight: (height: number) => void; formulaInfo: (typeof FORMULA_LATEX)[number] | undefined; coeffCount: number;
    preview: Preview; units: typeof en.units; fitWords: typeof en.dispersionFit; workingNm: number[] | null;
    fitError: { code?: string; message?: string } | null; suggestion: Parameters<typeof fitActions>[0]['suggestion'];
    runFit: (range?: number[] | null) => void; onSuggest: () => void; onApplySuggestion: () => void };

const { createElement: h, useRef, useEffect, useState, useMemo } = React;

// Rows of the sampled n,k table under the chart.
const PREVIEW_TABLE_ROWS = 80;

// A pasted cell as the grid stores it: the number it holds, with a comma decimal
// separator resolved, or the fallback when the cell is not a number at all.
function numberText(value: string | undefined, fallback = '') {
    const parsed = parseNumberStrict(value);
    return Number.isFinite(parsed) ? String(parsed) : fallback;
}

// ── Live preview chart ────────────────────────────────────────────────────────

// Redraws on every render, the house convention for charts, and disposes its
// renderer when the node goes away, which switching to another page of the
// form does.
function DraftChart({ height, draw }: { height: number; draw: (element: HTMLDivElement | null) => void }) {
    const ref = useRef<HTMLDivElement>(null);
    const chartRef = useRef(null);
    useEffect(() => { draw(ref.current); });
    useChartTeardown(ref, chartRef);
    return h('div', { ref, style: { height } });
}

// Draw the draft's n (and optional k) over its wavelength range. Follows the
// material's actual range in nm — no fixed visible/NIR clamp — so EUV (<200 nm)
// and far-IR (>10 µm) materials plot correctly. Order is guaranteed.
function drawDraftChart(chartEl: HTMLDivElement | null, draft: MaterialDraft, c: EditorColors, me: Words) {
    const getNK = buildNKFromDraft(draft);
    if (!getNK) { clearMaterialChart(chartEl); return; }

    const [lMin, lMax] = draftRangeNm(draft);
    const step = Math.max(1e-3, (lMax - lMin) / 250);
    const lams: number[] = [], ns: (number | null)[] = [], ks: (number | null)[] = [];
    for (let l = lMin; l <= lMax; l += step) {
        try {
            const [n, k] = getNK(l);
            lams.push(l);
            ns.push(isFinite(n) ? n : null);
            ks.push(isFinite(k) && k > 1e-10 ? k : null);
        } catch (_) { lams.push(l); ns.push(null); ks.push(null); }
    }

    drawIndexChart(chartEl, {
        wavelengths: lams,
        n: ns as number[],
        k: ks as number[],
        hasK: ks.some(value => value != null && value > 0),
        c,
        xLabel: me.wavelengthNm,
        nLabel: me.chartN,
        kLabel: me.chartK,
    });
}

// getNK plus an evenly spaced [λ, n, k] table over the draft's range, for the
// numbers shown under the chart.
function sampleDraftPreview(draft: MaterialDraft) {
    const getNK = buildNKFromDraft(draft);
    const rangeNm = draftRangeNm(draft);
    const rows: number[][] = [];
    if (getNK) {
        const [lMin, lMax] = rangeNm;
        for (let i = 0; i < PREVIEW_TABLE_ROWS; i++) {
            const l = lMin + (lMax - lMin) * i / (PREVIEW_TABLE_ROWS - 1);
            try {
                const [n, k] = getNK(l);
                if (isFinite(n)) rows.push([l, n, isFinite(k) ? k : 0]);
            } catch (_) { /* skip the point */ }
        }
    }
    return { getNK, rangeNm, rows };
}

function drawFitResidualChart(chartEl: HTMLDivElement | null, draft: MaterialDraft, c: EditorColors, me: Words) {
    const fit = draft.dispersionFit;
    if (!fit) {
        clearMaterialChart(chartEl);
        return;
    }
    const rows = fitRows(draft)
        .filter(row => row[0] >= fit.rangeNm[0] && row[0] <= fit.rangeNm[1]);
    const wavelength = rows.map(row => row[0]);
    const nResidual = rows.map(row => evaluateDispersionFit(fit, row[0])[0] - row[1]);
    const kResidual = rows.map(row => evaluateDispersionFit(fit, row[0])[1] - row[2]);
    drawResidualChart(chartEl, { wavelength, nResidual, kResidual, c, xLabel: me.wavelengthNm, yLabel: me.fitResidual });
}

// Automatic dot color — derived from the refractive index at 550 nm, previewing
// exactly what the Design Editor / synthesis history will show.
function computeDraftAutoColor(draft: MaterialDraft) {
    const fn = buildNKFromDraft(draft);
    if (!fn) return ndColor(null);
    try { const nk = fn(550); const n = Array.isArray(nk) ? nk[0] : nk; return ndColor(n); }
    catch (_) { return ndColor(null); }
}

// ── Render sections (module scope so their branches don't roll up) ────────────

function renderFormHeader({ draft, shownColor, set, setName, onCopy, onDelete, me, c, inputStyle }: Pick<Context, 'draft' | 'set' | 'me' | 'c' | 'inputStyle'> & { shownColor: string; setName: (name: string) => void; onCopy?: () => void; onDelete: () => void }) {
    return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: `1px solid ${c.border}`, flexShrink: 0 } },
        h('span', { style: { ...dotStyle(shownColor, 14), cursor: 'pointer' }, onClick: () => set('color', nextPresetColor(draft.color)), title: me.colorTip }),
        h('input', {
            value: draft.name, onChange: e => setName(e.target.value),
            placeholder: me.materialName, style: { ...inputStyle, flex: 1, fontSize: 14, fontWeight: 600, padding: '2px 6px' }
        }),
        !draft.isNew && onCopy && h('button', {
            onClick: onCopy,
            title: me.copyMaterialTip || me.copyMaterial,
            style: { ...smallBtn(c), flexShrink: 0 }
        }, me.copyMaterial),
        !draft.isNew && h('button', {
            onClick: onDelete,
            style: { ...smallBtn(c), color: '#ec7063', borderColor: '#ec7063' + '88', flexShrink: 0 }
        }, me.deleteMaterial)
    );
}

function renderColorField({ draft, set, me, c, colorIsAuto, autoColor, labelStyle }: Context) {
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
        h('span', { style: labelStyle }, me.colorLabel),
        h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' } },
            // Automatic (index-derived) — selected when no preset is picked.
            h('span', {
                onClick: () => set('color', 'auto'),
                title: me.colorAutoTip,
                style: {
                    display: 'inline-flex', alignItems: 'center', gap: 3,
                    cursor: 'pointer', padding: '1px 6px 1px 3px', borderRadius: 9,
                    fontSize: 10, lineHeight: 1.6,
                    border: colorIsAuto ? `1px solid ${c.accent}` : `1px solid ${c.border}`,
                    color: colorIsAuto ? c.accent : c.textDim,
                }
            },
                h('span', { style: dotStyle(autoColor, 11) }),
                me.colorAuto
            ),
            PRESET_COLORS.slice(0, 8).map(col =>
                h('span', {
                    key: col,
                    onClick: () => set('color', col),
                    style: {
                        ...dotStyle(col, 14),
                        cursor: 'pointer',
                        outline: draft.color === col ? `2px solid ${c.accent}` : 'none',
                        outlineOffset: 1,
                    }
                })
            )
        )
    );
}

function renderPropertiesGrid(ctx: Context) {
    const { draft, set, me, c, inputStyle, labelStyle } = ctx;
    // The ID is shown, never typed: a new material's comes from its name, so
    // it reads as blank until there is a name to make it from.
    const shownId = draft.isNew && !draft.name.trim() ? '' : draftSaveId(draft);
    return h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 8px', padding: '8px 0', flexShrink: 0 } },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
            h('span', { style: labelStyle }, me.materialId),
            h('span', {
                title: me.materialIdTip,
                style: {
                    fontSize: 11, color: c.textDim, padding: '2px 0', minHeight: 15,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                },
            }, shownId)
        ),
        renderColorField(ctx),
        // λ min. The stated range is kept as typed; draftRangeNm reads it with
        // either decimal separator.
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
            h('span', { style: labelStyle }, me.lambdaMinLabel),
            h('input', {
                type: 'text', inputMode: 'decimal', value: draft.lambdaMinNm,
                onChange: e => set('lambdaMinNm', e.target.value),
                onKeyDown: stepKeys(draft.lambdaMinNm, text => set('lambdaMinNm', text)),
                style: { ...inputStyle, width: '100%', boxSizing: 'border-box' }
            })
        ),
        // λ max
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
            h('span', { style: labelStyle }, me.lambdaMaxLabel),
            h('input', {
                type: 'text', inputMode: 'decimal', value: draft.lambdaMaxNm,
                onChange: e => set('lambdaMaxNm', e.target.value),
                onKeyDown: stepKeys(draft.lambdaMaxNm, text => set('lambdaMaxNm', text)),
                style: { ...inputStyle, width: '100%', boxSizing: 'border-box' }
            })
        )
    );
}

// Type toggle, hidden for a refractiveindex.info import, whose type is the page's.
// The two types are mutually exclusive: 'tabular' stores ONLY a λ/n/k table;
// 'formula' stores ONLY a dispersion formula (n) + an optional λ/k table (absorption).
function renderTypeToggle({ draft, set, me, c, sectionLabel }: Context) {
    return h('div', null,
        sectionLabel(me.dataTypeLabel || 'Data type'),
        h('div', { style: { display: 'flex', gap: 6 } },
            ['tabular', 'formula'].map(type =>
                h('button', {
                    key: type,
                    onClick: () => set('type', type),
                    style: catTabStyle(draft.type === type, c)
                }, type === 'tabular' ? me.typeTabular : me.typeFormula)
            )
        ),
        h('div', { style: { fontSize: 10, color: c.textDim, marginTop: 3, fontStyle: 'italic' } },
            draft.type === 'tabular' ? (me.dataTypeHintTabular || 'λ / n / k table only')
                                     : (me.dataTypeHintFormula || 'Formula for n + optional λ / k table'))
    );
}

// A k below zero is gain. The sampler reads k = 0 at such a row, so the grid
// marks the cell and a line under it says how many rows that applies to.
const negativeKCell = (me: Words) => (row: { [field: string]: string | number | undefined }, key: string) => (key === 'k' && parseNumberStrict(row.k) < 0 ? me.negativeKCell : null);

function negativeKNote(rows: KRow[], me: Words) {
    const count = negativeKRowCount(rows as Row[]);
    return count > 0 && h('div', { style: { fontSize: 10, color: '#e6a23c', marginTop: 3 } }, me.negativeKRows(count));
}

function renderTabularEditor({
    draft, editRow, delRow, addRow, pasteRows, sortRows, me, c, sectionLabel, lambdaAxis, tableHeight, setTableHeight,
}: Context) {
    return h('div', null,
        sectionLabel(me.nkTable),
        h(NKDataGrid, {
            cols: [
                { key: 'lam', label: lambdaAxis, width: '33%' },
                { key: 'n',   label: 'n',       width: '33%' },
                { key: 'k',   label: 'k',       width: '33%' },
            ],
            rows: draft.rows,
            onEdit: editRow,
            onDelete: delRow,
            onAdd: addRow,
            onPasteRows: pasteRows,
            cellWarning: negativeKCell(me),
            addLabel: me.addRow,
            emptyLabel: me.noRows,
            height: tableHeight,
            onHeightChange: setTableHeight,
            sortBtn: draft.rows.length > 1
                ? h('button', { onClick: sortRows, style: { padding: '2px 8px', fontSize: 11, border: `1px solid ${c.border}`, borderRadius: 3, background: c.panel, color: c.text, cursor: 'pointer', fontFamily: 'inherit' } }, me.sortRows)
                : null,
            c,
        }),
        negativeKNote(draft.rows, me)
    );
}

// How the table is read between its points. The rule belongs to the material
// and reaches every calculation made with it, so it sits with the data it
// governs: under the n/k grid of a tabular material, under the k table of a
// formula material that has one.
function renderInterpolationField({ draft, set, me, c, sectionLabel }: Context) {
    const labels = { pchip: me.interpPchip, linear: me.interpLinear };
    const rule = interpolationRuleOf(draft);
    return h('div', null,
        sectionLabel(me.interpLabel),
        h('div', { style: { display: 'flex', gap: 6 } },
            INTERPOLATION_RULES.map(value =>
                h('button', { key: value, onClick: () => set('interp', value), style: catTabStyle(rule === value, c) }, (labels as Record<string, string>)[value])
            )
        ),
        h('div', { style: { fontSize: 10, color: c.textDim, marginTop: 3, fontStyle: 'italic' } }, me.interpHint)
    );
}

function renderFormulaEditor(ctx: Context) {
    const { draft, set, me, c, sectionLabel, formulaInfo, coeffCount, inputStyle, labelStyle, lambdaAxis,
            addKRow, delKRow, editKRow, pasteKRows, addTerm, changeFormula, tableHeight, setTableHeight } = ctx;
    const coeffLabels = coefficientNames(draft.formulaNum, coeffCount);
    return h('div', null,
        sectionLabel(me.formulaLabel),
        // One list of every formula, a group per source, each formula under the
        // number its source gives it.
        h('select', {
            value: draft.formulaNum,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => changeFormula(Number(e.target.value)),
            style: { ...inputStyle, padding: '3px 6px', cursor: 'pointer', marginBottom: 6 }
        },
            formulasBySource().map(({ source, formulas }) =>
                h('optgroup', { key: source, label: (me.formulaSources as Record<string, string>)[source] },
                    formulas.map(({ formulaNum, number, name }) =>
                        h('option', { key: formulaNum, value: formulaNum }, `${number}: ${name}`))))
        ),

        // Horizontal scrolling only: the rendered formula's sub-pixel height would
        // otherwise raise a vertical scrollbar with nothing to scroll.
        formulaInfo && h('div', { style: { marginBottom: 6, padding: '6px 6px 8px', backgroundColor: c.panel, borderRadius: 3, border: `1px solid ${c.border}`, fontSize: 12, overflowX: 'auto', overflowY: 'hidden' } },
            h(KaTeXSpan, { latex: formulaLatex(draft.formulaNum, coeffCount) as string, displayMode: false })
        ),

        sectionLabel(me.coefficients),
        h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 8px' } },
            Array.from({ length: coeffCount }, (_, i) =>
                h('div', { key: i, style: { display: 'flex', alignItems: 'center', gap: 4 } },
                    h('span', { style: { ...labelStyle, width: 28, textAlign: 'right', fontFamily: 'monospace' } }, coeffLabels[i]),
                    h('input', {
                        type: 'text',
                        value: draft.coeffs[i] || '',
                        onChange: e => {
                            const newCoeffs = [...draft.coeffs];
                            newCoeffs[i] = e.target.value;
                            set('coeffs', newCoeffs);
                        },
                        placeholder: '0',
                        style: { ...inputStyle, flex: 1, fontFamily: 'monospace' }
                    })
                )
            )
        ),
        formulaInfo?.termSize && h('div', { style: { marginTop: 4 } },
            h('button', {
                onClick: addTerm,
                style: smallBtn(c, { display: 'inline-flex', alignItems: 'center', gap: 4 }),
            }, tablerIcon('plus', 12), me.addTerm)
        ),

        // k table for formula mode
        sectionLabel(me.kTableLabel),
        h(NKDataGrid as React.ComponentType<Omit<React.ComponentProps<typeof NKDataGrid>, 'sortBtn'> & { sortBtn?: ReactNode }>, {
            cols: [
                { key: 'lam', label: lambdaAxis, width: '50%' },
                { key: 'k',   label: 'k',       width: '50%' },
            ],
            rows: draft.kRows,
            onEdit: editKRow,
            onDelete: delKRow,
            onAdd: addKRow,
            onPasteRows: pasteKRows,
            cellWarning: negativeKCell(me),
            addLabel: me.addRow,
            emptyLabel: me.noRows,
            height: tableHeight,
            onHeightChange: setTableHeight,
            c,
        }),
        negativeKNote(draft.kRows, me),
        draft.kRows.length > 0 && renderInterpolationField(ctx)
    );
}

// The n and k page: what the material is made of optically, from the data type
// down to the curve it produces.
function renderNkTab(ctx: Context) {
    const { draft, me, c, sectionLabel } = ctx;
    return h('div', { style: { display: 'flex', flexDirection: 'column' } },
        !draft.isRii && renderTypeToggle(ctx),
        draft.type === 'tabular' && renderTabularEditor(ctx),
        draft.type === 'tabular' && renderInterpolationField(ctx),
        draft.type === 'tabular' && renderFitPanel(ctx),
        draft.type === 'formula' && renderFormulaEditor(ctx),
        renderPreviewChart({
            draft, showResidual: !!draft.dispersionFit, preview: ctx.preview, me, units: ctx.units, c, sectionLabel,
        })
    );
}

function renderPreviewChart({ draft, showResidual, preview, me, units, c, sectionLabel }: Pick<Context, 'draft' | 'preview' | 'me' | 'units' | 'c' | 'sectionLabel'> & { showResidual: boolean }) {
    return h('div', { style: { flexShrink: 0, marginTop: 8, borderTop: `1px solid ${c.border}` } },
        sectionLabel(me.chartTitle),
        h(DraftChart, { height: 160, draw: el => drawDraftChart(el, draft, c, me) }),
        showResidual && sectionLabel(me.fitResidual),
        showResidual && h(DraftChart, { height: 130, draw: el => drawFitResidualChart(el, draft, c, me) }),
        preview.getNK && h('div', { style: { padding: '6px 0 2px' } },
            h(NkProbe, { getNK: preview.getNK, rangeNm: preview.rangeNm, c, me })),
        preview.rows.length > 0 && readOnlyNkTable(`${me.nkTableSampled} (${preview.rows.length})`, preview.rows,
            { c, units, wrapStyle: { padding: '8px 0 4px', borderTop: 'none' } }),
    );
}

// Status on the left, actions on the right. Revert restores the draft to the
// material as it was last loaded or saved, so it only applies while dirty.
function renderFormFooter({ onSave, onRevert, dirty, me, c }: Pick<FormProps, 'onSave' | 'onRevert' | 'dirty' | 'c'> & { me: Words }) {
    return h('div', {
        style: {
            flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 8, padding: '8px 0', borderTop: `1px solid ${c.border}`
        }
    },
        h('span', { style: { fontSize: 11, color: c.textDim } }, dirty ? me.unsavedChanges : ''),
        h('div', { style: { display: 'flex', gap: 6, flexShrink: 0 } },
            h('button', {
                onClick: dirty ? onRevert : undefined,
                disabled: !dirty,
                style: smallBtn(c, {
                    padding: '4px 12px', fontSize: 12,
                    opacity: dirty ? 1 : 0.45, cursor: dirty ? 'pointer' : 'default'
                })
            }, me.revert),
            h('button', {
                onClick: onSave,
                style: {
                    padding: '4px 14px', fontSize: 12,
                    backgroundColor: c.accent, color: '#fff', border: 'none',
                    borderRadius: 3, cursor: 'pointer',
                    fontFamily: 'system-ui, -apple-system, sans-serif'
                }
            }, me.saveMaterial)
        )
    );
}

// ── Component ─────────────────────────────────────────────────────────────────

export function UserMaterialForm({
    draft, onChange, onSave, onRevert, onDelete, onCopy, dirty, catalogs, workingNm,
    detailTab, setDetailTab, tableHeight, setTableHeight, c, t,
}: FormProps) {
    void catalogs;
    const me = t.materialEditor;
    const seqRef = useRef(draft._rowSeq || (draft.rows.length + draft.kRows.length + 100));
    const nextKey = () => ++seqRef.current;
    const [fitError, setFitError] = useState<{ code?: string; message?: string } | null>(null);
    const [suggestion, setSuggestion] = useState<Context['suggestion']>(null);

    // Field / draft update helpers
    const set: SetField = (field, value) => {
        const rangeDeclared = draft.rangeDeclared || field === 'lambdaMinNm' || field === 'lambdaMaxNm';
        onChange({ ...draft, [field]: value, rangeDeclared });
    };
    const setName = (name: string) => set('name', name);

    // Row helpers — tabular data
    const addRow = () => {
        const lastLam = draft.rows.length > 0 ? parseNumberStrict(draft.rows[draft.rows.length - 1]!.lam) + 50 : 400;
        onChange({ ...draft, dispersionFit: null, rows: [...draft.rows, { _key: nextKey(), lam: String(isFinite(lastLam) ? lastLam : 400), n: '1.5', k: '0' }] });
    };
    const delRow = (key: number | undefined) => onChange({ ...draft, dispersionFit: null, rows: draft.rows.filter(r => r._key !== key) });
    const editRow = (key: number | undefined, field: string, value: string) => onChange({ ...draft, dispersionFit: null, rows: draft.rows.map(r => r._key === key ? { ...r, [field]: value } : r) });
    const sortRows = () => {
        const sorted = draft.rows.slice().sort((a, b) => parseNumber(a.lam) - parseNumber(b.lam));
        onChange({ ...draft, dispersionFit: null, rows: sorted });
    };
    const pasteRows = (parsed: Partial<Row>[]) => {
        const newRows = parsed.map(p => ({ _key: nextKey(), lam: numberText(p.lam), n: numberText(p.n), k: numberText(p.k, '0') })).filter(r => r.lam !== '' && r.n !== '');
        if (newRows.length > 0) onChange({ ...draft, dispersionFit: null, rows: [...draft.rows, ...newRows] });
    };
    const fitHandlers = fitActions({
        draft, onChange, workingNm, suggestion, setFitError: setFitError as (error: unknown) => void, setSuggestion,
    });

    // Row helpers — k table (formula mode)
    const addKRow = () => {
        const lastLam = draft.kRows.length > 0 ? parseNumberStrict(draft.kRows[draft.kRows.length - 1]!.lam) + 100 : 400;
        onChange({ ...draft, kRows: [...draft.kRows, { _key: nextKey(), lam: String(isFinite(lastLam) ? lastLam : 400), k: '0' }] });
    };
    const delKRow = (key: number | undefined) => onChange({ ...draft, kRows: draft.kRows.filter(r => r._key !== key) });
    const editKRow = (key: number | undefined, field: string, value: string) => onChange({ ...draft, kRows: draft.kRows.map(r => r._key === key ? { ...r, [field]: value } : r) });
    const pasteKRows = (parsed: Partial<KRow>[]) => {
        const newRows = parsed.map(p => ({ _key: nextKey(), lam: numberText(p.lam), k: numberText(p.k, '0') })).filter(r => r.lam !== '');
        if (newRows.length > 0) onChange({ ...draft, kRows: [...draft.kRows, ...newRows] });
    };

    const formulaInfo = FORMULA_LATEX[draft.formulaNum];
    const coeffCount = coefficientSlots(draft);
    const changeFormula = (formulaNum: number) => onChange(withFormula(draft, formulaNum));
    // A term left empty or at 0 is dropped again on save.
    const addTerm = () => onChange(withAddedTerm(draft));
    const preview = useMemo(() => sampleDraftPreview(draft), [draft]);

    const colorIsAuto = !draft.color || draft.color === 'auto';
    const autoColor = computeDraftAutoColor(draft);
    const shownColor = colorIsAuto ? autoColor : draft.color;

    const inputStyle: CSSProperties = {
        backgroundColor: c.bg, color: c.text, border: `1px solid ${c.border}`,
        borderRadius: 3, fontSize: 11, padding: '1px 4px', outline: 'none',
        fontFamily: 'system-ui, -apple-system, sans-serif',
    };
    const labelStyle: CSSProperties = { color: c.textDim, fontSize: 11, whiteSpace: 'nowrap' };
    const sectionLabel = (text: string) => h('div', {
        style: { fontSize: 10, color: c.textDim, textTransform: 'uppercase', letterSpacing: 1, margin: '8px 0 4px' }
    }, text);

    const ctx = {
        draft, set, me, fitWords: t.dispersionFit, units: t.units, c, inputStyle, labelStyle, sectionLabel, preview,
        lambdaAxis: t.spectralAxis.lambdaShort,
        formulaInfo, coeffCount, colorIsAuto, autoColor,
        addRow, delRow, editRow, sortRows, pasteRows,
        ...fitHandlers, fitError, workingNm, suggestion,
        addKRow, delKRow, editKRow, pasteKRows, addTerm, changeFormula,
        tableHeight, setTableHeight,
    };

    // What identifies the material stays above the tab strip, and Save stays
    // below it, so both are reachable from either page.
    const tab = detailTab || 'nk';
    return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', padding: '0 12px' } },
        renderFormHeader({ draft, shownColor, set, setName, onCopy, onDelete, me, c, inputStyle }),
        renderPropertiesGrid(ctx),
        detailTabStrip({ tab, setTab: setDetailTab, me, c, wrapStyle: { margin: '0 -12px', padding: '0 12px' } }),
        h('div', { style: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' } },
            tab === 'mechanical' ? renderMechanicalTab(ctx) : renderNkTab(ctx)
        ),
        renderFormFooter({ onSave, onRevert, dirty, me, c })
    );
}
