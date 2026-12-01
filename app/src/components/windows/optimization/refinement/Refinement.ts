import { cycleLimit } from '../../../../utils/refinement/methods.js';
import { useRefinement } from './useRefinement.js';
import { MFTable } from '../meritFunctionEditor/mfTable/MFTable.js';
import { ControlBar, refinementEvalBadge } from './ControlBar.js';
import { HistoryPanel } from './HistoryPanel.js';
import { MFTrendPlot } from './MFTrendPlot.js';
import { phaseOperandScopeNotice } from '../phaseOperandScope.js';
import { useMeritRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { operandBandLevels } from '../../../../utils/physics/optimizer.js';
import { useTableEnvironments } from '../meritFunctionEditor/mfTable/tableEnvironments.js';
import { useReportWindowProgress, windowProgressOf } from '../../windowProgress.js';
import type { ComponentProps, ComponentType } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
const Bar = ControlBar as ComponentType<ComponentProps<typeof ControlBar> & { omf?: number | null; omfBest?: number | null }>;
const Trend = MFTrendPlot as ComponentType<ComponentProps<typeof MFTrendPlot> & { theme?: unknown }>;

const { createElement: h } = React;

// ── Main Refinement window ────────────────────────────────────────────────────

export function Refinement({ c, theme, t }: { c: Palette; theme?: unknown; t: typeof en }) {
    const r = useRefinement({ t });
    const singleRun = r.method !== 'all' && r.method !== 'dls-multi';
    const limit = cycleLimit(r.cycles);
    useReportWindowProgress(windowProgressOf(r.running, singleRun && limit !== null ? { done: r.iter, total: limit } : null));
    const environments = useTableEnvironments(r.design, t.meritFunctionEditor);
    const scopeNotice = phaseOperandScopeNotice(r.design, r.operands, t.meritFunctionEditor);
    const rangeNotice = useMeritRangeNotice(r.design as Parameters<typeof useMeritRangeNotice>[0], t);

    return h('div', {
        style: {
            display: 'flex', flexDirection: 'column', height: '100%',
            background: c.bg, color: c.text,
            fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden'
        }
    },
        h(Bar, {
            running: r.running, otherWriter: r.otherWriter, iter: r.iter, mf: r.mf, mfBest: r.mfBest, mfInitial: r.mfInitial,
            mfProvisional: r.mfProvisional, evaluating: r.evaluating,
            omf: r.omf, omfBest: r.omfBest, canReset: r.canReset,
            method: r.method, nRestarts: r.nRestarts, perturbPct: r.perturbPct, restartIdx: r.restartIdx,
            cycles: r.cycles, stopReason: r.stopReason, seed: r.seed,
            surfaceMode: r.design?.surfaceMode || 'front_only',
            ...refinementEvalBadge(r.design, t),
            onRun: r.onRun, onStop: r.onStop, onReset: r.onReset, onBest: r.onBest,
            onMethod: r.onMethod, onNRestarts: r.onNRestarts, onPerturbPct: r.onPerturbPct, onCycles: r.onCycles,
            onSeed: r.onSeed,
            t, c,
        }),

        // Operand table — full width, takes all available space
        h('div', {
            style: {
                flex: 1, minHeight: 0,
                display: 'flex', flexDirection: 'column',
                background: c.panel, overflow: 'hidden'
            }
        },
            h(MFTable, {
                operands: r.operands as ComponentProps<typeof MFTable>["operands"], computed: r.computed,
                evaluationErrors: r.evaluationErrors,
                bandLevels: operandBandLevels(r.computed),
                provisional: r.provisional,
                environments, environmentValues: r.environmentValues as ComponentProps<typeof MFTable>["environmentValues"],
                selectedId: r.selectedId as ComponentProps<typeof MFTable>["selectedId"],
                notices: [scopeNotice && { label: scopeNotice }, rangeNotice].filter(Boolean) as ComponentProps<typeof MFTable>["notices"],
                noOperandsMsg: t.refinement.noOperands,
                onSelect: r.setSelectedId,
                onEdit:   r.onEdit,
                onEditMany: r.onEditMany,
                onAdd:    r.onAdd as ComponentProps<typeof MFTable>["onAdd"],
                onInsertAt: r.onInsertAt,
                onDuplicate: r.onDuplicate,
                onDelete: r.onDelete,
                onMoveUp: r.onMoveUp,
                onMoveDown: r.onMoveDown,
                showToolbar: false,
                c, t
            })
        ),

        // Compact MF trend plot strip — only shown when running or has history
        r.plotHistory.length > 0 && h('div', {
            style: {
                height: 118, flexShrink: 0,
                borderTop: `1px solid ${c.border}`,
                padding: '2px 4px', background: c.bg, overflow: 'hidden'
            }
        },
            h(Trend, { history: r.plotHistory, c, theme, t })
        ),

        h(HistoryPanel, {
            entries: r.histEntries, selectedId: r.selectedHistoryId,
            onSelect: r.onSelectHistory, onRestore: r.onRestore, c, t,
        })
    );
}
