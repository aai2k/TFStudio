import { ResultsSection } from '../../../ui/ResultsSection.js';
import { useRetainedResult } from '../useRetainedResult.js';
import { DataTable } from './DataTable.js';
import type { TableProps } from './DataTable.js';
import type { ComponentProps, ReactNode } from 'react';

declare const React: typeof import('react');

type Props = Omit<TableProps, 'data' | 'units' | 'c' | 'oe'> & { data: TableProps['data'] | null | undefined; c: TableProps['c'] & ComponentProps<typeof ResultsSection>['c']; t: { units: TableProps['units'] }; oe: TableProps['oe'] & { results: ReactNode; rowCount: (count: number | undefined) => ReactNode }; showTable: boolean; setShowTable: ComponentProps<typeof ResultsSection>['setOpen']; exportMenu?: ReactNode };

const { createElement: h } = React;

/**
 * The strip under the plot: the row count and the export control. The badges
 * saying what the spectrum is computed for are in the badge row above it
 * (chrome/badgeRow.js).
 */
export function ResultsPanel({
    data, pending, showCurves, yScale, spectralUnit, showTable, setShowTable, c, t, oe, exportMenu,
}: Props) {
    // Keep wavelength labels, column widths and the scroll position while the
    // selected design calculates. Only a matching reply can fill the cells.
    const grid = useRetainedResult(spectralUnit, data, pending && !data);
    return h(ResultsSection, {
        c, label: oe.results, pending, count: data?.lambda.length ?? 0, countLabel: oe.rowCount,
        open: showTable, setOpen: setShowTable,
        actions: exportMenu,
    }, grid && h(DataTable, { data: grid, pending: !data, showCurves, yScale, spectralUnit, units: t.units, c, oe }));
}
