/**
 * Interface Roughness / Scattering window: specular R and T of the design with
 * a transition layer 2σ thick at each rough interface, against the smooth
 * design, and the specular loss between them. Short-range roughness is a
 * graded layer, long-range roughness the Carniglia-Jensen absorbing layer.
 * Reference: Macleod, Thin-Film Optical Filters, 5th ed., §16, p. 626; the
 * model itself is in utils/physics/scattering.js.
 */

import { useMaterialRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { noLayersMessage } from '../layersForMode.js';
import { RoughnessControls, RoughnessEditor, RoughnessEditorActions } from './RoughnessControls.js';
import { ScatterChart } from './ScatterChart.js';
import { scatterColumns, scatterRows } from './tableModel.js';
import { useRoughnessScattering } from './useRoughnessScattering.js';
import type * as ReactTypes from 'react';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof ReactTypes;
type State = ReturnType<typeof useRoughnessScattering>;
type Colors = ReactTypes.ComponentProps<typeof RoughnessControls>['c'] & ReactTypes.ComponentProps<typeof BadgeRow>['c'] & ReactTypes.ComponentProps<typeof ResultsSection>['c'];
type Notice = NonNullable<ReactTypes.ComponentProps<typeof RoughnessControls>['notices']>[number];

const { createElement: h } = React;

function buildNotices({ state, t, rangeNotice }: { state: State; t: typeof en; rangeNotice: Notice | null | undefined }) {
    const rs = t.roughnessScattering;
    const notices: Notice[] = [];
    if (state.error) {
        const label = state.error === 'ANALYSIS_EVALUATION_FAILED' ? t.analysisEvaluation.failed : state.error;
        notices.push({ label, tone: 'error' });
    }
    const { calc } = state;
    const thinned = (calc?.thinned?.front.length || 0) + (calc?.thinned?.back.length || 0);
    if (thinned > 0) notices.push({ label: rs.noticeThinned(thinned) });
    // A cone's rays are oblique even about a normal axis.
    if (calc?.hasLongRange && state.oblique) notices.push({ label: rs.noticeOblique });
    if (rangeNotice) notices.push(rangeNotice);
    return notices;
}

export function RoughnessScattering({ c, t }: { c: Colors; theme?: unknown; t: typeof en }) {
    const rs = t.roughnessScattering;
    const state = useRoughnessScattering(rs);
    const { design, calc, units } = state;
    const dt = t.dataTable;
    const columns = scatterColumns(t, units, state.showCurves, calc);
    const rows = scatterRows(calc, state.showCurves);
    const { setLambdaStart, setLambdaEnd } = state;
    const fixRange = ([from, to]: [number, number]) => {
        setLambdaStart(from);
        setLambdaEnd(to);
    };
    const rangeNotice = useMaterialRangeNotice(
        state.shownDesign, state.lambdaStart, state.lambdaEnd, t, fixRange);
    const canExport = state.current && rows.length > 0;
    const csv = useCsvExport(
        () => canExport ? csvFromRows(columns, rows) : null,
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_scattering.csv`,
    );

    const emptyMessage = noLayersMessage(state.shownDesign, state.evalMode, t);
    if (emptyMessage) return h(CenteredMessage, { c, message: emptyMessage });

    return h(AnalysisWindow, { c },
        h(RoughnessControls, {
            c, t, rs, state, notices: buildNotices({ state, t, rangeNotice }),
        }),
        h(PlotArea, null,
            calc
                ? h(ScatterChart, { calc, showCurves: state.showCurves, units, c, t })
                : h(CenteredMessage, { c, message: rs.computing }),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment, cone: true }),
        h(ResultsSection, {
            c, label: rs.editorTitle, summary: `${state.nIfaces} ${rs.interfaces}`,
            open: state.showEditor, setOpen: state.setShowEditor,
            actions: h(RoughnessEditorActions, { c, rs, state }),
        }, h(RoughnessEditor, { c, rs, state, units: t.units })),
        h(ResultsSection, {
            c, label: dt.results, count: rows.length, pending: state.pending, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: canExport, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(ResultsGrid<Record<string, number | undefined>>, { columns, rows, c })),
    );
}
