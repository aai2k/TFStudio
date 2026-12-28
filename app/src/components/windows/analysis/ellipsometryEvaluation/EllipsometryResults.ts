import { ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { CenteredMessage, PlotArea } from '../chrome/layout.js';
import { EllipsometryChart } from './EllipsometryChart.js';
import type { ComponentProps, ReactNode } from 'react';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type { EllipsometryView } from '../../../../backend/types/EllipsometryView.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Sweep = { x: EllipsometryView['x']; psi: EllipsometryView['psiDeg']; delta: EllipsometryView['deltaDeg'] };
type Environment = { number: number; label: string };
type Set = { env: Environment; data: Sweep };
type Row = { x: number; [key: string]: number | null | undefined };
type Table = { columns: ResultsColumn<Row>[]; rows: Row[] };
type State = { data: Sweep | null; sets: Set[] | null; mode: string; showPsi: boolean; showDelta: boolean;
    environment: ComponentProps<typeof BadgeRow>['environment']; showTable: boolean;
    current: boolean; busy: boolean; error: string | null;
    setShowTable: ComponentProps<typeof ResultsSection>['setOpen'] };
type Props = { c: Palette; t: typeof en; text: typeof en.ellipsometry; state: State; table: Table;
    hasData: boolean; overlays: ComponentProps<typeof EllipsometryChart>['overlays']; xLabel: string; exportMenu?: ReactNode };

const { createElement: h } = React;

/**
 * The table of one sweep, or under All, when `sets` holds each environment's
 * sweep as `{ env, data }`, Ψ and Δ of each environment in columns named after
 * it, every environment computed on the one grid.
 */
export function buildEllipsometryTable(mode: string, data: Sweep | null, xLabels: { lambda: string; aoi: string }, sets: Set[] | null = null): Table {
    const xColumn = mode === 'spectral'
        ? { key: 'x', label: xLabels.lambda, align: 'left' as const, fmt: (value: number | null | undefined) => value!.toFixed(2) }
        : { key: 'x', label: xLabels.aoi, align: 'left' as const, fmt: (value: number | null | undefined) => value!.toFixed(2) };
    // The first sweep's columns are psi and delta; under All each later
    // environment's carry its place in the list, psi1 and delta1 for the second.
    const parts = sets || [{ env: null, data }];
    const key = (name: string, k: number) => (k ? `${name}${k}` : name);
    const suffix = (env: Environment | null) => (env ? ` (${env.label})` : '');
    const formatAngle = (value: number | null | undefined) => value == null ? '' : value.toFixed(4);
    const columns: ResultsColumn<Row>[] = [
        xColumn,
        ...parts.flatMap(({ env }, k) => [
            { key: key('psi', k), label: `Ψ (°)${suffix(env)}`, fmt: formatAngle },
            { key: key('delta', k), label: `Δ (°)${suffix(env)}`, fmt: formatAngle },
        ]),
    ];
    const rows = (data && data.x)
        ? data.x.map((x, index) => {
            const row: Row = { x };
            parts.forEach((part, k) => {
                row[key('psi', k)] = part.data!.psi[index];
                row[key('delta', k)] = part.data!.delta[index];
            });
            return row;
        })
        : [];
    return { columns, rows };
}

/**
 * The plot, the row under it with the Environment droplist on a design with
 * environments, and the Results strip.
 */
export function EllipsometryResults({ c, t, text, state, table, hasData, overlays, xLabel, exportMenu }: Props) {
    const dt = t.dataTable;
    const empty = state.error ? t.analysisEvaluation.failed : state.busy ? t.analysisEvaluation.computing : text.noLayers;
    return h(PlotArea, null,
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex' } },
            h(RetainedView, { pending: !state.current && !hasData }, hasData
                ? h(EllipsometryChart, {
                    data: state.data, sets: state.sets, c, overlays, xLabel, spectral: state.mode === 'spectral', names: t.legendNames,
                    show: { psi: state.showPsi, delta: state.showDelta },
                })
                : h(CenteredMessage, { c, message: empty })),
        ),
        h(BadgeRow, { c, t, environment: state.environment, evalBadge: false }),
        h(ResultsSection, {
            c, label: dt.results, count: table.rows.length, pending: !state.current, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable, actions: exportMenu,
        }, h(ResultsGrid<Row>, { columns: table.columns, rows: table.rows, c })),
    );
}

export { CenteredMessage };
