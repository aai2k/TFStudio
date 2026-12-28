/**
 * Electric-field profile computed from right-partial products of the layer
 * matrices, substrate side first (computeEFieldProfile in thinFilmMath.js).
 * Reference: Macleod, Thin-Film Optical Filters, 5th ed., chapter 3, Electric
 * Field and Losses in the Admittance Diagram, Eq. 3.6.
 *
 * The settings menu chooses what the vertical axis reads and which component
 * of the field it reads; see yScale.js for the quantities and the conversion
 * between them.
 */

import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useMaterialsLambdaNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { environmentTable } from '../chrome/environmentTable.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { EFieldChart } from './EFieldChart.js';
import { EFieldControls } from './EFieldControls.js';
import { buildProfileTable } from './profileViewModel.js';
import { useEFieldState } from './useEFieldState.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
declare const React: typeof import('react');
type TableRow = Record<string, number | string | undefined>;
type Table = { columns: ResultsColumn<TableRow>[]; rows: TableRow[] };
const FieldResultsGrid = ResultsGrid<TableRow>;
const { createElement: h } = React;

const EMPTY_TABLE = { columns: [], rows: [] };

// The table: the field shown, or under All every environment's in turn.
function shownTable(state: ReturnType<typeof useEFieldState>, ef: typeof en.eField, t: typeof en) {
    if (!state.sets) return buildProfileTable(state.profile, state.pol, ef, state.display);
    return environmentTable(state.sets.map(set => ({
        env: set.env, table: buildProfileTable(set.profile, state.pol, ef, state.display),
    })), t.environments.environment);
}

export function EFieldEvaluation({ c, t }: { c: Palette; theme?: string; t: typeof en }) {
    const ef = t.eField;
    const dt = t.dataTable;
    const { design } = useLiveDesign();
    const state = useEFieldState(design);
    const table = (shownTable(state, ef, t) || EMPTY_TABLE) as Table;
    const rangeNotice = useMaterialsLambdaNotice(state.materials, state.lambda, t, state.setLambda);
    const csv = useCsvExport(
        () => csvFromRows(table.columns, table.rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_efield.csv`,
    );

    return h(AnalysisWindow, { c },
        h(EFieldControls, { c, t, ef, state, notices: [rangeNotice].filter(Boolean) }),
        h(PlotArea, null,
            h(RetainedView, { pending: state.pending }, state.profile
                ? h(EFieldChart, {
                    profileData: state.profile, sets: state.sets, pol: state.pol,
                    matColorMap: state.matColorMap, c, ef, display: state.display,
                })
                : h(CenteredMessage, { c, message: state.pending ? t.analysisEvaluation.computing : ef.noLayers })),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment, evalBadge: false }),
        h(ResultsSection, {
            c, label: dt.results, pending: state.pending, count: table.rows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: table.rows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(FieldResultsGrid, { columns: table.columns, rows: table.rows, c })),
    );
}
