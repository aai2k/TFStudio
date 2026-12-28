/**
 * Reflection ellipsometry, rho = r_p / r_s = tan(Psi) exp(i Delta).
 * Macleod, Thin-Film Optical Filters, 5th ed., p. 553 and Eq. (16.2).
 *
 * On a design with environments, the Environment droplist under the plot picks
 * the environment computed, or All, which draws Ψ and Δ of each environment
 * that is on in its own colour and gives each its own columns in the table
 * (useEllipsometryEvaluation.js).
 */

import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import {
    useMaterialsLambdaNotice, useMaterialsRangeNotice,
} from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows } from '../../../ui/ResultsSection.js';
import { AnalysisWindow } from '../chrome/layout.js';
import { EllipsometryControls } from './EllipsometryControls.js';
import { buildEllipsometryTable, EllipsometryResults } from './EllipsometryResults.js';
import { measuredEllipsometryOverlays, sideSummary } from './model.js';
import { useEllipsometryEvaluation } from './useEllipsometryEvaluation.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');

const { createElement: h, useCallback } = React;

export function EllipsometryEvaluation({ c, t }: { c: Palette; theme?: unknown; t: typeof en }) {
    const text = t.ellipsometry;
    const dt = t.dataTable;
    const { design } = useLiveDesign();
    const state = useEllipsometryEvaluation(design);
    const curveColors = useAnalysisColors('ellipsometryEvaluation');
    const table = buildEllipsometryTable(state.mode, state.data, {
        lambda: t.spectralAxis.lambdaShort, aoi: t.spectrumExchange.aoiLabel,
    }, state.sets);
    const spectral = state.mode === 'spectral';
    const { setLambdaStart, setLambdaEnd } = state;
    const fixRange = useCallback(([from, to]: [number, number]) => {
        setLambdaStart(from);
        setLambdaEnd(to);
    }, [setLambdaStart, setLambdaEnd]);
    // The spectral sweep has a range to pull in; the angular one holds a single
    // wavelength, which is moved onto covered data instead. Both name only the
    // materials of the side computed, in every environment shown.
    const { materials } = state;
    const spanNotice = useMaterialsRangeNotice(
        materials, state.lambdaStart, state.lambdaEnd, t, fixRange);
    const lambdaNotice = useMaterialsLambdaNotice(materials, state.lambdaNm, t, state.setLambdaNm);
    const rangeNotice = spectral ? spanNotice : lambdaNotice;
    const csv = useCsvExport(
        () => state.current ? csvFromRows(table.columns, table.rows) : null,
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_ellipsometry.csv`,
    );

    const summary = sideSummary(design, state.side);
    const hasData = !!(summary.validLayers.length && state.data && state.data.x.length);
    return h(AnalysisWindow, { c },
        h(EllipsometryControls, {
            c, t, text, state, curveColors, notices: [rangeNotice].filter(Boolean),
        }),
        h(EllipsometryResults, {
            c, t, text, state, table, hasData,
            xLabel: spectral ? t.spectralAxis.nm : text.aoiAxis,
            overlays: measuredEllipsometryOverlays(design, {
                mode: state.mode, side: state.side,
                showPsi: state.showPsi, showDelta: state.showDelta,
                deltaConvention: state.deltaConvention,
            }, t.legendNames),
            exportMenu: h(ExportMenu, {
                c, enabled: state.current && table.rows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }),
    );
}
