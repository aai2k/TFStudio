/**
 * Group delay and dispersion evaluation. Macleod, Thin-Film Optical Filters,
 * 5th ed., Eq. (11.17): GD = -dφ/dω and GDD = -d²φ/dω².
 *
 * On a design with environments, the Environment droplist under the plot picks
 * the environment computed, or All, which draws each environment that is on in
 * its own colour and lists each one's rows in the table (useGDGDDState.js).
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { uncoveredMaterialRegions } from '../../../../utils/materials/materialRange.js';
import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { csvFromRows } from '../../../ui/ResultsSection.js';
import { materialCoverageBands } from '../../../ui/chartOptions.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { AnalysisWindow } from '../chrome/layout.js';
import { GDControls } from './GDControls.js';
import { GDResults } from './GDResults.js';
import { GDTargetToolbar } from './GDTargetToolbar.js';
import { buildGdGddView } from './viewModel.js';
import { useGDGDDState } from './useGDGDDState.js';
import { useGdGddTargetEditor } from './useGdGddTargetEditor.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { autoYRange } from './viewModel.js';
import type { ComponentProps } from 'react';
import type { NoticeBadge } from '../chrome/popover.js';

declare const React: typeof import('react');

const { createElement: h, useMemo } = React;

/**
 * What the curve needs qualifying with: an optical constant taken from outside
 * a material's data range, samples the automatic vertical range left off the
 * plot. A table knot needs none: the curve steps through it, which is what the
 * material does there and all the reader has to see.
 */
function buildNotices({ autoRange, rangeNotice, text }: { autoRange: ReturnType<typeof autoYRange>; rangeNotice: ReturnType<typeof useMaterialsRangeNotice>; text: typeof en.gdgdd }) {
    const notices: NonNullable<ComponentProps<typeof NoticeBadge>['notices']> = [rangeNotice];
    if ((autoRange?.outside ?? 0) > 0) {
        notices.push({ label: text.offScale(autoRange!.outside), detail: text.offScaleHint });
    }
    return notices.filter(Boolean);
}

export function GDGDDEvaluation({ c, t }: { c: Palette; theme?: unknown; t: typeof en }) {
    const text = t.gdgdd;
    const dt = t.dataTable;
    const { design, updateDesign } = useDesign();
    const state = useGDGDDState(design);
    const curve = useAnalysisColors('gdGddEvaluation');
    const { setLamStart, setLamEnd } = state;
    const fixRange = ([from, to]: [number, number]) => {
        setLamStart(from);
        setLamEnd(to);
    };
    // The notice and the shading name the materials of the side computed, as
    // the table's column does, in every environment shown.
    const { materials } = state;
    const rangeNotice = useMaterialsRangeNotice(
        materials, state.lamStart, state.lamEnd, t, fixRange);
    // The curve is drawn wherever a value exists, so an out-of-range wavelength
    // is shaded rather than left as a gap: a gap on this plot means there is no
    // value at all. Same helpers as Optical Evaluation, so the two windows
    // cannot disagree about where the data stops.
    const materialBands = useMemo(
        () => materialCoverageBands(
            uncoveredMaterialRegions(materials, [state.lamStart, state.lamEnd]),
            t.materialRange.bandLabel),
        [materials, state.lamStart, state.lamEnd, t],
    );

    // The view holds the chart series and axis range. Rebuilding it on every
    // render hands the chart new objects each time and forces a full re-plot of a
    // multi-thousand-point trace, so it is tied to the values it is built from.
    const view = useMemo(() => buildGdGddView(state.raw, {
        quantity: state.quantity,
        referenceLambda: state.refLam,
        showReference: state.showRef,
        outsideLabel: t.materialRange.outsideColumn,
        units: t.units,
        sets: state.sets,
        environmentLabel: t.environments.environment,
    }, text, curve, t.spectralAxis.lambdaShort),
    [state.raw, state.sets, state.quantity, state.refLam, state.showRef, text, curve, t]);
    // A fresh bounds array on every render counts as a changed chart input and
    // re-plots the trace, so it is held stable across renders that do not move
    // the axis. The target editor reads its level grid off the same bounds.
    const yRange = useMemo(
        () => state.yAuto ? view.autoRange?.range : [state.yMin, state.yMax],
        [state.yAuto, state.yMin, state.yMax, view.autoRange],
    );
    const editor = useGdGddTargetEditor({ design, updateDesign, state, yRange });
    const csv = useCsvExport(
        () => csvFromRows(view.tableColumns, view.tableRows),
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_dispersion.csv`,
    );

    const notices = buildNotices({
        autoRange: state.yAuto ? view.autoRange : null, rangeNotice, text,
    });
    const exportMenu = h(ExportMenu, {
        c, enabled: view.tableRows.length > 0, ...csv,
        labels: {
            export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
            copied: dt.csvCopied, saved: dt.csvSaved,
        },
    });

    return h(AnalysisWindow, { c },
        h(GDControls, {
            c, t, text, state, raw: state.raw,
            autoRange: view.autoRange, notices, editor,
        }),
        h(GDTargetToolbar, { c, text, editor, unit: view.meta.unit }),
        h(GDResults, { c, t, text, state, view, exportMenu, yRange, editor, materialBands }),
    );
}
