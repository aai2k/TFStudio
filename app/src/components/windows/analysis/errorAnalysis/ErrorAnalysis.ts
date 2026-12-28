/**
 * Monte-Carlo manufacturing-error analysis.
 *
 * Macleod, Thin-Film Optical Filters, 5th ed., section 13.7 describes
 * Monte-Carlo analysis as an established tolerance and yield method.
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { useMaterialLambdaNotice, useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { ActionButton } from '../chrome/controls.js';
import { AnalysisWindow, CenteredMessage, PlotArea, ProgressHairline } from '../chrome/layout.js';
import { ErrorChart } from './ErrorChart.js';
import { ErrorControls, ErrorEditor, errorEditorSummary } from './ErrorControls.js';
import { statisticsColumns, statisticsRows } from './resultTable.js';
import { TrialsModal } from './TrialsModal.js';
import { hasPerturbableLayers } from './trialModel.js';
import { chip, formatYieldInterval, yieldColor } from './ui.js';
import { useErrorAnalysis } from './useErrorAnalysis.js';
import { monteCarloDelayRange } from './viewModel.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { MonteCarloSpec } from './monteCarloTypes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type State = ReturnType<typeof useErrorAnalysis>;
type Words = typeof en.errorAnalysis;

const { createElement: h, useMemo } = React;


/** How many trials met the design's spec, and which qualifier failed the most. */
function SpecStatus({ spec, c, ea }: { spec: MonteCarloSpec; c: Palette; ea: Words }) {
    const yieldValue = spec.yield;
    const color = yieldColor(c, yieldValue);
    const failures = (spec.perQualifier || [])
        .filter(qualifier => qualifier.failRate > 0)
        .sort((a, b) => b.failRate - a.failRate);
    // The interval says whether two runs' yields differ by more than sampling.
    const interval = spec.yieldInterval ? ` (${formatYieldInterval(spec.yieldInterval, 0)})` : '';
    return h('span', {
        style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    },
        h('span', { style: { color, fontWeight: 600, fontSize: 11 }, title: ea.yieldIntervalTip },
            `${ea.specYield}: ${yieldValue == null ? '—' : `${(yieldValue * 100).toFixed(0)}%`}${interval}`),
        ...failures.map((failure, index) => chip(
            `✗ ${failure.label} ${(failure.failRate * 100).toFixed(0)}%`, '#ef5350',
            `${failure.label}: ${(failure.failRate * 100).toFixed(0)}%`, index)),
        failures.length === 0 && chip(ea.specAllPass, c.success, null, 'allpass'),
    );
}

function runControls({ state, ea, c, hasLayers }: { state: State; ea: Words; c: Palette; hasLayers: boolean }) {
    const buttons = [];
    if (state.result?.trials?.length && !state.sampling) {
        buttons.push(h(ActionButton, {
            key: 'trials', c, label: ea.viewTrials, title: ea.viewTrialsTip,
            onClick: () => state.setShowTrials(true),
        }));
    }
    if (state.retryView) {
        buttons.push(h(ActionButton, {
            key: 'view', c, label: ea.evaluateView, title: ea.evaluateViewHint, onClick: state.retryView,
        }));
    }
    buttons.push(state.running
        ? h(ActionButton, { key: 'run', c, label: ea.stop, onClick: state.stop })
        : h(ActionButton, { key: 'run', c, label: ea.run, onClick: state.handleRun, disabled: !hasLayers }));
    return buttons;
}

function useViewMaterialNotice(state: State, t: typeof en) {
    const { view, shownDesign, setParams } = state;
    const field = view.kind === 'field';
    const materials = useMemo(() => rangeMaterials(shownDesign, view.side), [shownDesign, view.side]);
    const range = useMaterialsRangeNotice(materials, field ? NaN : view.lambdaStart, field ? NaN : view.lambdaEnd, t,
        ([from, to]) => setParams(view.kind === 'delay' ? { delayStart: from, delayEnd: to } : { lambdaStart: from, lambdaEnd: to }));
    const wavelength = useMaterialLambdaNotice(shownDesign, field ? view.wavelengthNm : NaN, t,
        fieldWavelength => setParams({ fieldWavelength }), view.side);
    return field ? wavelength : range;
}

export function ErrorAnalysis({ c, t, onCreateDesign }: { c: Palette; t: typeof en; onCreateDesign?: (design: SavedDesign) => Promise<string | null> | undefined }) {
    const ea = t.errorAnalysis;
    const dt = t.dataTable;
    const { design, evalMode, updateDesign } = useDesign();
    const state = useErrorAnalysis({ design, evalMode, noLayersMessage: ea.noLayers });
    const { result, error, running, sampling, progress, corridorSigma, showEnvelope } = state;
    const selectedView = sampling ? undefined : state.selectedView;
    const columns = statisticsColumns(t, selectedView, corridorSigma);
    const rows = statisticsRows(selectedView, corridorSigma);
    const rangeNotice = useViewMaterialNotice(state, t);
    const axisRange = useMemo(() => monteCarloDelayRange(selectedView, corridorSigma, showEnvelope), [selectedView, corridorSigma, showEnvelope]);
    const csv = useCsvExport(
        () => csvFromRows(columns, rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_montecarlo_${state.view.kind}.csv`,
    );

    const hasLayers = hasPerturbableLayers(design, 'total');
    let message = ea.clickRun;
    if (state.retryView) message = ea.evaluateViewHint;
    if (state.environmentNotRecorded) message = state.unavailableEnvironment ?? ea.environmentNotRecorded;
    if (!hasLayers || !state.viewAvailable) message = state.view.kind === 'field' ? t.eField.noLayers : ea.noLayers;
    const stage = progress?.stage;
    const stageLabel = stage === 'delayGrid' ? ea.findingDelayFeatures : ea.evaluatingDelayTrials;
    const shownProgress = progress && { i: progress.stageDone ?? progress.i, total: progress.total };
    if (shownProgress) {
        const label = stage ? stageLabel : sampling ? ea.running : ea.evaluatingView;
        message = `${label} · ${shownProgress.i}/${shownProgress.total}`;
    }

    return h(AnalysisWindow, { c },
        h(ErrorControls, {
            c, t, ea, state, axisRange,
            trailing: runControls({ state, ea, c, hasLayers }),
            notices: [
                error && { label: error, tone: 'error' },
                rangeNotice,
            ].filter((notice): notice is Exclude<typeof notice, '' | null | undefined> => Boolean(notice)),
        }),
        shownProgress && h(ProgressHairline, { progress: shownProgress, c }),
        h(PlotArea, null,
            selectedView
                ? h(ErrorChart, { result: selectedView, snapshot: result?.snapshot, c, t, corridorSigma, showEnvelope, yRange: state.manualRange ?? axisRange?.range })
                : h(CenteredMessage, { c, message }),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment, evalBadge: false }),
        h(ResultsSection, {
            c, label: ea.editorTitle, summary: errorEditorSummary(state, ea, t.units),
            open: state.showEditor, setOpen: state.setShowEditor, tour: 'errors',
        }, h(ErrorEditor, { c, ea, state, units: t.units })),
        h(ResultsSection, {
            c, label: dt.results, count: rows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                result?.spec && !running && h(SpecStatus, { spec: result.spec, c, ea }),
                h(ExportMenu, {
                    c, enabled: rows.length > 0, ...csv,
                    labels: {
                        export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                        copied: dt.csvCopied, saved: dt.csvSaved,
                    },
                }),
            ),
        }, h(ResultsGrid<(typeof rows)[number]>, { columns, rows, c })),
        state.showTrials && result?.trials && h(TrialsModal, {
            result, selectedView, currentDesign: design, c, t, corridorSigma, updateDesign, onCreateDesign,
            environment: state.environmentId,
            onClose: () => state.setShowTrials(false),
        }),
    );
}
