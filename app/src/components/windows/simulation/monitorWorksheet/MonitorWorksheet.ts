/**
 * Optical monitoring worksheet: whether the design can be terminated on a
 * monitor at all, layer by layer, on the witness chips it would be run on.
 *
 * The table is the decision surface: chip assignment and monitoring wavelength
 * are edited in it. The chart under it shows the same run as the monitor sees
 * it, and the two share the window across a divider the user places, because a
 * long run needs the chart given room and a short one needs it given back.
 * See utils/monitoring/monoSim/worksheet.js for what the columns mean.
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { SplitPane } from '../../../docking/SplitPane.js';
import { ExportMenu } from '../../../ui/ExportMenu.js';
import { ResultsGrid } from '../../../ui/ResultsSection.js';
import { NoticeBadge } from '../../analysis/chrome/popover.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../../analysis/chrome/layout.js';
import { matName } from '../wizardShared.ts';
import { WorksheetChart } from './WorksheetChart.js';
import { WorksheetControls } from './WorksheetControls.js';
import { worksheetColumns } from './tableModel.js';
import { useMonitorWorksheet } from './useMonitorWorksheet.js';
import { useWorksheetExport } from './useWorksheetExport.js';
import { worksheetRows } from './worksheetRows.ts';

import type { EChartsType } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { ChartRow } from './figure.js';
import type { DockSplit } from '../../../docking/treeUtils.js';
import type { WorksheetDisplayRow } from './worksheetRows.js';
declare const React: typeof import('react');
const WorksheetGrid = ResultsGrid<WorksheetDisplayRow>;
const { createElement: h, useRef } = React;

const SPLIT_CHILDREN = [{ id: 'worksheet-table' }, { id: 'worksheet-chart' }];
type Props = { c: Palette; t: typeof en };

// A material with no index at a wavelength the worksheet needs, or one that
// resolves nowhere, is named in the user's language; any other failure shows
// its own message.
function errorLabel(error: (Error & { code?: string; materialId?: string; lambdaNm?: number }) | null, t: typeof en, resolveMat: ReturnType<typeof useMonitorWorksheet>['resolveMat']) {
    if (!error) return null;
    if (error.code === 'MATERIAL_HAS_NO_INDEX') {
        return t.monitorWorksheet.noIndex(matName(resolveMat, error.materialId!), error.lambdaNm!);
    }
    if (error.code === 'UNRESOLVED_DESIGN_MATERIAL') {
        return t.materialResolution.rowMissing(error.materialId!);
    }
    return error.message || String(error);
}

export function MonitorWorksheet(props: Props) {
    const { design } = useDesign();
    return h(Worksheet, { ...props, design, key: design.id });
}

function Worksheet({ c, t, design }: Props & { design: SavedDesign }) {
    const state = useMonitorWorksheet(design);
    const { rows, poorCount, switchingSide } = state;
    const mw = t.monitorWorksheet;
    const error = errorLabel(state.error, t, state.resolveMat);
    const dt = t.dataTable;
    const columns = worksheetColumns({
        t, c, matColorMap: state.matColorMap,
        onChip: state.setChipForStep, onLambda: state.setLambdaForStep,
    });
    const tableRows = worksheetRows(rows, state.matNames);
    const chartRef = useRef<EChartsType | null>(null);
    const exported = useWorksheetExport({ state, columns, tableRows, chartRef, t });

    return h(AnalysisWindow, { c },
        h(WorksheetControls, {
            c, t, state, exportOutput: exported,
            trailing: [
                state.chipGlassMissing && h(NoticeBadge, {
                    key: 'chip-glass', c, label: t.analysisChrome.notices,
                    notices: [{
                        label: t.materialResolution.chipGlassMissing(state.chipGlassMissing),
                        tone: 'error',
                    }],
                }),
                poorCount > 0 && h(NoticeBadge, {
                    key: 'poor', c, label: mw.poorLabel,
                    notices: [{ label: mw.poorCount(poorCount), detail: mw.poorDetail }],
                }),
                h(ExportMenu, {
                    key: 'export', drop: 'down',
                    c, enabled: !switchingSide && tableRows.length > 0,
                    items: switchingSide ? [] : exported.items,
                    copied: exported.copied, saved: exported.saved, failed: exported.failed,
                    labels: {
                        export: dt.export, copied: dt.csvCopied, saved: dt.csvSaved, failed: dt.saveFailed,
                    },
                }),
            ],
        }),
        h(PlotArea, { relative: true },
            h('div', {
                inert: switchingSide,
                style: { display: 'flex', flex: 1, minHeight: 0 },
            },
                state.stepCount ? h(SplitPane, {
                    c,
                    node: { direction: 'v', sizes: state.session.splitSizes, children: SPLIT_CHILDREN } as DockSplit,
                    onSizesChange: sizes => state.setField('splitSizes', sizes),
                    children: [error
                        ? h(CenteredMessage, { c, message: error })
                        : h(WorksheetGrid, { columns, rows: tableRows, c, fill: true }),
                    error
                        ? null
                        : h(WorksheetChart, {
                            rows: rows as ChartRow[], c, t, side: state.shownSide,
                            layersInView: state.session.layersInView, chartRef,
                        })],
                }) : h(CenteredMessage, { c, message: mw.noLayers }),
            ),
            switchingSide && h('span', {
                className: 'tf-delayed-show', role: 'status',
                style: { position: 'absolute', top: 8, right: 12, padding: '4px 8px', background: c.panel, color: c.text },
            }, mw.computing),
        ),
    );
}
