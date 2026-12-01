/**
 * n, k and thickness from a measured spectrum.
 *
 * Takes the reflectance and transmittance imported in Measured Spectra and
 * derives the optical constants and thickness of the film they were measured
 * from, then stores the result as a material.
 *
 * The extraction is in utils/materials/characterization/, with its sources. It
 * runs on a button rather than on every keystroke: it is a search over
 * interference orders, not a redraw, and a half-typed thickness is not a
 * question worth answering.
 */

import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { ActionButton } from '../../analysis/chrome/controls.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../../analysis/chrome/layout.js';
import { useReportWindowProgress, windowProgressOf } from '../../windowProgress.js';
import { CharacterizationChart } from './charts.js';
import { CharacterizationControls, ViewTabs } from './CharacterizationControls.js';
import { buildCharacterizedDesign } from './resultDesign.js';
import {
    characterizationErrorText, characterizationNotices, constantsCsv, resultColumns, resultRows,
} from './resultsModel.js';
import { newSaveDialogState, SaveMaterialDialog } from './SaveMaterialDialog.js';
import {
    saveCharacterizedMaterial, suggestedMaterialName, userCatalogs,
} from './saveMaterial.js';
import { useNkCharacterization } from './useNkCharacterization.js';
import type { ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { CharacterizationResult } from './resultsModel.js';
import type { SaveDialogState } from './SaveMaterialDialog.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';

declare const React: typeof import('react');
type State = ReturnType<typeof useNkCharacterization>;
type SolvedState = Omit<State, 'result'> & { result: CharacterizationResult };
type Colors = ComponentProps<typeof CharacterizationControls>['c'] & ComponentProps<typeof SaveMaterialDialog>['c'];
type Words = typeof en.nkCharacterization;
type Saved = ReturnType<typeof saveCharacterizedMaterial>;
type DesignHandler = (design: ReturnType<typeof buildCharacterizedDesign>) => void;

const { createElement: h, useState } = React;

/**
 * Storing the result: the material, and the design that reproduces it.
 *
 * Both go through one dialog because both need the material written first: a
 * design references a material by catalog id, so there is nothing to point a
 * layer at until it has been saved. Once it has, the design can still be built
 * from the same save rather than from a second copy of the material.
 */
export function SaveAction({ c, nk, state, lambdaAxis, onCreateDesign }: { c: Colors; nk: Words; state: SolvedState; lambdaAxis: string; onCreateDesign?: DesignHandler }) {
    const [saved, setSaved] = useState<Saved | null>(null);
    const [dialog, setDialog] = useState<SaveDialogState | null>(null);
    const catalogs = userCatalogs();
    const change = (patch: Partial<SaveDialogState>) => setDialog(current => ({ ...current!, ...patch, error: '' }));

    const openDesign = (stored: Saved) => onCreateDesign && onCreateDesign(buildCharacterizedDesign({
        design: state.design,
        settings: state.settings,
        chosen: state.chosen,
        result: state.result,
        materialId: `${stored.catalogId}:${stored.materialId}`,
        materialName: stored.name,
    }));

    const store = (thenOpenDesign: boolean) => {
        try {
            const stored = saveCharacterizedMaterial(state.result, {
                name: dialog!.name.trim(),
                catalogId: dialog!.catalogId,
                catalogName: dialog!.catalogName.trim(),
            });
            setSaved(stored);
            setDialog(null);
            if (thenOpenDesign) openDesign(stored);
        } catch (caught) {
            change({ error: (caught as { message?: string } | null)?.message || nk.saveError });
        }
    };

    return h(React.Fragment, null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            // Offered once a material exists, so a design can be built from the
            // one already in the catalog rather than from a second copy. Its
            // appearance is what reports the save; the header has no room for a
            // catalog and material name beside the buttons.
            saved && h(ActionButton, {
                c, label: nk.openDesign,
                title: onCreateDesign
                    ? nk.saved(saved.name, saved.catalogName)
                    : nk.openDesignNoFolder,
                disabled: !onCreateDesign, onClick: () => openDesign(saved),
            }),
            h(ActionButton, {
                c, label: nk.save, title: nk.saveHint,
                onClick: () => setDialog(newSaveDialogState(
                    suggestedMaterialName(state.design, state.chosen), catalogs)),
            }),
        ),
        dialog && h(SaveMaterialDialog, {
            c, nk, catalogs, dialog, lambdaAxis,
            result: state.result,
            onChange: change,
            onSave: store,
            onCancel: () => setDialog(null),
            canOpenDesign: !!onCreateDesign,
        }),
    );
}

function ChartBody({ c, nk, state, lambdaAxis }: { c: Colors; nk: Words; state: State; lambdaAxis: string }) {
    const { result, view } = state;
    // The mode has nothing to fit, but the design does. Say which window brings
    // this kind in and leave the toolbar above alone, so the other mode is one
    // click away.
    if (state.curves.length === 0) {
        return h(CenteredMessage, {
            c,
            message: state.measurementMode === 'ellipsometry' ? nk.noEllipsometry : nk.noPhotometry,
        });
    }
    if (!result) return h(CenteredMessage, { c, message: nk.notRunYet });
    if (result.error) {
        return h(CenteredMessage, { c, message: characterizationErrorText(result, nk) });
    }
    return h(CharacterizationChart, {
        result: result as CharacterizationResult, c, view: view.view, showPointwise: view.showPointwise,
        labels: {
            measured: nk.measured, calculated: nk.calculated,
            pointwiseIndex: nk.pointwiseIndex, pointwiseExtinction: nk.pointwiseExtinction,
            residualAxis: nk.residualAxis, residualAxisDegrees: nk.residualAxisDegrees,
            lambdaAxis,
        },
    });
}

export function NkCharacterization({ c, t, onCreateDesign }: { c: Colors; t: typeof en; onCreateDesign?: DesignHandler }) {
    const state = useNkCharacterization();
    useReportWindowProgress(windowProgressOf(state.running));
    const nk = t.nkCharacterization;
    const dt = t.dataTable;
    const solved = (state.result && !state.result.error ? state.result : null) as CharacterizationResult | null;
    const columns = resultColumns(nk) as unknown as ResultsColumn<ReturnType<typeof resultRows>[number]>[];
    const rows = solved ? resultRows(solved, nk, t.units, t.dispersionFit) : [];
    const csv = useCsvExport(
        () => (solved ? constantsCsv(solved) : ''),
        () => `${(state.design?.name || 'film').replace(/[^\w.-]+/g, '_')}_nk.csv`,
    );

    if (state.anyCurves.length === 0) return h(CenteredMessage, { c, message: nk.noCurves });

    return h(AnalysisWindow, { c },
        h(CharacterizationControls, {
            c, t, nk, state,
            notices: characterizationNotices(state.result, nk, state.stale),
        }),
        h(PlotArea, null,
            h(ViewTabs, { c, nk, state }),
            h(ChartBody, { c, nk, state, lambdaAxis: t.spectralAxis.lambdaShort })),
        h(ResultsSection, {
            c, label: nk.results,
            // No thickness here: it is the first row of the table this header
            // opens, and a second copy of it only has room to be truncated.
            summary: solved ? null : nk.notRunYet,
            open: state.view.showResults,
            setOpen: value => state.setViewField('showResults', value),
            actions: solved && h('div', {
                style: { display: 'flex', alignItems: 'center', gap: 8 },
            },
                h(SaveAction, { c, nk, state: state as SolvedState, lambdaAxis: t.spectralAxis.lambdaShort, onCreateDesign }),
                h(ExportMenu, {
                    c, enabled: rows.length > 0, ...csv,
                    labels: {
                        export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                        copied: dt.csvCopied, saved: dt.csvSaved,
                    },
                }),
            ),
        }, h(ResultsGrid<ReturnType<typeof resultRows>[number]>, { columns, rows, c })),
    );
}
