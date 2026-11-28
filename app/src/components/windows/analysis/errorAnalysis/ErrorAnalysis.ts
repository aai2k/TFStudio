/**
 * Monte-Carlo manufacturing-error analysis.
 *
 * Macleod, Thin-Film Optical Filters, 5th ed., section 13.7 describes
 * Monte-Carlo analysis as an established tolerance and yield method.
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { useMaterialRangeNotice } from '../../../materials/MaterialRangeNotice.js';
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
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { MonteCarloSpec } from './monteCarloTypes.js';
declare const React: typeof import('react');
type State = ReturnType<typeof useErrorAnalysis>;
type Words = typeof en.errorAnalysis;

const { createElement: h } = React;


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

function runControls({ state, ea, c }: { state: State; ea: Words; c: Palette }) {
    const buttons = [];
    if (state.shown?.trials?.length && !state.running) {
        buttons.push(h(ActionButton, {
            key: 'trials', c, label: ea.viewTrials, title: ea.viewTrialsTip,
            onClick: () => state.setShowTrials(true),
        }));
    }
    buttons.push(state.running
        ? h(ActionButton, { key: 'run', c, label: ea.stop, onClick: state.stop })
        : h(ActionButton, { key: 'run', c, label: ea.run, onClick: state.handleRun }));
    return buttons;
}

export function ErrorAnalysis({ c, t }: { c: Palette; t: typeof en }) {
    const ea = t.errorAnalysis;
    const dt = t.dataTable;
    const { design, evalMode, updateDesign, checkpoint } = useDesign();
    const state = useErrorAnalysis({ design, evalMode, noLayersMessage: ea.noLayers });
    // The run as the window shows it: the spread in the environment the
    // droplist names (useErrorAnalysis.js shownSpread).
    const { shown: result, error, running, corridorSigma, showEnvelope } = state;
    const columns = statisticsColumns(t, state.char, corridorSigma);
    const rows = statisticsRows(result, corridorSigma);
    const { setParams } = state;
    const fixRange = ([from, to]: [number, number]) =>
        setParams(previous => ({ ...previous, lambdaStart: from, lambdaEnd: to }));
    const rangeNotice = useMaterialRangeNotice(
        state.shownDesign, state.params.lambdaStart, state.params.lambdaEnd, t, fixRange);
    const csv = useCsvExport(
        () => csvFromRows(columns, rows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_montecarlo.csv`,
    );

    // The environment shown needs a layer to perturb on the side it is scored on.
    if (!hasPerturbableLayers(state.shownDesign, state.shownMode)) {
        return h(CenteredMessage, { c, message: ea.noLayers });
    }

    return h(AnalysisWindow, { c },
        h(ErrorControls, {
            c, t, ea, state,
            trailing: runControls({ state, ea, c }),
            notices: [
                error && { label: error, tone: 'error' },
                rangeNotice,
            ].filter((notice): notice is Exclude<typeof notice, '' | null> => Boolean(notice)),
        }),
        running && h(ProgressHairline, { progress: state.progress, c }),
        h(PlotArea, null,
            result
                ? h(ErrorChart, { result, char: state.char, c, corridorSigma, showEnvelope, tr: t.errorAnalysis, lambdaAxis: t.spectralAxis.lambdaShort })
                : h(CenteredMessage, {
                    c,
                    message: running
                        ? `${ea.running}: ${state.progress.i}/${state.progress.total}`
                        : ea.clickRun,
                }),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment }),
        h(ResultsSection, {
            c, label: ea.editorTitle, summary: errorEditorSummary(state, ea, t.units),
            open: state.showEditor, setOpen: state.setShowEditor,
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
            result, design, c, t, corridorSigma, updateDesign, checkpoint,
            curve: { params: state.params, char: state.char, evalMode, environment: state.environment.views[0]!.id },
            onClose: () => state.setShowTrials(false),
        }),
    );
}
