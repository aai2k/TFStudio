/**
 * Integral Values - weighted averages of T(lambda), R(lambda), and A(lambda).
 * Spectrum evaluation follows the active surface mode and cone configuration;
 * weighting and integration are implemented in the physics utility modules.
 * On a design with environments, the Environment droplist under the plot picks
 * the environment computed, or All, which lists each integral in every
 * environment that is on and draws each environment's curve in its colour.
 */

import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { weightingText } from '../../../../utils/physics/integralValues/builtinWeightings.js';
import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { IntegralControls } from './Controls.js';
import { CustomIntegralDialog } from './CustomIntegralDialog.js';
import { OverlayChart } from './OverlayChart.js';
import { ResultsTable } from './ResultsTable.js';
import { CurveEditor } from '../../dataExchange/curveEditor/CurveEditor.js';
import { tableFromWeights } from '../../dataExchange/curveEditor/curveTable.js';
import { pointsFromTable } from '../../dataExchange/curveEditor/curveApply.js';
import { noLayersMessageIn } from '../layersForMode.js';
import { exportColumns, exportRows } from './exportModel.js';
import { useIntegralValues } from './useIntegralValues.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ComponentProps, ComponentType } from 'react';
declare const React: typeof import('react');
type Model = ReturnType<typeof useIntegralValues>;
const WeightCurveEditor = CurveEditor as ComponentType<Omit<ComponentProps<typeof CurveEditor>, 'conditions' | 'blockCount'>>;

const { createElement: h } = React;

function editorTable(model: Model) {
    if (model.editor.target === 'source') return model.draft!.source.table;
    if (model.editor.target === 'detector') return model.draft!.detector.table;
    return null;
}

function editorLabel(model: Model, iv: typeof en.integralValues) {
    if (model.editor.target === 'source') return iv.source;
    if (model.editor.target === 'detector') return iv.detector;
    return '';
}

// A custom source or detector is typed or pasted in the shared curve editor,
// as a weight against wavelength.
function WeightingEditor({ model, c, t }: { model: Model; c: Palette; t: typeof en }) {
    const close = () => model.setEditor({ open: false, target: null });
    return h(WeightCurveEditor, {
        title: t.curveEditor.titleWeight(editorLabel(model, t.integralValues)),
        table: tableFromWeights(editorTable(model)),
        design: null,
        onApply: table => model.applyTable(pointsFromTable(table)),
        onCancel: close,
        c, t,
    });
}

// The weighting a value comes from is the caption the plot needs, and the title
// sits in margin the chart already reserves rather than costing another band.
function chartTitle(selected: Model['selected'], tr: typeof en.integralValues.weightings) {
    if (!selected) return '';
    return `${selected.label}: ${selected.char}(λ) × ${weightingText(selected.weighting, tr).label}`;
}

export function IntegralValues({ c, theme, t }: { c: Palette; theme?: string; t: typeof en }) {
    const iv = t.integralValues;
    const dt = t.dataTable;
    const { design } = useLiveDesign();
    const model = useIntegralValues(design);
    const colors = useAnalysisColors('integralValues');
    const columns = exportColumns(t, model.sets);
    const rows = exportRows(model.integrals, model.sets || model.results, t.units);
    const { setParams } = model;
    const fixRange = ([from, to]: [number, number]) => setParams({ lambdaStart: from, lambdaEnd: to });
    const rangeNotice = useMaterialsRangeNotice(
        model.materials, model.params.lambdaStart, model.params.lambdaEnd, t, fixRange);
    const csv = useCsvExport(
        () => model.current ? csvFromRows(columns, rows) : null,
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_integrals.csv`,
    );

    const emptyMessage = noLayersMessageIn(model.environment.views, t);
    if (emptyMessage) return h(CenteredMessage, { c, message: emptyMessage });

    return h(AnalysisWindow, { c },
        h(IntegralControls, { c, t, model, notices: [
            model.evaluationError && {
                label: model.coneActive ? t.analysisEvaluation.failed : iv.spectrumFailed, tone: 'error',
            },
            rangeNotice,
        ].filter((notice): notice is Exclude<typeof notice, '' | null> => Boolean(notice)) }),
        h(PlotArea, null,
            model.spectrum && model.selected
                ? h(OverlayChart, {
                    spectrum: model.spectrum, sets: model.sets, char: model.selected.char,
                    weighting: model.selected.weighting, title: chartTitle(model.selected, iv.weightings),
                    minMaxMarks: model.selectedResult, lambdaAxis: t.spectralAxis.lambdaShort, labels: iv, units: t.units, c, theme,
                })
                : h(CenteredMessage, { c, message: iv.computing }),
        ),
        h(BadgeRow, { c, t, design, environment: model.environment, cone: true }),
        h(ResultsSection, {
            c, label: dt.results, count: rows.length, pending: model.pending, countLabel: dt.rowCount,
            open: model.showTable, setOpen: model.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: model.current && rows.length > 0, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        },h(ResultsTable, {
            integrals: model.integrals, results: model.results, sets: model.sets, colors,
            selectedKey: model.selKey, setSelectedKey: model.setSelKey,
            onEdit: key => model.openCustom(key, iv.customParts), onRemove: model.onRemoveCustom, c, t,
        })),
        // The curve editor a table is typed in opens over the dialog, so it is drawn after it.
        model.draft && h(CustomIntegralDialog, { c, t, model }),
        model.editor.open && h(WeightingEditor, { model, c, t }),
    );
}
