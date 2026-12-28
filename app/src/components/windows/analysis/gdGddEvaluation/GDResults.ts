import { ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { CenteredMessage, PlotArea } from '../chrome/layout.js';
import { GDChart } from './GDChart.js';
import { gdGddTargetColor } from './gdTargets.js';
import type { ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { Row, buildGdGddView } from './viewModel.js';
import type { useGDGDDState } from './useGDGDDState.js';
import type { useGdGddTargetEditor } from './useGdGddTargetEditor.js';
import type { Operand } from './gdTargets.js';

declare const React: typeof import('react');
type Props = { c: Palette; t: typeof en; text: typeof en.gdgdd; state: ReturnType<typeof useGDGDDState>;
    view: ReturnType<typeof buildGdGddView>; exportMenu?: ReactNode; yRange?: (number | null)[];
    editor: ReturnType<typeof useGdGddTargetEditor>; materialBands?: { x0: number; x1: number; label?: string }[] };

const { createElement: h, useMemo } = React;

// Stable identity for "no targets", so hiding them does not re-plot every frame.
const EMPTY_TARGETS: Operand[] = [];

/**
 * The plot, the row under it with the Environment droplist on a design with
 * environments, and the Results strip.
 */
export function GDResults({ c, t, text, state, view, exportMenu, yRange, editor, materialBands }: Props) {
    const dt = t.dataTable;
    // The editor sizes a point target's handle against the plotted span. A
    // fresh range object on every render would rebuild the handles each frame.
    const lamRange = useMemo(() => ({
        min: Math.min(state.lamStart, state.lamEnd), max: Math.max(state.lamStart, state.lamEnd),
    }), [state.lamStart, state.lamEnd]);
    // Editing shows the targets whatever the switch says: what can be picked
    // up has to be on the plot.
    const targets = state.showTargets || editor.editMode ? state.targets : EMPTY_TARGETS;
    return h(PlotArea, null,
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex' } },
            h(RetainedView, { pending: state.pending }, view.plotData && view.plotData.lambda.length
                ? h(GDChart, {
                    data: view.plotData, sets: 'sets' in view ? view.sets : undefined, meta: view.meta,
                    refLambda: state.refLam, showRef: state.showRef, c,
                    targets, yRange,
                    yInterval: state.yAuto ? view.autoRange?.interval : undefined,
                    xLabel: t.spectralAxis.nm, materialBands,
                    editMode: editor.editMode, editTool: editor.editTool, lamRange,
                    drawColor: gdGddTargetColor(state.target),
                    onCreate: editor.onCreate, onEdit: editor.onEdit, onDelete: editor.onDelete,
                })
                : h(CenteredMessage, { c, message: state.pending ? t.analysisEvaluation.computing : text.noLayers })),
        ),
        h(BadgeRow, { c, t, environment: state.environment, evalBadge: false }),
        h(ResultsSection, {
            c, label: dt.results, pending: state.pending, count: view.tableRows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable, actions: exportMenu,
        }, h(ResultsGrid<Row>, { columns: view.tableColumns, rows: view.tableRows, c })),
    );
}

export { CenteredMessage };
