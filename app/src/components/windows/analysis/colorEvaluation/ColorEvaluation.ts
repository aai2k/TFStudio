/**
 * Color Evaluation: CIE color of the coating's reflectance or transmittance.
 *
 * The diagram carries the window, with the colour at each angle on it as one
 * point filled with that colour, and under it a line per angle with a patch of
 * the colour and its main values. The results strip below holds the
 * colorimetric coordinates in every space, the differences between angles and
 * a patch of each colour. The colorimetry itself is in colorModel.js.
 *
 * On a design with environments, the Environment droplist under the diagram
 * picks the environment the colour is computed in, or All, which shows every
 * environment that is on, each path on the diagram in its own colour
 * (useColorReports.js).
 *
 * Targets draws the merit function's colour rows on the diagram as diamonds,
 * and Edit edits them there: a click adds a target, a diamond drags, and the
 * Delete tool removes one (useColorTargetEditor.js).
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { COLOR_RANGE_NM } from '../../../../utils/physics/colorimetry.js';
import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { useExportAvailability } from '../../../ui/useExportMenuState.js';
import { csvFromRows, ResultsSection } from '../../../ui/ResultsSection.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { rowsShown } from '../chrome/environmentChoice.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { AngleLines } from './AngleLines.js';
import { ANGLE_CAP, windowAngles } from './angles.js';
import { CHART_MIN_HEIGHT, ChromaticityChart } from './chartFigure.js';
import { ColorControls, DiagramTabs } from './ColorControls.js';
import { ColorTargetToolbar } from './ColorTargetToolbar.js';
import { editableColorTargets } from './colorTargetEdits.js';
import { colorTargetMarks } from './colorTargets.js';
import { useHeldFrame } from './heldFrame.js';
import { exportTable, viewTable } from './resultsModel.js';
import { ResultsViews } from './ResultsViews.js';
import { colorEvaluationSession } from './sessionState.js';
import { useColorReports } from './useColorReports.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { useColorTargetEditor } from './useColorTargetEditor.js';
import { useWindowSession } from '../../windowSession.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SetStateAction } from 'react';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type { ReportEntry } from './colorModel.js';
import type { useEnvironmentChoice } from '../chrome/environmentChoice.js';
declare const React: typeof import('react');
type Environment = ReturnType<typeof useEnvironmentChoice<SavedDesign>>;
type Marks = ReturnType<typeof colorTargetMarks>;

const { createElement: h, useMemo } = React;

function useColorState(design: SavedDesign) {
    const [session, setField] = useWindowSession(colorEvaluationSession, design);
    return {
        ...session,
        setCharacteristic: (value: string) => setField('characteristic', value),
        setPol: (value: string) => setField('pol', value),
        setThetas: (value: number[]) => setField('thetas', value),
        setAngleMode: (value: string) => setField('angleMode', value),
        setAngleStart: (value: number) => setField('angleStart', value),
        setAngleEnd: (value: number) => setField('angleEnd', value),
        setAngleStep: (value: number) => setField('angleStep', value),
        setObserver: (value: string) => setField('observer', value),
        setIllum: (value: string) => setField('illuminant', value),
        setStep: (value: number) => setField('step', value),
        setExposure: (value: string) => setField('exposure', value),
        setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        setDiagram: (value: string) => setField('diagram', value),
        setDisplay: (key: 'showWavelengths' | 'showWhite' | 'showPlanckian' | 'showSrgb' | 'showTargets', value: boolean) => setField(key, value),
        setResultsView: (value: string) => setField('resultsView', value),
        setTableSpace: (value: string) => setField('tableSpace', value),
    };
}

// The merit function's colour rows the diagram shown draws, in the
// environments the window shows (colorTargets.js).
export type ColorState = ReturnType<typeof useColorState>;
function useColorTargets(design: SavedDesign, { every, views }: Environment, state: ColorState) {
    const { characteristic, pol, illuminant, observer, diagram } = state;
    return useMemo(() => (design
        ? colorTargetMarks(rowsShown(design, every, views), { characteristic, pol, illuminant, observer, diagram })
        : []), [design, every, views, characteristic, pol, illuminant, observer, diagram]);
}

// The diagram with a line per angle under it, or a message in their place. The
// lines step aside while Results is open, whose tables hold the same values,
// so the diagram keeps its room. The diagram never goes below its least
// height; in a window too short for it and every line, the lines scroll, down
// to one line, and in one too short for the diagram and one line, the two
// scroll together, so no line is cut off out of reach. The area never scrolls
// sideways: the chart takes its width and the lines scroll on their own. A
// chart canvas standing a fraction of a pixel past a fractional width, or a
// frame behind a resize, is clipped, where a scrollbar would take its height
// from the plot and make it jump. Editing shows the targets whatever the
// Targets switch says: what can be picked up has to be on the diagram.
function DiagramArea({ c, t, ce, state, reports, colors, busy, targets, editor, canEdit, canCopy }: {
    c: Palette; t: typeof en; ce: typeof en.colorEval; state: ColorState; reports: ReportEntry[] | null | undefined;
    colors: Record<string, string>; busy: boolean; targets: Marks; editor: ReturnType<typeof useEditor>;
    canEdit: boolean; canCopy: boolean;
}) {
    if (busy) return h(CenteredMessage, { c, message: t.analysisEvaluation.computing });
    if (!reports) return h(CenteredMessage, { c, message: ce.noData });
    return h('div', {
        style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto', overflowX: 'hidden' },
    },
        h('div', { style: { flex: '1 1 0', minHeight: CHART_MIN_HEIGHT, minWidth: 0, overflow: 'hidden' } },
            h(ChromaticityChart, {
                reports, observer: state.observer, diagram: state.diagram,
                exposure: state.exposure, display: state, c, tr: ce, units: t.units,
                targets: state.showTargets || editor.editMode ? targets : [],
                editor: canEdit ? editor : { ...editor, editMode: false },
            })),
        !state.showTable && h(AngleLines, { reports, exposure: state.exposure, ce, units: t.units, c, colors, canCopy }),
    );
}

// The target editor, with the diamonds as its overlay takes them while it is
// on, and the points the diagram's frame holds while it is (heldFrame.js). The
// diamonds are rebuilt only when they change: the overlay re-reads its
// geometry whenever it is handed a new one.
function useEditor({ design, updateDesign, state, targets, reports, environment, colors }: { design: SavedDesign; updateDesign: (patch: Partial<SavedDesign>) => void; state: ColorState; targets: Marks; reports: ReportEntry[] | null | undefined; environment: Environment; colors: Record<string, string> }) {
    const editor = useColorTargetEditor({ design, updateDesign, state, marks: targets, reports, environment });
    const geometry = useMemo(() => (editor.editMode ? editableColorTargets(targets, colors.coating!) : []),
        [editor.editMode, targets, colors.coating]);
    const { diagram, characteristic, pol, illuminant, observer } = state;
    const viewPoints = useHeldFrame({
        editMode: editor.editMode, reports, diagram, points: targets.map(target => target.value),
        key: [design?.id, diagram, characteristic, pol, illuminant, observer, environment.choice].join('|'),
    });
    return { ...editor, geometry, viewPoints };
}

export function ColorEvaluation({ c, t }: { c: Palette; t: typeof en }) {
    const { design, evalMode, updateDesign } = useDesign();
    const ce = t.colorEval;
    const dt = t.dataTable;
    const state = useColorState(design);

    const angles = useMemo(() => windowAngles(state),
        [state.angleMode, state.thetas, state.angleStart, state.angleEnd, state.angleStep]);
    const options = useMemo(() => ({
        evalMode,
        characteristic: state.characteristic, pol: state.pol, thetas: angles.angles,
        observer: state.observer, illuminant: state.illuminant, step: state.step,
    }), [evalMode, state.characteristic, state.pol, angles,
        state.observer, state.illuminant, state.step]);
    const { environment, reports, materials, coneActive, busy, error, current, displayedOptions } = useColorReports(useLiveDesign().design, options);
    const plotted = { ...state, observer: displayedOptions.observer, illuminant: displayedOptions.illuminant,
        characteristic: displayedOptions.characteristic, pol: displayedOptions.pol };
    const targets = useColorTargets(design, environment, plotted);
    const colors = useAnalysisColors('colorEvaluation');
    const editor = useEditor({ design, updateDesign, state: plotted, targets, reports, environment, colors });
    const rangeNotice = useMaterialsRangeNotice(materials, COLOR_RANGE_NM[0]!, COLOR_RANGE_NM[1]!, t);
    // The CSV holds everything the window reports, whichever view is open.
    // Under All its rows and the tables' start with the environment.
    const words = { ...ce, environmentColumn: t.environments.environment };
    const { enabled: canCopy } = useExportAvailability(current && !!reports?.length);
    const csv = useCsvExport(
        () => {
            if (!canCopy || !reports) return null;
            const { columns, rows } = exportTable(reports, words, t.units);
            return csvFromRows<Record<string, number | string | null | undefined>>(columns as ResultsColumn<Record<string, number | string | null | undefined>>[], rows);
        },
        () => `${(design?.name || 'design').replace(/[^\w.-]+/g, '_')}_color.csv`,
    );

    // What the Table or Differences view shows; the header counts its rows. The
    // patches are no table, so the header gives no count over them.
    const table = reports?.length ? viewTable(reports, plotted, words, t.units) : null;
    const counted = state.resultsView !== 'patch' && (table || !current);

    const notices = [
        error && {
            label: coneActive ? t.analysisEvaluation.failed : error,
            tone: 'error',
        },
        angles.total > ANGLE_CAP && { label: ce.anglesCapped(angles.total, ANGLE_CAP) },
        rangeNotice,
    ].filter((notice): notice is Exclude<typeof notice, '' | false | null> => Boolean(notice));

    return h(AnalysisWindow, { c },
        h(ColorControls, { c, t, ce, state, notices, hasTargets: targets.length > 0, editor }),
        h(ColorTargetToolbar, { c, ce, editor }),
        h(PlotArea, null,
            h(DiagramTabs, { c, ce, state }),
            h(RetainedView, { pending: busy },
                h(DiagramArea, { c, t, ce, state: plotted, reports, colors, busy, targets, editor, canCopy,
                    canEdit: displayedOptions === options })),
        ),
        h(BadgeRow, { c, t, design, environment, cone: true }),
        h(ResultsSection, {
            c, label: dt.results, pending: !current, count: table?.rows.length ?? 0, countLabel: counted ? dt.rowCount : undefined,
            open: state.showTable, setOpen: state.setShowTable,
            actions: h(ExportMenu, {
                c, enabled: canCopy, ...csv,
                labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, reports?.length || !current
            ? h(ResultsViews, {
                reports: reports ?? [], angles: displayedOptions.thetas, table, state: plotted, ce, c, colors,
                referenceEnvironment: environment.every && environment.views.length > 1 ? environment.views[0]!.label : null,
            })
            : h(CenteredMessage, { c, message: ce.noData })),
    );
}
