/**
 * Bar diagram of the layer thicknesses of one coating, a bar per layer in its
 * material's color, readable in nm, OT, QWOT or FWOT. On a design with
 * environments, the Environment droplist under the bars names the environment
 * the layers are listed in.
 */

import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useMaterialLambdaNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { ThicknessChart } from './ThicknessChart.js';
import { ThicknessControls } from './ThicknessControls.js';
import { useThicknessState } from './useThicknessState.js';
import { tableColumns } from './tableColumns.ts';
import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { ThicknessRow } from './thicknessModel.js';
declare const React: typeof import('react');

type Translation = typeof en;

const { createElement: h } = React;

const AXIS_BY_UNIT: Record<string, { title: (lt: Translation['layerThicknesses']) => string; suffix: (units: Translation['units']) => string }> = {
    nm:   { title: lt => lt.yPhysical, suffix: units => ` ${units.nm}` },
    OT:   { title: lt => lt.yOptical,  suffix: units => ` ${units.nm}` },
    QWOT: { title: lt => lt.yQwot,     suffix: () => '' },
    FWOT: { title: lt => lt.yFwot,     suffix: () => '' },
};

export function LayerThicknesses({ c, t }: { c: Palette; theme?: unknown; t: Translation }) {
    const lt = t.layerThicknesses;
    const dt = t.dataTable;
    const { design } = useLiveDesign();
    const state = useThicknessState(design);
    const rangeNotice = useMaterialLambdaNotice(state.shownDesign, state.lambda, t, state.setLambda, state.side);
    const columns = tableColumns(lt);
    const csv = useCsvExport(
        () => state.deferred ? null : csvFromRows(columns, state.rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_layer_thicknesses.csv`,
    );

    const axis = AXIS_BY_UNIT[state.units] || AXIS_BY_UNIT.nm!;
    return h(AnalysisWindow, { c },
        h(ThicknessControls, { c, t, lt, state, notices: [rangeNotice].filter(Boolean) }),
        h(RetainedView, { pending: state.deferred }, h(PlotArea, null,
            state.rows.length
                ? h(ThicknessChart, {
                    rows: state.rows, unit: state.units, matColorMap: state.matColorMap,
                    c, xTitle: lt.axisLayer, yTitle: axis.title(lt), valueSuffix: axis.suffix(t.units),
                })
                : h(CenteredMessage, { c, message: lt.noLayers }),
        )),
        h(BadgeRow, { c, t, design, environment: state.environment, evalBadge: false }),
        h(ResultsSection, {
            c, label: dt.results, count: state.rows.length, countLabel: dt.rowCount, pending: state.deferred,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: state.rows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(ResultsGrid<ThicknessRow>, { columns, rows: state.rows, c })),
    );
}
