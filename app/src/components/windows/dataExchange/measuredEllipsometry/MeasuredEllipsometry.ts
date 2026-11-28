/**
 * Imports measured Ψ and Δ from a spectroscopic ellipsometer, turns a pair
 * into merit targets the design can be fitted to, and exports measured or
 * calculated Ψ/Δ as CSV.
 *
 * Separate from Measured Spectra because an ellipsometric measurement is not a
 * photometric one: it has no percent scale, no polarization to pick, it is
 * meaningless without an angle of incidence, and its Δ carries a sign
 * convention that differs between instruments.
 */

import { ExportTab } from './ExportTab.js';
import { ImportTab } from './ImportTab.js';
import { fitDialogText } from './fitModel.js';
import { useMeasuredEllipsometry } from './useMeasuredEllipsometry.js';
import { MeasuredFitDialog } from '../spectrumExchange/MeasuredFitDialog.js';
import { AnalysisWindow, ControlRow } from '../../analysis/chrome/layout.js';
import { ReportAndNotices } from '../chrome/actionStatus.js';
import { TabBtn } from '../chrome/panel.js';
import { CurveEditor } from '../curveEditor/CurveEditor.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ComponentType } from 'react';
declare const React: typeof import('react');
// The shared dialog reads only the fit fields, which both importers provide.
type FitController = Pick<ReturnType<typeof useMeasuredEllipsometry>, 'fitDialogCurve' | 'fitConfig' | 'setFitOption' | 'fitSnapshot' | 'onCreateFitOperand' | 'closeFitDialog' | 'missingMaterialIds'>;
const EllipsometryFitDialog = MeasuredFitDialog as ComponentType<{ controller: FitController; c: Palette; sx: typeof en.spectrumExchange; units: typeof en.units }>;

const { createElement: h, useMemo } = React;

export function MeasuredEllipsometry({ c, t }: { c: Palette; t: typeof en }) {
    const mx = t.measuredEllipsometry;
    const fitText = useMemo(() => fitDialogText(t), [t]);
    const controller = useMeasuredEllipsometry(mx, t.spectralAxis.nm, fitText, t.curveEditor);
    const notices = controller.cosDeltaCurve
        ? [{ label: mx.cosDeltaWarning(controller.cosDeltaCurve.name), tone: 'warning' }]
        : [];
    const tabProps = { controller, c, mx, ce: t.curveEditor, units: t.units };

    return h(AnalysisWindow, { c },
        h(ControlRow, { c },
            h(TabBtn, {
                active: controller.tab === 'import', c,
                onClick: () => controller.setTab('import'),
            }, mx.tabImport),
            h(TabBtn, {
                active: controller.tab === 'export', c,
                onClick: () => controller.setTab('export'),
            }, mx.tabExport),
            h(ReportAndNotices, { c, t, status: controller.status, notices }),
        ),
        controller.tab === 'import' ? h(ImportTab, { ...tabProps, t }) : h(ExportTab, tabProps),
        controller.fitDialogCurve && h(EllipsometryFitDialog, { controller, c, sx: fitText, units: t.units }),
        controller.curveEditor.editorProps && h(CurveEditor, { ...controller.curveEditor.editorProps, design: controller.curveEditor.editorProps.design as Parameters<typeof CurveEditor>[0]['design'], c, t }),
    );
}
