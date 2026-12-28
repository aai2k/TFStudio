/**
 * Simulates uniform thickness and refractive-index deviations, either as one
 * perturbed spectrum or as a parameter sweep corridor.
 */

import { useMaterialRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { SpecVerdict } from '../../../SpecVerdict.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { SpectrumPlot } from './SpectrumPlot.js';
import { SweepHeatmap } from './SweepHeatmap.js';
import {
    SystematicControls, SystematicEditor, SystematicEditorActions, systematicEditorHeader,
} from './SystematicControls.js';
import {
    deviationColumns, deviationRows, sweepColumns, sweepRows,
} from './tableModel.js';
import { sweepParamName } from './model.js';
import { useSystematicDeviations } from './useSystematicDeviations.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type { ComponentProps, ComponentType } from 'react';
declare const React: typeof import('react');
type State = ReturnType<typeof useSystematicDeviations>;
type Words = typeof en.systematicDeviations;
type Row = Record<string, number | null | undefined>;
const DeviationSpecVerdict = SpecVerdict as ComponentType<Omit<ComponentProps<typeof SpecVerdict>, 'designs' | 'interlayers' | 'style'>>;

const { createElement: h } = React;

function resultTable(state: State, t: typeof en) {
    if (state.mode === 'single') {
        return {
            columns: deviationColumns(t, state.channel),
            rows: deviationRows(state.baseline, state.deviated, state.channel),
        };
    }
    return {
        columns: sweepColumns(t, state.sweepChannel),
        rows: sweepRows(state.sweepResult, state.sweepChannel),
    };
}

// A material with no index at λ₀ is named in the user's language; any other
// failure shows its own message.
function errorLabel(error: unknown, sd: Words) {
    if (!error) return null;
    const detail = error as { code?: string; materialId: string; lambdaNm: number; message?: string };
    if (detail.code === 'MATERIAL_HAS_NO_INDEX') return sd.offsetNoIndex(detail.materialId, detail.lambdaNm);
    return detail.message || String(error);
}

function plotBody({ state, sd, c, lambdaAxis, units }: { state: State; sd: Words; c: Palette; lambdaAxis: string; units: typeof en.units }) {
    if (state.mode === 'single') {
        return h(SpectrumPlot, {
            baseline: state.baseline, deviated: state.deviated,
            channel: state.channel, showBaseline: state.showBaseline, c, lambdaAxis, sd,
        });
    }
    if (state.sweepResult) {
        return h(SweepHeatmap, {
            sweepData: state.sweepResult, channel: state.sweepChannel, c, lambdaAxis, units,
            paramName: sweepParamName(state.sweepResult, state.uniqueMats, sd, state.design),
        });
    }
    return h(CenteredMessage, {
        c, message: state.sweepRunning ? sd.runningMsg : sd.sweepHint,
    });
}

export function SystematicDeviations({ c, t }: { c: Palette; theme?: string; t: typeof en }) {
    const state = useSystematicDeviations();
    const { design } = state;
    const sd = t.systematicDeviations;
    const dt = t.dataTable;
    const error = errorLabel(state.computeError || state.error, sd);
    const { columns: rawColumns, rows } = resultTable(state, t);
    const columns = rawColumns as ResultsColumn<Row>[];
    const { setLambdaStart, setLambdaEnd } = state;
    const fixRange = ([from, to]: [number, number]) => {
        setLambdaStart(from);
        setLambdaEnd(to);
    };
    const rangeNotice = useMaterialRangeNotice(
        state.shownDesign, state.lambdaStart, state.lambdaEnd, t, fixRange);
    const canExport = rows.length > 0 && (state.mode !== 'single' || state.spectraCurrent);
    const csv = useCsvExport(
        () => canExport ? csvFromRows(columns, rows) : null,
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_deviations.csv`,
    );

    if (!design.frontLayers?.length && !design.backLayers?.length) {
        return h(CenteredMessage, { c, message: sd.noLayers });
    }

    return h(AnalysisWindow, { c },
        h(SystematicControls, {
            c, t, sd, state,
            notices: [
                error && { label: error, tone: 'error' },
                rangeNotice,
            ].filter((notice): notice is Exclude<typeof notice, '' | null> => Boolean(notice)),
        }),
        h(PlotArea, null, plotBody({ state, sd, c, lambdaAxis: t.spectralAxis.lambdaShort, units: t.units })),
        h(BadgeRow, { c, t, design, environment: state.environment }),
        h(ResultsSection, {
            c, ...systematicEditorHeader(state, sd),
            open: state.showEditor, setOpen: state.setShowEditor,
            actions: h(SystematicEditorActions, { c, sd, state }),
        }, h(SystematicEditor, { c, sd, state, units: t.units })),
        h(ResultsSection, {
            c, label: dt.results, count: rows.length, countLabel: dt.rowCount,
            pending: state.mode === 'single' && !state.spectraCurrent && !state.computeError,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                (state.mode === 'single' && state.specDev && design?.qualifiers?.length! > 0) && h(DeviationSpecVerdict, {
                    design, deviation: state.dev, c, t,
                    label: t.specification.specLabel,
                }),
                h(ExportMenu, {
                    c, enabled: canExport, ...csv,
                    labels: {
                        export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                        copied: dt.csvCopied, saved: dt.csvSaved,
                    },
                }),
            ),
        }, h(ResultsGrid<Row>, { columns, rows, c })),
    );
}
