import { useDesign } from '../../../../state/DesignContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { buildCSV, createTargetOperands, editTargetOperands, deleteTargetOperand } from './model.js';
import { overlaidSpectrum } from './environmentSeries.js';
import { opticalEvaluationSession, opticalTargetSession } from './sessionState.js';
import { evalParamsSession } from '../../../../state/evalParamsSession.js';
import { isLogYScale, yScaleReadsQuantity } from './yScale.js';
import { useWindowSession } from '../../windowSession.js';
import { gridEvenIn, switchSpectralUnit } from '../../../../utils/physics/spectralAxis.js';
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { environmentViewKey, rowsShown, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { useCsvExport } from '../../../ui/ExportMenu.js';
import type { SetStateAction } from 'react';
import type { EvalParams } from '../../../../state/evalParamsSession.js';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { Curves } from '../../../../backend/types/Curves.js';

declare const React: typeof import('react');
type Environment = ReturnType<typeof useEnvironmentChoice<SavedDesign>>;
type Spectrum = { lambda: number[]; series: ({ theta: number } & Partial<Record<'T' | 'R' | 'A' | 'Ts' | 'Rs' | 'As' | 'Tp' | 'Rp' | 'Ap', Curves['reflectance']>>)[] };
type DesignContext = ReturnType<typeof useDesign>;
type PatchParams = (value: Partial<EvalParams> | ((current: EvalParams) => Partial<EvalParams>)) => void;
type TargetLine = { x0: number; x1: number; y0: number; y1: number };
type TargetMeta = { opId?: string | number | null; kind: string };
const { useCallback, useMemo } = React;

// What the window draws of `spectra`, one per environment it computes: that
// environment's spectrum, or under All one spectrum holding each environment's
// series.
function shownSpectrum(spectra: Spectrum[] | null, every: boolean, views: Environment['views']) {
    if (!spectra) return null;
    return every ? overlaidSpectrum(views, spectra) : spectra[0];
}

// The spectrum is computed from the sampled design, so a run redraws this
// window at the shared preview cadence rather than once per progress message.
// It is computed in each environment the window shows, from the design that
// environment computes, in that environment's evaluation mode; environment
// 1's is the design itself.
function useSpectrumEvaluation({ environment, params }: { environment: Environment; params: EvalParams }) {
    const { every, views } = environment;
    // Narrowed to what the spectrum is actually computed from. The display unit
    // moves the points only between a wavelength unit and a reciprocal one: nm
    // and µm sample the same wavelengths, as do cm⁻¹, THz and eV, so a switch
    // within either group relabels and recomputes nothing.
    const { lambdaStart, lambdaEnd, lambdaStep, wavenumberStep, thetas } = params;
    const evenIn = gridEvenIn(params.spectralUnit);
    const spectrumParams = useMemo(
        () => ({ lambdaStart, lambdaEnd, lambdaStep, wavenumberStep, evenIn, thetas }),
        [lambdaStart, lambdaEnd, lambdaStep, wavenumberStep, evenIn, thetas]);
    const designs = useMemo(() => views.map(view => view.design), [views]);
    const evalModes = useMemo(() => views.map(view => view.mode), [views]);
    const viewKey = environmentViewKey(every, views);
    const payload = useMemo(
        () => ({ designs, params: spectrumParams, evalModes, viewKey }),
        [designs, spectrumParams, evalModes, viewKey],
    );
    const result = useAnalysisEvaluation<Spectrum[], typeof payload>(true, 'opticalSpectra', payload);
    const compatible = result.payload?.viewKey === viewKey;
    const spectra = compatible && result.data?.length === views.length ? result.data : null;
    // The labels and order in viewKey still describe the plotted curves
    // while the same environments are computing a new stack.
    const data = useMemo(() => shownSpectrum(spectra, every, views), [spectra, viewKey]);
    // Measure uses the designs that produced the plot while a newer request is pending.
    const plottedDesigns = spectra ? result.payload?.designs : null;
    const spectrumViews = useMemo(() => plottedDesigns
        ? views.map(({ number }, index) => ({ number, design: plottedDesigns[index]! }))
        : [], [plottedDesigns, viewKey]);
    const exportData = result.payload === payload ? data : null;
    // Keep the wavelength axis, measurement limits and target angles on the grid
    // that produced the displayed curves until the replacement spectrum arrives.
    const plottedGrid = spectra && result.payload ? result.payload.params : spectrumParams;
    return { data, exportData, pending: result.payload !== payload, spectrumViews, plottedGrid, error: result.errorDetail || result.error, busy: !compatible || result.busy };
}

// `shownRows` are the merit rows the plot draws, the ones a drawn or dragged
// target snaps to; an edit still writes the whole list.
function useTargetEditor({ design, updateDesign, yScale, thetas, shownRows }: { design: SavedDesign; updateDesign: DesignContext['updateDesign']; yScale: string; thetas: number[]; shownRows: readonly object[] | null | undefined }) {
    const [session, setField] = useWindowSession(opticalTargetSession, design);
    const { editMode, editTool, editPol, editKind, snapOn, snapNm, snapPct, snapDecades } = session;
    // A target is drawn against a curve, so it is offered the angles the window
    // plots. Dropping the angle a target was set to draw at leaves the choice
    // on the first one still on the plot.
    const editAoi = thetas.includes(session.editAoi) ? session.editAoi : thetas[0];
    // On a logarithmic axis levels snap in decades rather than percentage
    // points: a stopband drawn at 0.001 % would otherwise land on 0, a level
    // that axis cannot even show. Wavelengths snap as they always do.
    const logScale = isLogYScale(yScale);
    // Optical density reads transmittance and nothing else, so while it is
    // shown a new target is drawn on T whatever family was chosen; the choice
    // itself is kept for when another unit comes back.
    const editCurve = yScaleReadsQuantity(yScale, session.editCurve) ? session.editCurve : 'T';
    const onCreateTarget = useCallback((line: TargetLine) => {
        updateDesign({
            meritOperands: createTargetOperands({
                operands: design.meritOperands || [], anchors: (shownRows || []) as SavedMeritOperand[], line,
                editCurve, editPol, editKind, editAoi: editAoi!,
                snapOn, snapNm, snapPct, snapDecades, logScale,
            })
        });
    }, [design, shownRows, updateDesign, editCurve, editPol, editKind, editAoi,
        snapOn, snapNm, snapPct, snapDecades, logScale]);
    const onEditTarget = useCallback((meta: TargetMeta, coords: TargetLine) => {
        updateDesign({
            meritOperands: editTargetOperands({
                operands: design.meritOperands || [], anchors: (shownRows || []) as SavedMeritOperand[], meta, coords,
                snapOn, snapNm, snapPct, snapDecades, logScale,
            })
        });
    }, [design, shownRows, updateDesign, snapOn, snapNm, snapPct, snapDecades, logScale]);
    const onDeleteTarget = useCallback((opId: string | number | null | undefined) => {
        updateDesign({ meritOperands: deleteTargetOperand(design.meritOperands || [], opId) });
    }, [design, updateDesign]);
    return {
        editMode, setEditMode: (value: SetStateAction<boolean>) => setField('editMode', value),
        editTool, setEditTool: (value: string) => setField('editTool', value),
        editCurve, setEditCurve: (value: string) => setField('editCurve', value),
        editPol, setEditPol: (value: string) => setField('editPol', value),
        editKind, setEditKind: (value: string) => setField('editKind', value),
        editAoi: editAoi!, setEditAoi: (value: number) => setField('editAoi', value),
        snapOn, setSnapOn: (value: SetStateAction<boolean>) => setField('snapOn', value),
        snapNm, setSnapNm: (value: number | null) => setField('snapNm', value as number),
        snapPct, setSnapPct: (value: number | null) => setField('snapPct', value as number),
        snapDecades, setSnapDecades: (value: number | null) => setField('snapDecades', value as number),
        onCreateTarget, onEditTarget, onDeleteTarget,
    };
}

function useDisplayOptions(params: EvalParams, setParams: PatchParams, design: SavedDesign) {
    const [session, setField] = useWindowSession(opticalEvaluationSession, design);
    // The Y axis and the curve switches are configured defaults: the session
    // store starts from the analysis registry and adopts the saved values when
    // the preferences file arrives, so there is nothing to substitute here.
    const { showCurves, showTable, showTargets, yAuto, yMin, yMax, yScale } = session;
    // The unit the spectral range is entered and labelled in belongs with the
    // range itself, which is shared with the other evaluation windows.
    const spectralUnit = params.spectralUnit || 'nm';

    const yRange = useMemo(() => ({ auto: yAuto, min: yMin, max: yMax }), [yAuto, yMin, yMax]);
    const toggleCurve = (key: string) => setField('showCurves', (current: Record<string, boolean>) => ({ ...current, [key]: !current[key] }));
    const setThetas = useCallback((next: number[]) => {
        setParams(current => ({ ...current, thetas: next }));
    }, []);
    return {
        showCurves, showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        showTargets, setShowTargets: (value: SetStateAction<boolean>) => setField('showTargets', value),
        showMaterialBands: session.showMaterialBands, setShowMaterialBands: (value: boolean) => setField('showMaterialBands', value),
        yAuto, setYAuto: (value: SetStateAction<boolean>) => setField('yAuto', value),
        yMin, setYMin: (value: number | null) => setField('yMin', value as number),
        yMax, setYMax: (value: number | null) => setField('yMax', value as number),
        yScale, setYScale: (value: string) => setField('yScale', value),
        spectralUnit, setSpectralUnit: (value: string) => setParams(current => switchSpectralUnit(current, value) as Partial<EvalParams>),
        yRange, toggleCurve, setThetas,
    };
}

// The stack's totals, and whether the window shows its empty state: every
// environment shown (`views`) computes the front alone, which has no layer,
// and there is no spectrum.
function designSummary(design: SavedDesign, views: Environment['views'], data: Spectrum | null | undefined, targets: readonly object[] | null | undefined) {
    const frontLayers = design.frontLayers || [];
    const backLayers = design.backLayers || [];
    const frontCount = frontLayers.length;
    const backCount = backLayers.length;
    const frontNm = frontLayers.reduce((sum, layer) => sum + (layer.thickness || 0), 0);
    const backNm = backLayers.reduce((sum, layer) => sum + (layer.thickness || 0), 0);
    const subThick = design.substrate!.thickness ?? 1.0;
    return {
        frontCount, backCount, frontNm, backNm, subThick,
        showEmpty: views.every(view => view.mode === 'front') && frontCount === 0 && !data,
        hasTargets: !!targets?.length,
    };
}

// Thickness changes leave the range bands alone. A new material definition
// can change the covered wavelengths even when the material ID is unchanged.
function useRangeMaterials(views: Environment['views']) {
    const materials = useMemo(() => views.flatMap(view => rangeMaterials(view.design)), [views]);
    const previous = React.useRef(materials);
    const same = previous.current.length === materials.length && previous.current.every(
        (entry, i) => entry.id === materials[i]!.id && entry.material === materials[i]!.material);
    if (!same) previous.current = materials;
    return previous.current;
}

function useEnvironmentShown(design: SavedDesign, environment: Environment) {
    const { every, views } = environment;
    const targets = useMemo(() => {
        // The MCURVE label refers to the row in the merit editor, across environments.
        const meritOperands = design.meritOperands?.map((row, i) =>
            row.type === 'MCURVE' ? { ...row, meritRow: i + 1 } : row);
        return rowsShown<SavedDesign>({ ...design, meritOperands }, every, views);
    }, [design.meritOperands, design.environments, every, views[0]?.id]);
    return { targets, rangeMaterials: useRangeMaterials(views) };
}

export function useOpticalEvaluation() {
    const context = useDesign();
    const { design, updateDesign, evalMode } = context;
    // The evaluation grid is this copy's, so two windows can hold two angles.
    // It lives in state/ rather than in this folder because three other windows
    // read it; they peek at the copy last changed here.
    const [params, , setParams] = useWindowSession(evalParamsSession, null);
    const display = useDisplayOptions(params, setParams, design);
    const environment = useEnvironmentChoice(useLiveDesign().design, { overlay: true });
    const spectrum = useSpectrumEvaluation({ environment, params });
    const { lambdaStart, lambdaEnd, thetas } = spectrum.plottedGrid;
    const lamRange = useMemo(() => ({ min: lambdaStart, max: lambdaEnd }), [lambdaStart, lambdaEnd]);
    const shown = useEnvironmentShown(design, environment);
    const targets = useTargetEditor({
        design, updateDesign, yScale: display.yScale, thetas, shownRows: shown.targets,
    });
    const csv = useCsvExport(
        () => buildCSV(spectrum.exportData, display.showCurves, display.yScale, display.spectralUnit),
        () => `${(design.name || 'spectrum').replace(/[^\w.-]+/g, '_')}_spectrum.csv`,
    );
    return {
        design, evalMode, params, setParams, environment, lamRange,
        ...display, ...spectrum, ...shown, ...targets, ...csv,
        ...designSummary(design, environment.views, spectrum.data, shown.targets),
    };
}
