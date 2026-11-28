/**
 * The smooth-dispersion fit panel of the Material Editor.
 *
 * The fit has its own wavelength band, separate from the material's stated
 * validity range: a table can cover far more than any one model describes, and
 * outside the fit the table itself is read, so a narrow fit costs nothing. What
 * the panel reports is the residual the fit leaves and, for the metal models,
 * what the fit ran into on the way there.
 */

import {
    dispersionFitParameters, fitTabulatedMaterial, metalFitDiagnostics,
} from '../../../../utils/materials/dispersionFits.js';
import {
    dispersionFitErrorText, dispersionFitModelText, fitParameterLabel,
} from '../../../../utils/materials/dispersionFitText.js';
import { anchoredFitRange, photonEnergyDecades, WIDE_BAND_DECADES } from '../../../../utils/materials/dispersionFitRange.js';
import { makeGetNK } from '../../../../utils/materials/catalogManager/dispersion.js';
import { dispersionFitEdges } from '../../../../utils/materials/materialDispersion.js';
import {
    draftToMaterial, effectiveFitModel, fitModelsForRows, fitRangeNm, fitRows, fitWavelengths, tableRangeNm,
} from './materialDraft.js';
import { smallBtn } from './materialEditorUI.js';
import { stepKeys } from '../../../ui/numberField.js';
import type { CSSProperties, ReactNode } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { MaterialDraft } from './materialDraft.js';
import type { EditorColors } from './materialEditorUI.js';
declare const React: typeof import('react');
type Fit = NonNullable<MaterialDraft['dispersionFit']> & { source?: string; residuals?: { n?: { rms: number; max: number }; k?: { rms: number; max: number } }; k?: { kind?: string } };
type Suggestion = { rangeNm: number[]; fit: Fit; rows: MaterialDraft['rows']; model: string | undefined };
type FitContext = { draft: MaterialDraft; onChange: (draft: MaterialDraft) => void; workingNm: number[] | null | undefined;
    suggestion: Suggestion | null; setFitError: (error: unknown) => void; setSuggestion: (suggestion: Suggestion | null) => void };
type PanelContext = Pick<FitContext, 'draft' | 'workingNm' | 'suggestion'> & { set: (field: string, value: unknown) => void; runFit: (range?: number[] | null) => void;
    fitError: { code?: string; message?: string } | null; me: typeof en.materialEditor; fitWords: typeof en.dispersionFit;
    units: typeof en.units; c: EditorColors; sectionLabel: (text: string) => ReactNode; inputStyle: CSSProperties;
    labelStyle: CSSProperties; onSuggest: () => void; onApplySuggestion: () => void };

const { createElement: h } = React;

/**
 * The suggestion if it still belongs to what is on screen.
 *
 * It carries a fit of the rows and model it was made from. A row edited or a
 * model changed makes it a fit of something else, and installing it would leave
 * the material holding a fit of rows that are no longer in the table, which is
 * the one thing every row edit is careful to prevent.
 */
function currentSuggestion(suggestion: Suggestion | null, draft: MaterialDraft) {
    return suggestion && suggestion.rows === draft.rows && suggestion.model === effectiveFitModel(draft)
        ? suggestion
        : null;
}

// A draft carrying the band its fit was taken over, so the two never disagree.
function withFitRange(draft: MaterialDraft, dispersionFit: Fit, rangeNm: number[]) {
    return {
        ...draft, dispersionFit,
        fitRangeMinNm: String(rangeNm[0]), fitRangeMaxNm: String(rangeNm[1]),
    };
}

/**
 * What the panel's buttons do.
 *
 * A fit is taken over the fit range, which is the material's own band and not
 * its stated validity range, and the band used is written back into the boxes
 * so a fit and the range it covers never drift apart. The suggested band is
 * fitted but not installed: the panel shows what it reaches and the user
 * decides, rather than having one of the two numbers happen to them.
 */
export function fitActions({ draft, onChange, workingNm, suggestion, setFitError, setSuggestion }: FitContext) {
    const fitOver = (rangeNm: number[] | null, install: (fit: Fit) => void) => {
        try {
            const fit = fitTabulatedMaterial(fitRows(draft), {
                nModel: effectiveFitModel(draft), rangeNm,
            });
            setFitError(null);
            install(fit as unknown as Fit);
        } catch (error) {
            // Kept whole, so the panel words it in the language shown.
            setFitError(error);
        }
    };
    return {
        runFit: (rangeNm?: number[] | null) => {
            // A table with nothing to fit has no band either; the fitter names
            // that in the error the panel shows, so it is asked either way.
            const range = rangeNm || fitRangeNm(draft, workingNm);
            fitOver(range, (fit) => {
                setSuggestion(null);
                onChange(withFitRange(draft, fit, range!));
            });
        },
        onSuggest: () => {
            const range = anchoredFitRange(fitWavelengths(draft), workingNm!);
            if (!range) return;
            fitOver(range, fit => setSuggestion({
                rangeNm: range, fit, rows: draft.rows, model: effectiveFitModel(draft),
            }));
        },
        onApplySuggestion: () => {
            const current = currentSuggestion(suggestion, draft);
            if (!current) return;
            onChange(withFitRange(draft, current.fit, current.rangeNm));
            setSuggestion(null);
        },
    };
}

// A wavelength as the range boxes show it: down to the picometre for a table
// that steps that finely, with no trailing zeros on one that does not.
const rangeText = (value: number) => String(Number(value.toFixed(3)));

// A coefficient as the panel writes it, with its standard error where the fit
// has one.
function coefficientText(parameter: { value: number; standardError?: number }) {
    const value = parameter.value.toPrecision(7);
    return parameter.standardError === undefined
        ? value
        : `${value} ± ${parameter.standardError.toPrecision(2)}`;
}

// The coefficients the material is computed from, with the formula they sit in.
function renderFitCoefficients(fit: Fit, c: EditorColors, units: typeof en.units, words: typeof en.dispersionFit) {
    const { formula, micrometres, parameters } = dispersionFitParameters(fit);
    if (parameters.length === 0) return null;
    const columnWidth = parameters.some(parameter => parameter.standardError !== undefined) ? 230 : 150;
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        h('div', { style: { color: c.textDim, fontSize: 10 } },
            micrometres ? `${formula},  ${words.lambdaIn(units.um)}` : formula),
        h('div', {
            style: {
                display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${columnWidth}px, 1fr))`,
                gap: '2px 12px', fontSize: 11, fontFamily: 'ui-monospace, Consolas, monospace',
            },
        },
            parameters.map(parameter => h('div', {
                key: parameter.symbol,
                style: { display: 'flex', justifyContent: 'space-between', gap: 6 },
            },
                h('span', { style: { color: c.textDim } }, fitParameterLabel(parameter as Parameters<typeof fitParameterLabel>[0], units)),
                h('span', { style: { color: c.text } }, coefficientText(parameter)),
            )),
        ),
    );
}

/**
 * Where the fit hands over to the table, with the step in n and k there.
 *
 * Inside the fit range the fit is read and outside it the table, so the
 * material jumps at each end by the fit's residual at that wavelength. The
 * residual chart shows the same difference at the rows; this names the two
 * wavelengths where a calculation actually crosses it.
 */
function renderFitEdges(draft: MaterialDraft, me: typeof en.materialEditor, c: EditorColors, units: typeof en.units) {
    if (draft.type !== 'tabular') return null;
    const getNK = makeGetNK(draftToMaterial(draft));
    const edges = getNK ? dispersionFitEdges({ getNK: getNK as unknown as NonNullable<NonNullable<Parameters<typeof dispersionFitEdges>[0]>['getNK']> }) : [];
    if (edges.length === 0) return null;
    const step = (value: number) => value.toExponential(2);
    const text = edges.map(edge => `${rangeText(edge.wavelengthNm)} ${units.nm}: Δn ${step(edge.dn)}`
        + (edge.dk === 0 ? '' : `, Δk ${step(edge.dk)}`)).join('; ');
    return h('div', { style: { fontSize: 11, color: c.text, lineHeight: 1.4 } }, me.fitEdgeSteps(text));
}

/**
 * What the fit panel says about how well the fit matched.
 *
 * A fit made here compares a formula against the material's own table, so it
 * reports a residual in n and, where the table absorbs, in k. A material saved
 * from n,k Characterization carries a fit too, but that one was refined against
 * a measured spectrum through the transfer matrix and never saw a table of n
 * and k, so it has no residual against one. Its residual is in the window that
 * produced it, against the measurement, which is the only place it means
 * anything.
 */
function fitResidualText(fit: Fit, me: typeof en.materialEditor, words: typeof en.dispersionFit) {
    const residuals = fit.residuals || {};
    if (!residuals.n) {
        return [me.fitFromMeasurement(fit.source)];
    }
    const summary = (label: string, value: { rms: number; max: number }) =>
        words.residual(label, value.rms.toExponential(3), value.max.toExponential(3));
    return [
        summary('n', residuals.n),
        // A table with no absorption in it has no k residual to report.
        fit.k?.kind !== 'zero' && residuals.k ? `; ${summary('k', residuals.k)}` : '',
    ];
}

// One reading per fit. The form redraws on every keystroke in every field and
// the diagnostics sample the model a few hundred times, while what they say
// changes only when the fit itself does.
const diagnosticsByFit = new WeakMap<Fit, ReturnType<typeof metalFitDiagnostics>>();

function fitDiagnostics(fit: Fit) {
    let diagnostics = diagnosticsByFit.get(fit);
    if (!diagnostics) diagnosticsByFit.set(fit, diagnostics = metalFitDiagnostics(fit));
    return diagnostics;
}

/**
 * What a metal fit ran into: parameters left on a bound, and oscillators the
 * band cannot tell from a constant. Both are ways for a fit to report numbers
 * that read as a measured material when they are an optimiser that gave up.
 */
function renderFitDiagnostics(fit: Fit, me: typeof en.materialEditor, units: typeof en.units) {
    const { pinned, flat } = fitDiagnostics(fit);
    if (pinned.length === 0 && flat.length === 0) return null;
    return h('div', { style: { fontSize: 11, color: '#e6a23c', lineHeight: 1.4 } },
        pinned.length > 0 && me.fitPinnedParameters(pinned.map(parameter => fitParameterLabel(parameter as Parameters<typeof fitParameterLabel>[0], units)).join(', ')),
        pinned.length > 0 && flat.length > 0 && h('br'),
        flat.length > 0 && me.fitFlatOscillators(flat.join(', ')),
    );
}

// The band the design is evaluated over, where the table reaches that far and
// it covers less photon energy than the band being fitted.
function narrowerBand(draft: MaterialDraft, workingNm: number[] | null | undefined, band: number[]) {
    const anchored = workingNm && anchoredFitRange(fitWavelengths(draft), workingNm);
    return anchored && photonEnergyDecades(anchored) < photonEnergyDecades(band) ? anchored : null;
}

/**
 * The note shown when the band being fitted covers more photon energy than one
 * model holds, with the band the design is evaluated over as the way out.
 *
 * The band is offered rather than applied: the fit it reaches is run on the
 * first click and shown with its residual, so the user chooses between two
 * numbers instead of having one of them happen to them.
 */
function renderBandNote({ draft, workingNm, suggestion, onSuggest, onApplySuggestion, me, c }: PanelContext, band: number[] | null) {
    if (!band || photonEnergyDecades(band) <= WIDE_BAND_DECADES) return null;
    const anchored = narrowerBand(draft, workingNm, band);
    const shown = currentSuggestion(suggestion, draft);
    return h('div', { style: { fontSize: 11, color: '#e6a23c', lineHeight: 1.4 } },
        me.fitWideBand(photonEnergyDecades(band).toFixed(1)),
        anchored && ' ',
        anchored && !shown && h('button', {
            type: 'button', onClick: onSuggest, style: smallBtn(c),
        }, me.fitTryRange(rangeText(anchored[0]!), rangeText(anchored[1]!))),
        shown && h('div', { style: { marginTop: 4, color: c.text } },
            me.fitSuggestion(
                rangeText(shown.rangeNm[0]!),
                rangeText(shown.rangeNm[1]!),
                shown.fit.residuals!.n!.rms.toExponential(3),
            ),
            ' ',
            h('button', { type: 'button', onClick: onApplySuggestion, style: smallBtn(c) }, me.fitUseRange),
        ),
    );
}

// The two boxes the fit is taken between. A box left empty is the band the panel
// would use anyway, so it stands in the box as a placeholder rather than being
// typed in for the user, and a fit writes the band it used into both. What is
// typed is kept as text; fitRangeNm reads it with either decimal separator.
function renderFitRange({ draft, set, me, inputStyle, labelStyle }: PanelContext, fitBand: number[] | null) {
    const band = fitBand || tableRangeNm(draft.rows) || [0, 0];
    const box = (field: 'fitRangeMinNm' | 'fitRangeMaxNm', value: number, label: string) => h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
        h('span', { style: labelStyle }, label),
        h('input', {
            type: 'text', inputMode: 'decimal',
            value: draft[field] ?? '',
            placeholder: rangeText(value),
            onChange: event => set(field, event.target.value),
            onKeyDown: stepKeys(draft[field] ?? '', text => set(field, text), { min: 1 }),
            style: { ...inputStyle, width: '100%', boxSizing: 'border-box' },
        }),
    );
    return h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 8px' } },
        box('fitRangeMinNm', band[0]!, me.fitRangeMin),
        box('fitRangeMaxNm', band[1]!, me.fitRangeMax),
    );
}

export function renderFitPanel(ctx: PanelContext) {
    const { draft, set, runFit, fitError, workingNm, me, fitWords, units, c, sectionLabel, inputStyle } = ctx;
    const fit = draft.dispersionFit as Fit | null;
    const models = fitModelsForRows(draft.rows);
    // The band both the boxes and the note are about, read once: it walks the
    // whole table, and the form redraws on every keystroke.
    const band = fitRangeNm(draft, workingNm);
    return h('div', null,
        sectionLabel(me.dispersionFit),
        h('div', {
            style: {
                padding: 8, border: `1px solid ${c.border}`, borderRadius: 4,
                backgroundColor: c.panel, display: 'flex', flexDirection: 'column', gap: 7,
            },
        },
            renderFitRange(ctx, band),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                h('select', {
                    value: effectiveFitModel(draft),
                    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => set('fitModel', event.target.value),
                    style: { ...inputStyle, padding: '3px 6px' },
                },
                    models.map(id => h('option', { key: id, value: id }, (fitWords.models as Record<string, string>)[id])),
                ),
                h('button', { type: 'button', onClick: () => runFit(), style: smallBtn(c) },
                    fit ? me.refit : me.fit),
                fit && h('button', {
                    type: 'button',
                    onClick: () => set('dispersionFit', null),
                    style: { ...smallBtn(c), color: '#ec7063' },
                }, me.removeFit),
            ),
            h('div', { style: { color: c.textDim, fontSize: 10, lineHeight: 1.4 } }, me.fitHint),
            renderBandNote(ctx, band),
            fit && h('div', { style: { fontSize: 11, color: c.text } },
                dispersionFitModelText(fit as unknown as Parameters<typeof dispersionFitModelText>[0], fitWords, units),
                h('br'),
                ...fitResidualText(fit, me, fitWords),
            ),
            fit && renderFitDiagnostics(fit, me, units),
            fit && renderFitEdges(draft, me, c, units),
            fit && renderFitCoefficients(fit, c, units, fitWords),
            fitError && h('div', { style: { color: '#ef5350', fontSize: 11 } },
                dispersionFitErrorText(fitError, fitWords)),
        ),
    );
}
