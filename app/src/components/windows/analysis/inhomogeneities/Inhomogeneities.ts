/**
 * Configures graded transition layers at coating interfaces and compares their
 * spectrum with the homogeneous design. Macleod, Thin-Film Optical Filters,
 * 5th ed., "Inhomogeneous Layers" describes the homogeneous-sublayer model.
 */

import { totalInterlayerThickness } from '../../../../utils/physics/inhomogeneity.js';
import { useMaterialRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { SpecVerdict } from '../../../SpecVerdict.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import {
    InhomogeneityControls, InhomogeneityEditor, InhomogeneityEditorActions,
} from './InhomogeneityControls.js';
import { OverlayChart } from './OverlayChart.js';
import { noLayersMessage } from '../layersForMode.js';
import { overlayColumns, overlayRows } from './tableModel.js';
import { useInhomogeneities } from './useInhomogeneities.js';
import type { ComponentProps, ComponentType } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { Inhomogeneity } from './model.js';
declare const React: typeof import('react');
type State = ReturnType<typeof useInhomogeneities>;
type Colors = ComponentProps<typeof InhomogeneityControls>['c'];
type Row = Record<string, number | null | undefined>;
const Grid = ResultsGrid<Row>;
const Verdict = SpecVerdict as ComponentType<{ design: State['design']; interlayers: Inhomogeneity; c: Colors; t: typeof en; label: string }>;

const { createElement: h } = React;

function activeInterlayerCount(inh: Inhomogeneity) {
    return [...(inh.interlayers || []), ...(inh.backInterlayers || [])]
        .filter(interlayer => interlayer.enabled !== false).length;
}

function buildNotices({ state, t, rangeNotice }: { state: State; t: typeof en; rangeNotice: ReturnType<typeof useMaterialRangeNotice> }) {
    const ih = t.inhomogeneities;
    const notices = [];
    if (state.error) {
        const label = state.error === 'ANALYSIS_EVALUATION_FAILED' ? t.analysisEvaluation.failed : state.error;
        notices.push({ label, tone: 'error' });
    }
    if (state.activeSides.includes('back') && !state.hasBack) {
        notices.push({ label: ih.noBackLayers });
    }
    if (rangeNotice) notices.push(rangeNotice);
    return notices;
}

export function Inhomogeneities({ c, t }: { c: Colors; theme?: unknown; t: typeof en }) {
    const ih = t.inhomogeneities;
    const state = useInhomogeneities(ih);
    const { design, evalMode, inh } = state;
    const dt = t.dataTable;
    const columns = overlayColumns(t, state.showCurves);
    const rows = overlayRows(state.baseline, state.perturbed, state.showCurves);
    const csv = useCsvExport(
        () => csvFromRows(columns, rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_interlayers.csv`,
    );
    const { setLambdaStart, setLambdaEnd } = state;
    const fixRange = ([from, to]: [number, number]) => {
        setLambdaStart(from);
        setLambdaEnd(to);
    };
    const rangeNotice = useMaterialRangeNotice(
        state.shownDesign, state.lambdaStart, state.lambdaEnd, t, fixRange);

    const emptyMessage = noLayersMessage(state.shownDesign, evalMode, t);
    if (emptyMessage) return h(CenteredMessage, { c, message: emptyMessage });

    return h(AnalysisWindow, { c },
        h(InhomogeneityControls, { c, t, ih, state, notices: buildNotices({ state, t, rangeNotice }) }),
        h(PlotArea, null,
            h(RetainedView, { pending: state.pending }, h(OverlayChart, {
                baseline: state.baseline, perturbed: state.perturbed,
                showCurves: state.showCurves, c, t,
            })),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment, cone: true }),
        h(ResultsSection, {
            c, label: ih.editorTitle,
            summary: `${activeInterlayerCount(inh)} ${ih.activeInterlayers} · Σ ${totalInterlayerThickness(inh).toFixed(2)} ${t.units.nm}`,
            open: state.showEditor, setOpen: state.setShowEditor,
            actions: h(InhomogeneityEditorActions, { c, ih, state }),
        }, h(InhomogeneityEditor, { c, ih, state })),
        h(ResultsSection, {
            c, label: dt.results, pending: state.pending, count: rows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                ((design?.qualifiers?.length ?? 0) > 0 && state.specInputs) && h(Verdict, {
                    design, interlayers: state.inh, c, t,
                    label: t.specification.specLabel,
                }),
                h(ExportMenu, {
                    c, enabled: rows.length > 0, ...csv,
                    labels: {
                        export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                        copied: dt.csvCopied, saved: dt.csvSaved,
                    },
                }),
            ),
        }, h(Grid, { columns, rows, c })),
    );
}
