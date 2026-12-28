/**
 * Stress window: what a coating does to the part it is on.
 *
 * Per film, the stress it carries, the strain energy stored in it, the factor
 * by which that energy exceeds what delaminating the interface below it would
 * cost, and the shear that peaks at the coating's edge. For the part, the
 * bending force, the radius it leaves, the centre deflection, the total strain
 * energy and the cracking parameter.
 *
 * Model and sources: Klokholm (1987), Suhir (2000), Klein (2000, 2001), with
 * the temperature bookkeeping from the Essential Macleod manual. No stress
 * model is as good as the optical one; these numbers say which design is worse
 * than which, and roughly by how much.
 */

import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { StressChart } from './StressChart.js';
import { StressControls, stressNotices } from './StressControls.js';
import { filmColumns, filmRows, wholeColumns, wholeRows } from './tableModel.js';
import { useStressAnalysis } from './useStressAnalysis.js';
import type { ComponentProps, ReactNode } from 'react';

declare const React: typeof import('react');
type Colors = ComponentProps<typeof StressControls>['c'] & ComponentProps<typeof ResultsSection>['c'] & ComponentProps<typeof StressChart>['c'];
type Words = ComponentProps<typeof StressControls>['sa'] & ComponentProps<typeof StressChart>['sa'] & Parameters<typeof filmColumns>[0] & { noLayers: string; noStress: string; wholePart: string; wholePartSummary: string; perFilm: string };
type Translation = ComponentProps<typeof StressControls>['t'] & ComponentProps<typeof BadgeRow>['t'] & { stressAnalysis: Words; units: Parameters<typeof wholeRows>[2] & ComponentProps<typeof StressChart>['units']; dataTable: { rowCount: (count: number | undefined) => ReactNode; export: string; copyCsv: string; saveCsv: string; csvCopied: string; csvSaved: string } };

const { createElement: h } = React;

export function StressAnalysis({ c, t }: { c: Colors; t: Translation; theme?: string }) {
    const sa = t.stressAnalysis;
    const dt = t.dataTable;
    const state = useStressAnalysis();
    const { design, result } = state;
    const bothSides = !!result?.bothSides;
    const columns = filmColumns(sa, bothSides);
    const rows = result ? filmRows(result.rows, sa) : [];
    const csv = useCsvExport(
        () => state.pending ? null : csvFromRows(columns, rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_stress.csv`,
    );

    if (!rows.length) return h(CenteredMessage, { c, message: sa.noLayers });

    const drawable = rows.some(row => row.stressMPa != null);
    return h(AnalysisWindow, { c },
        h(StressControls, { c, t, sa, state, notices: stressNotices(result, t) }),
        h(PlotArea, null,
            drawable
                ? h(StressChart, {
                    rows, matColorMap: result!.matColorMap, bothSides, sa, units: t.units, c,
                })
                : h(CenteredMessage, { c, message: sa.noStress }),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment }),
        h(ResultsSection, {
            c, label: sa.wholePart, pending: state.pending, summary: sa.wholePartSummary,
            open: state.showWhole, setOpen: state.setShowWhole,
        }, h(ResultsGrid<ReturnType<typeof wholeRows>[number]>, {
            columns: wholeColumns(sa), rows: wholeRows(result!.whole, sa, t.units), c, height: 130,
        })),
        h(ResultsSection, {
            c, label: sa.perFilm, pending: state.pending, count: rows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: rows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(ResultsGrid<typeof rows[number]>, { columns, rows, c })),
    );
}
