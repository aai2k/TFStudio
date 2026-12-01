/**
 * T, R or A over wavelength and angle of incidence at once.
 *
 * Angle behaviour is the question a coating gets asked after its normal-
 * incidence spectrum, and reading it one angle at a time hides where a passband
 * edge actually walks off. The map answers it in one picture, and it recomputes
 * as the design changes rather than waiting to be run.
 */

import { useMaterialRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, PlotArea } from '../chrome/layout.js';
import { SurfaceChart } from '../plotEngine/charts.js';
import { surfaceColumns, surfaceRows } from '../plotEngine/resultTable.js';
import { MapControls } from './MapControls.js';
import { useWavelengthAngleMap } from './useWavelengthAngleMap.js';
import type { ComponentProps } from 'react';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type en from '../../../../constants/locales/en.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
declare const React: typeof import('react');
type Translation = typeof en;
type Colors = ComponentProps<typeof MapControls>['c'] & Palette;
type SurfaceRow = { x: number; y: number; z: number };
const SurfaceGrid = ResultsGrid<SurfaceRow>;

const { createElement: h, useCallback, useMemo } = React;

// The surface's own columns, with both axes named. Only the names differ: an
// exported angle map is read away from the window that produced it, where a
// generic x and y say nothing about which is the wavelength.
function mapColumns(t: Translation, result: ReturnType<typeof useWavelengthAngleMap>['result']) {
    const wam = t.wavelengthAngleMap;
    const [x, y, z] = surfaceColumns(t, result) as ResultsColumn<SurfaceRow>[];
    return [{ ...x!, label: wam.colLambda }, { ...y!, label: wam.colAngle }, z!];
}

export function WavelengthAngleMap({ c, t }: { c: Colors; t: Translation }) {
    const state = useWavelengthAngleMap();
    const { design } = state;
    const wam = t.wavelengthAngleMap;
    const dt = t.dataTable;
    const columns = mapColumns(t, state.result);
    // One row per grid point, and nothing bounds the grid: built once per map.
    const rows = useMemo(() => surfaceRows(state.result) as SurfaceRow[], [state.result]);
    const csv = useCsvExport(
        () => csvFromRows(columns, rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_angle_map.csv`,
    );
    // Outside a material's measured range the index is extrapolated or held
    // flat, and a map covers a whole band at once, so the warning carries the
    // range that clears it.
    const setRange = state.patch;
    const fixRange = useCallback(
        ([from, to]: [number, number]) => setRange({ lambdaStart: from, lambdaEnd: to }),
        [setRange]);
    const rangeNotice = useMaterialRangeNotice(
        state.shownDesign, state.lambdaStart, state.lambdaEnd, t, fixRange);

    return h(AnalysisWindow, { c },
        h(MapControls, { c, t, wam, state, notices: [rangeNotice].filter(Boolean) }),
        h(PlotArea, null,
            h(SurfaceChart, {
                key: state.render,
                result: state.result, spec: state.spec, design, c, t,
                prompt: wam.computingFirst,
            }),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment, cone: true }),
        h(ResultsSection, {
            c, label: dt.results, count: rows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: value => state.set('showTable', value),
            actions: h(ExportMenu, {
                c, enabled: rows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(SurfaceGrid, { columns, rows, c })),
    );
}
