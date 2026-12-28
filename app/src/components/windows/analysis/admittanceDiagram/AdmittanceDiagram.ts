/**
 * Admittance diagram: the locus of the stack's equivalent admittance as the
 * coating is built up layer by layer, drawn in the Y plane or in the reflection
 * coefficient plane.
 * Reference: Macleod, Thin-Film Optical Filters, chapter 3.
 */

import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useMaterialsLambdaNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { AdmittanceChart } from './AdmittanceChart.js';
import { AdmittanceControls } from './AdmittanceControls.js';
import { tableColumns } from './tableModel.js';
import { useAdmittanceDiagram } from './useAdmittanceDiagram.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { ComponentType } from 'react';
import type { TableRow } from './tableModel.js';
declare const React: typeof import('react');
const Chart = AdmittanceChart as ComponentType<{ series: ReturnType<typeof useAdmittanceDiagram>['series']; matColorMap: ReturnType<typeof useAdmittanceDiagram>['matColorMap']; matName: ReturnType<typeof useAdmittanceDiagram>['matName']; c: Palette; theme: string; t: typeof en }>;
const AdmittanceResultsGrid = ResultsGrid<TableRow>;
const { createElement: h } = React;

function plotBody({ state, ad, c, theme, t }: { state: ReturnType<typeof useAdmittanceDiagram>; ad: typeof en.admittance; c: Palette; theme: string; t: typeof en }) {
    if (state.error) return h(CenteredMessage, { c, message: ad.calcError(state.error) });
    if (!state.hasData) {
        return h(CenteredMessage, {
            c, message: state.side === 'back' ? ad.noBackLayers : ad.noLayers,
        });
    }
    return h(Chart, {
        series: state.series, matColorMap: state.matColorMap,
        matName: state.matName, c, theme, t,
    });
}

export function AdmittanceDiagram({ c, theme, t }: { c: Palette; theme: string; t: typeof en }) {
    const ad = t.admittance;
    const dt = t.dataTable;
    const { design } = useLiveDesign();
    const state = useAdmittanceDiagram(design);
    const columns = tableColumns(t, state.environment.every);
    const rangeNotice = useMaterialsLambdaNotice(state.materials, state.lambda, t, state.setLambda);
    const csv = useCsvExport(
        () => csvFromRows<TableRow>(columns, state.tableRows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_admittance.csv`,
    );

    return h(AnalysisWindow, { c },
        h(AdmittanceControls, { c, t, state, notices: [rangeNotice].filter(Boolean) }),
        h(PlotArea, null, h(RetainedView, { pending: state.pending }, plotBody({ state, ad, c, theme, t }))),
        h(BadgeRow, { c, t, design, environment: state.environment, evalBadge: false }),
        h(ResultsSection, {
            c, label: dt.results, pending: state.pending, count: state.tableRows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: state.tableRows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(AdmittanceResultsGrid, { columns, rows: state.tableRows, c })),
    );
}
