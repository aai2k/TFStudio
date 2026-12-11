import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu } from '../../../ui/ExportMenu.js';
import { useOpticalEvaluation } from './useOpticalEvaluation.js';
import { ControlBar } from './ControlBar.js';
import { TargetToolbar } from './TargetToolbar.js';
import { ChartPanel } from './ChartPanel.js';
import { ResultsPanel } from './ResultsPanel.js';
import { AnalysisWindow } from '../chrome/layout.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');

const { createElement: h, useCallback } = React;

export function OpticalEvaluation({ c, theme, t }: { c: Palette; theme?: unknown; t: typeof en }) {
    const state = useOpticalEvaluation();
    const [measure, setMeasure] = React.useState(false);
    const { setParams } = state;
    const fixRange = useCallback(
        ([from, to]: [number, number]) => setParams({ lambdaStart: from, lambdaEnd: to }),
        [setParams]);
    // The materials of every environment the window shows.
    const rangeNotice = useMaterialsRangeNotice(
        state.rangeMaterials, state.params.lambdaStart, state.params.lambdaEnd, t, fixRange);
    const oe = t.opticalEval;
    const exportMenu = h(ExportMenu, {
        c, enabled: !!state.exportData,
        copied: state.copied, copyCSV: state.copyCSV,
        saved: state.saved, saveCSV: state.saveCSV,
        labels: {
            export: oe.export, copyCsv: oe.copyCsv, saveCsv: oe.saveCsv,
            copied: oe.csvCopied, saved: oe.csvSaved,
        },
    });
    const props = {
        ...state, c, theme, t, oe, measure, setMeasure, hasSpectrum: !!state.data,
        notices: [rangeNotice].filter(Boolean),
        exportMenu,
    };
    return h(AnalysisWindow, { c },
        h(ControlBar, props),
        h(TargetToolbar, { ...props, params: state.plottedGrid }),
        h(ChartPanel, { ...props, key: state.design.id }),
        h(BadgeRow, { ...props, cone: true }),
        h(ResultsPanel, props),
    );
}
