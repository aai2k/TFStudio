/**
 * Structural n(z) and k(z) step profiles sampled at one wavelength.
 */

import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useMaterialsLambdaNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { environmentTable } from '../chrome/environmentTable.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { ProfilerControls } from './ProfilerControls.js';
import { RIChart } from './RIChart.js';
import { RITotalChart } from './RITotalChart.js';
import { buildProfileTable, buildProfileViewModel } from './profileViewModel.js';
import { useProfilerState } from './useProfilerState.js';
import type { ComponentProps } from 'react';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { Profile, Region } from './profileViewModel.js';

declare const React: typeof import('react');
type Row = { z?: number; n?: number; k?: number; region?: string; unit?: string; env?: string };
type Table = { columns: ResultsColumn<Row>[]; rows: Row[] };
type Set = { env: { number: number; label: string }; profile?: Profile | null; regions?: Region[] };
type State = ReturnType<typeof useProfilerState>;

const { createElement: h } = React;

// The table: the profile shown, or under All every environment's in turn.
function shownTable(state: State, view: ReturnType<typeof buildProfileViewModel>, t: typeof en): Table {
    const own = { columns: view.tableColumns as unknown as ResultsColumn<Row>[], rows: view.tableRows };
    if (!state.sets) return own;
    return (environmentTable<ResultsColumn<Row>, Row>(state.sets.map((set: Set) => ({
        env: set.env, table: buildProfileTable(view.isTotal, set.profile, set.regions || [], t.units) as unknown as Table,
    })), t.environments.environment) || { ...own, rows: [] }) as unknown as Table;
}

export function RefractiveIndexProfiler({ c, t }: { c: Palette; theme?: unknown; t: typeof en }) {
    const rp = t.riProfile;
    const dt = t.dataTable;
    const { design } = useLiveDesign();
    const state = useProfilerState(design, rp);
    const view = buildProfileViewModel(state.side, state.profile, state.regions, t.units);
    const table = shownTable(state, view, t);
    const rangeNotice = useMaterialsLambdaNotice(state.materials, state.lambda, t, state.setLambda);
    const csv = useCsvExport(
        () => state.deferred ? null : csvFromRows<Row>(table.columns, table.rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_index_profile.csv`,
    );

    return h(AnalysisWindow, { c },
        h(ProfilerControls, { c, t, rp, state, notices: [rangeNotice].filter(Boolean) }),
        h(RetainedView, { pending: state.deferred }, h(PlotArea, null,
            view.hasProfile
                ? (view.isTotal
                    ? h(RITotalChart, {
                        regions: state.regions, sets: state.sets as ComponentProps<typeof RITotalChart>['sets'], quantity: state.quantity,
                        matColorMap: state.matColorMap, c, units: t.units,
                    })
                    : h(RIChart, {
                        profile: state.profile, sets: state.sets as ComponentProps<typeof RIChart>['sets'], quantity: state.quantity,
                        matColorMap: state.matColorMap, c, depthAxis: t.eField.xAxisTitle,
                    }))
                : h(CenteredMessage, { c, message: rp.noLayers }),
        )),
        h(BadgeRow, { c, t, design, environment: state.environment, evalBadge: false }),
        h(ResultsSection, {
            c, label: dt.results, count: table.rows.length, countLabel: dt.rowCount, pending: state.deferred,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: table.rows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(ResultsGrid<Row>, { columns: table.columns, rows: table.rows, c })),
    );
}
