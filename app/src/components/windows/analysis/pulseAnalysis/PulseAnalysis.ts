import type { Row } from './viewModel.js';
import type { ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { PulseAnalysisResult } from '../../../../backend/types/PulseAnalysisResult.js';
import type { PulseFailure } from '../../../../backend/types/PulseFailure.js';
declare const React: typeof import('react');
type Analysis = ReturnType<typeof usePulseAnalysis>;
type Colors = ComponentProps<typeof PulseControls>['c'];
type Text = typeof en.pulseAnalysis;
type Shown = PulseAnalysisResult | null;

/**
 * Pulse Analysis: an ultrashort pulse sent off or through the coating, against
 * the Fourier-limited pulse of the same spectrum.
 *
 * The coating's full complex coefficient is applied at every frequency
 * (utils/physics/pulsePropagation.js), so the ripple that a GDD curve makes
 * look small reaches the output. The run happens in the analysis worker; a
 * new setting cancels the run in progress.
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { rangeMaterials, uncoveredMaterialRegions } from '../../../../utils/materials/materialRange.js';
import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { materialCoverageBands } from '../../../ui/chartOptions.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { CurveEditor } from '../../dataExchange/curveEditor/CurveEditor.js';
import { PulseChart } from './PulseChart.js';
import { PulseControls } from './PulseControls.js';
import { usePulseAnalysis } from './usePulseAnalysis.js';
import { gddAxisRange } from './chartModel.js';
import { readoutParts, resultsTable } from './viewModel.js';

const { createElement: h, useEffect, useMemo, useState } = React;

const EMPTY_TABLE = { columns: [], rows: [] };

/** The words for a run the worker could not finish. */
function failureMessage(shown: PulseFailure, text: Text) {
    const message = (text.errors as Record<string, string | ((detail: string) => string)>)[shown.reason];
    return typeof message === 'function' ? message(shown.detail || '') : (message || text.errors.failed);
}

/** Why there is no plot, or null when there is one to draw. The first that applies wins. */
function blankReason({ analysis, evaluation, shown, text }: { analysis: Analysis; evaluation: Analysis['evaluation']; shown: Shown; text: Text }) {
    const reasons: [unknown, () => string | undefined][] = [
        [!analysis.hasStack, () => text.noLayers],
        [analysis.problem, () => (text.errors as unknown as Record<string, string>)[analysis.problem as string]],
        [evaluation.error, () => text.errors.failed],
        // A stopped run never finished for the settings on screen, so the
        // previous plot would describe settings that are no longer there.
        [analysis.stopped, () => text.stopped],
        [shown && !shown.valid, () => failureMessage(shown as PulseFailure, text)],
        [!shown, () => text.computing],
    ];
    const reason = reasons.find(([applies]) => applies);
    return reason ? reason[1]() : null;
}

function runNotices({ shown, session, text }: { shown: Shown; session: Analysis['session']; text: Text }) {
    if (!shown?.valid) return [];
    const notices = [];
    if (!shown.converged) notices.push({ label: text.unconverged, detail: text.unconvergedHint });
    const gdd = session.domain === 'spectrum' ? gddAxisRange(shown as unknown as Parameters<typeof gddAxisRange>[0]) : null;
    if (gdd?.outside) notices.push({ label: text.gddOffScale(gdd.outside), detail: text.gddOffScaleHint });
    if (session.side === 'whole' && Number.isFinite(shown.echoDelayFs)) {
        notices.push({ label: text.wholeEcho, detail: text.wholeEchoHint(((shown.echoDelayFs as number) / 1000).toPrecision(3)) });
    }
    return notices;
}

// The design's pulse spectrum is typed, pasted or read from a file in the
// shared curve editor, as intensity and phase against wavelength.
function SpectrumEditor({ analysis, c, t }: { analysis: Analysis; c: Colors; t: typeof en }) {
    return h(CurveEditor, {
        title: t.curveEditor.titlePulse,
        table: analysis.editorTable!,
        design: null,
        onApply: analysis.applySpectrum,
        onCancel: analysis.closeEditor,
        c, t,
    });
}

function Readout({ c, text, shown, busy }: { c: Colors; text: Text; shown: Shown; busy: boolean }) {
    const parts = shown?.valid ? readoutParts(shown.metrics as unknown as Parameters<typeof readoutParts>[0], text) : [];
    return h('div', {
        style: {
            display: 'flex', flexWrap: 'wrap', gap: '4px 18px', padding: '5px 12px',
            borderTop: `1px solid ${c.border}`, backgroundColor: c.panel,
            fontSize: 11, color: c.text, fontVariantNumeric: 'tabular-nums', flexShrink: 0,
        },
    },
        parts.map(part => h('span', { key: part }, part)),
        busy && h('span', { style: { color: c.textDim, marginLeft: 'auto' } }, text.computing),
    );
}

export function PulseAnalysis({ c, t }: { c: Colors; t: typeof en }) {
    const text = t.pulseAnalysis;
    const dt = t.dataTable;
    const { design } = useDesign();
    const analysis = usePulseAnalysis(design);
    const curveColors = useAnalysisColors('pulseAnalysis');
    const { evaluation, session } = analysis;

    // The last finished run stays on screen while the next one computes, so a
    // changed setting does not blank the plot. It goes when nothing is asked.
    const [shown, setShown] = useState<Shown>(null);
    useEffect(() => {
        if (!analysis.payload) setShown(null);
        else if (evaluation.data) setShown(evaluation.data);
    }, [analysis.payload, evaluation.data]);
    const busy = !!analysis.payload && evaluation.busy && !analysis.stopped;

    const band = shown?.valid ? shown.spectrum.bandNm : null;
    // The notice and the shading name the materials of the side computed, in
    // the environment shown.
    const shownDesign = analysis.shownDesign;
    const materials = useMemo(() => rangeMaterials(shownDesign, session.side), [shownDesign, session.side]);
    const rangeNotice = useMaterialsRangeNotice(
        materials, band?.[0] ?? session.centerWavelength, band?.[1] ?? session.centerWavelength, t);
    const materialBands = useMemo(
        () => (band ? materialCoverageBands(uncoveredMaterialRegions(materials, band as [number, number]), t.materialRange.bandLabel) : []),
        [materials, band, t],
    );
    const labels = useMemo(() => ({
        flp: text.legend.flp, input: text.legend.input, output: text.legend.output,
        inputSpectrum: text.legend.inputSpectrum, outputSpectrum: text.legend.outputSpectrum,
        // Through the whole part the curve is the part's GDD, substrate included.
        coatingGdd: session.side === 'whole' ? text.legend.partGdd : text.legend.coatingGdd,
        compensatingGdd: text.legend.compensatingGdd,
        timeAxis: text.axes.time, intensityAxis: text.axes.intensity,
        wavelengthAxis: text.axes.wavelength, spectralAxis: text.axes.spectral, gddAxis: text.axes.gdd,
    }), [text, session.side]);

    const blank = blankReason({ analysis, evaluation, shown, text });
    // The table, the readout and the export describe what the plot shows, so
    // they empty with it.
    const table = !blank && shown?.valid ? resultsTable(shown as unknown as Parameters<typeof resultsTable>[0], text, t.units) : EMPTY_TABLE;
    const csv = useCsvExport(
        () => csvFromRows(table.columns, table.rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_pulse.csv`,
    );
    const notices = [rangeNotice, ...runNotices({ shown: blank ? null : shown, session, text })]
        .filter(Boolean);

    return h(AnalysisWindow, { c },
        h(PulseControls, { c, t, text, analysis, notices, busy }),
        h(PlotArea, null,
            h('div', { style: { flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex' } },
                blank
                    ? h(CenteredMessage, { c, message: blank })
                    : h(PulseChart, {
                        view: shown as unknown as ComponentProps<typeof PulseChart>['view'], mode: session.domain, timeAxis: session.timeAxis,
                        labels, c, curveColors: curveColors as ComponentProps<typeof PulseChart>['curveColors'], materialBands,
                    }),
            ),
            h(BadgeRow, { c, t, design, environment: analysis.environment, evalBadge: false }),
            h(Readout, { c, text, shown: blank ? null : shown, busy }),
            h(ResultsSection, {
                c, label: dt.results, count: table.rows.length, countLabel: dt.rowCount,
                open: session.showTable, setOpen: value => analysis.setField(
                    'showTable', typeof value === 'function' ? value(session.showTable) : value),
                actions: h(ExportMenu, {
                    c, enabled: table.rows.length > 0, ...csv,
                    labels: {
                        export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                        copied: dt.csvCopied, saved: dt.csvSaved,
                    },
                }),
            }, h(ResultsGrid<Row>, { columns: table.columns, rows: table.rows, c })),
        ),
        analysis.editorTable && h(SpectrumEditor, { analysis, c, t }),
    );
}
