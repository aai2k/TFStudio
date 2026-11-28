import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { WizardParams, Setup } from './model.js';
import type { Curve } from './SpectrumPlot.js';
import type { ComponentProps } from 'react';
declare const React: typeof import('react');
type FamilyRow = { notationM: number; spacerOrder: number };
type SetupView = Setup & { cavities: number; family: FamilyRow[]; bounds: { mirror: Bounds; order: Bounds }; targetPoints: { lambda: number; target: number }[] };
type Bounds = { min: number; max: number };
type Props = { p: WizardParams; set: (key: string, value: unknown) => void; c: Palette; t: typeof en; setup: SetupView | null };
type CurveView = Curve & { layers: NonNullable<ComponentProps<typeof StackBar>['layers']>; thicknessNm: number };
import { prototypeCandidate } from './model.js';
import { AxisToggle, IntField, StepHeader } from './ui.js';
import { SpectrumPlot } from './SpectrumPlot.js';
import { StackBar } from './StackBar.js';
import { useFilterCurve } from './useFilterBackend.js';

const { createElement: h, useMemo, useCallback, useEffect, useRef } = React;

// JS: src/components/windows/optimization/filterDesignWizard/StepPrototype.js
// An odd m leaves the spacers on L, an even m on H, because the spacer sits one
// position past the outer mirror and materials follow position parity. A table
// short enough to hold only one parity is offered whole rather than empty,
// since an empty table gives the user nothing to pick and no way to tell why.
function rowsForFilter(fam: FamilyRow[], spacerFilter: string) {
    const wanted = spacerFilter === 'H' ? 0 : spacerFilter === 'L' ? 1 : null;
    if (wanted === null) return fam;
    const kept = fam.filter(r => r.notationM % 2 === wanted);
    return kept.length ? kept : fam;
}

// JS: src/components/windows/optimization/filterDesignWizard/StepPrototype.js
// Typed m and k are held to the range the integer search can carry, so the
// preview can never show a prototype the search would quietly clamp away.
const clampTo = ({ min, max }: Bounds, v: number | null) => Math.max(min, Math.min(max, v as number));

// JS: src/components/windows/optimization/filterDesignWizard/StepPrototype.js
// The (m,k) table: click a row to seed the search with it. A specification no
// prototype in the search's range can meet leaves it empty, which says so
// rather than showing a bare set of column headers.
function renderFamilyTable({ rows, mSel, s, pick, c, T }: { rows: FamilyRow[]; mSel: number; s: number; pick: (m: number, k: number) => void; c: Palette; T: typeof en.filterDesign }) {
    if (!rows.length) return h('div', { style: { fontSize: 11.5, color: c.textDim, padding: '8px 0' } }, T.step4.noRows);
    return h('div', { style: { maxHeight: 200, overflowY: 'auto', border: `1px solid ${c.border}`, borderRadius: 4 } },
        h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12, color: c.text } },
            h('thead', {}, h('tr', { style: { backgroundColor: c.hover, position: 'sticky', top: 0 } },
                ['m', 'k'].map((col, i) => h('th', { key: i, style: { textAlign: 'left', padding: '5px 10px', borderBottom: `1px solid ${c.border}`, fontWeight: 600 } }, col)))),
            h('tbody', {}, rows.map((r, i) => {
                const sel = r.notationM === mSel && r.spacerOrder === s;
                return h('tr', { key: i, onClick: () => pick(r.notationM, r.spacerOrder),
                    style: { cursor: 'pointer', backgroundColor: sel ? c.accent + '33' : 'transparent' } },
                    h('td', { style: { padding: '4px 10px' } }, r.notationM),
                    h('td', { style: { padding: '4px 10px' } }, r.spacerOrder));
            }))));
}

// ── Step 4: Prototype family ──────────────────────────────────────────────────
export function StepPrototype({ p, set, c, t, setup }: Props) {
    const T = t.filterDesign;
    const N = setup?.cavities;
    const fam = setup?.family;
    const rows = useMemo(() => rowsForFilter(fam || [], p.spacerFilter), [fam, p.spacerFilter]);

    // Picking a row is what selects the design: from here on the wizard has
    // something to build, so Finish works with or without the integer search.
    // The candidate comes from the backend, so an answer that arrives after a
    // later pick is dropped.
    const picks = useRef(0);
    const pick = useCallback((m: number, k: number) => {
        set('seedMirror', m); set('seedSpacer', k);
        const mine = picks.current += 1;
        prototypeCandidate(p, N as number, m, k)
            .then(candidate => { if (mine === picks.current) set('selected', candidate); })
            .catch(() => {});
    }, [p, N, set]);

    // Reset the (m,k) pick to the strongest-mirror row whenever the FAMILY or
    // the row filter changes: new materials / λ₀ / passband width / cavity
    // count, and on first open. Keyed on a family SIGNATURE (not rows.length,
    // which doesn't change between two same-size families) so a stale (m,k)
    // from a PREVIOUSLY generated filter never lingers in the step-4 preview.
    // A manual m/k pick within the SAME family is preserved. The family arrives
    // from the backend after the change that made it, so its rows are part of the key.
    const famKey = `${p.matH}|${p.matL}|${p.substrateMaterial}|${p.lambda0_nm}|${N}|${p.passHalf_nm}|${p.passLevel}|${p.spacerFilter}`
        + `|${rows.map(r => `${r.notationM}:${r.spacerOrder}`).join(',')}`;
    useEffect(() => {
        if (rows.length) pick(rows[0]!.notationM, rows[0]!.spacerOrder);
    }, [famKey]); // eslint-disable-line

    const mSel = p.seedMirror || 8, s = p.seedSpacer || 1;
    const view = useMemo(() => (N ? { kind: 'prototype', cavities: N, mirror: mSel, spacer: s } : null), [N, mSel, s]);
    const evaluated = useFilterCurve(p, view, { withTarget: true });
    const curve = evaluated.curve as CurveView | null;
    const { failed } = evaluated;
    const stackLayers = curve?.layers || [];
    const nLayers = curve?.layerCount || 0;
    const thNm = curve?.thicknessNm || 0;
    if (!setup) return h(StepHeader, { step: 4, title: T.step4.title, c, T });
    const { mirror: mirrorBounds, order: orderBounds } = setup.bounds;

    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(StepHeader, { step: 4, title: T.step4.title, c, T }),
        h('div', { style: { display: 'flex', gap: 16 } },
            // left: table + m/k fields + spacer material
            h('div', { style: { width: 250 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text, marginBottom: 6 } }, T.step4.tableHeader),
                renderFamilyTable({ rows, mSel, s, pick, c, T }),
                // m / k direct input fields (step-4 controls)
                h('div', { style: { display: 'flex', gap: 10, marginTop: 10 } },
                    h(IntField, { label: T.step4.extMirror, value: mSel, min: mirrorBounds.min, max: mirrorBounds.max, c,
                        onChange: (v) => pick(clampTo(mirrorBounds, v), s) }),
                    h(IntField, { label: T.step4.spacerOrder, value: s, min: orderBounds.min, max: orderBounds.max, c,
                        onChange: (v) => pick(mSel, clampTo(orderBounds, v)) })),
                h('div', { style: { marginTop: 10, fontSize: 12, color: c.textDim } }, T.step4.spacerMat),
                h('div', { style: { display: 'flex', gap: 12, marginTop: 4 } },
                    [['any', T.step4.spacerAny], ['H', 'H'], ['L', 'L']].map(([v, l]) => h('label', { key: v, style: { display: 'flex', gap: 5, alignItems: 'center', fontSize: 12, color: c.text, cursor: 'pointer' } },
                        h('input', { type: 'radio', checked: p.spacerFilter === v, onChange: () => set('spacerFilter', v) }), l)))),
            // right: preview + stack bar
            h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column' } },
                h(AxisToggle, { value: p.logAxis, onChange: (v) => set('logAxis', v), c, t }),
                h(SpectrumPlot, { curve, failed, p, c, height: 240, logAxis: p.logAxis,
                    targetPoints: setup.targetPoints, targetName: T.targetSeries, lambdaAxis: t.spectralAxis.lambdaShort }),
                h(StackBar, { layers: stackLayers, c, units: t.units, height: 24 }),
                h('div', { style: { fontSize: 12, color: c.textDim, marginTop: 4 } }, `N = ${nLayers}    Th = ${thNm.toFixed(1)} ${t.units.nm}    (embedded preview)`))));
}
