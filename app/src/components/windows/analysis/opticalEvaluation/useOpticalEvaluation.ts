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
import { rowsShown, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import type { SetStateAction } from 'react';
import type { EvalParams } from '../../../../state/evalParamsSession.js';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { Curves } from '../../../../backend/types/Curves.js';
import type { electronApi } from '../../../../backend/electronApi.js';

declare const React: typeof import('react');
type Environment = ReturnType<typeof useEnvironmentChoice<SavedDesign>>;
type Spectrum = { lambda: number[]; series: ({ theta: number } & Partial<Record<'T' | 'R' | 'A' | 'Ts' | 'Rs' | 'As' | 'Tp' | 'Rp' | 'Ap', Curves['reflectance']>>)[] };
type DesignContext = ReturnType<typeof useDesign>;
type PatchParams = (value: Partial<EvalParams> | ((current: EvalParams) => Partial<EvalParams>)) => void;
type TargetLine = { x0: number; x1: number; y0: number; y1: number };
type TargetMeta = { opId?: string | number | null; kind: string };
type OpticalWindow = Window & { electronAPI?: Partial<Pick<typeof electronApi, 'spectrumSaveFile'>> };

const { useState, useCallback, useMemo } = React;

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
    const { views } = environment;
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
    const payload = useMemo(
        () => ({ designs, params: spectrumParams, evalModes }),
        [designs, spectrumParams, evalModes],
    );
    // The spectra are computed by the backend, whatever the incidence.
    const result = useAnalysisEvaluation<Spectrum[]>(true, 'opticalSpectra', payload);
    const spectra = result.data;
    const { every } = environment;
    const data = useMemo(() => shownSpectrum(spectra, every, views), [spectra, every, views]);
    return { data, error: result.error, busy: result.busy };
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
    const lamRange = useMemo(
        () => ({ min: params.lambdaStart, max: params.lambdaEnd }),
        [params.lambdaStart, params.lambdaEnd]
    );
    const toggleCurve = (key: string) => setField('showCurves', (current: Record<string, boolean>) => ({ ...current, [key]: !current[key] }));
    const setThetas = useCallback((next: number[]) => {
        setParams(current => ({ ...current, thetas: next }));
    }, []);
    return {
        showCurves, showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        showTargets, setShowTargets: (value: SetStateAction<boolean>) => setField('showTargets', value),
        yAuto, setYAuto: (value: SetStateAction<boolean>) => setField('yAuto', value),
        yMin, setYMin: (value: number | null) => setField('yMin', value as number),
        yMax, setYMax: (value: number | null) => setField('yMax', value as number),
        yScale, setYScale: (value: string) => setField('yScale', value),
        spectralUnit, setSpectralUnit: (value: string) => setParams(current => switchSpectralUnit(current, value) as Partial<EvalParams>),
        yRange, lamRange, toggleCurve, setThetas,
    };
}

function useCsvActions({ data, showCurves, yScale, spectralUnit, design }: { data: Spectrum | null | undefined; showCurves: Record<string, boolean>; yScale: string; spectralUnit: string; design: SavedDesign }) {
    const [copied, setCopied] = useState(false);
    const [saved, setSaved] = useState(false);
    const copyCSV = () => {
        const csv = buildCSV(data, showCurves, yScale, spectralUnit);
        if (navigator.clipboard) navigator.clipboard.writeText(csv);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };
    const saveCSV = async () => {
        const csv = buildCSV(data, showCurves, yScale, spectralUnit);
        if (!csv || !(window as OpticalWindow).electronAPI?.spectrumSaveFile) return;
        const base = (design.name || 'spectrum').replace(/[^\w.-]+/g, '_');
        const result = await (window as OpticalWindow).electronAPI!.spectrumSaveFile!(csv, `${base}_spectrum.csv`);
        if (result?.success) { setSaved(true); setTimeout(() => setSaved(false), 1500); }
    };
    return { copied, saved, copyCSV, saveCSV };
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

// What the window draws beside the spectra for the environments it shows: the
// merit rows on the plot, and the materials the range notice and the range
// bands read, each material once.
function useEnvironmentShown(design: SavedDesign, environment: Environment) {
    const { every, views } = environment;
    const targets = useMemo(() => rowsShown(design, every, views), [design, every, views]);
    const materials = useMemo(() => views.flatMap(view => rangeMaterials(view.design)), [views]);
    return { targets, rangeMaterials: materials };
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
    const shown = useEnvironmentShown(design, environment);
    const targets = useTargetEditor({
        design, updateDesign, yScale: display.yScale, thetas: params.thetas, shownRows: shown.targets,
    });
    const csv = useCsvActions({
        data: spectrum.data, showCurves: display.showCurves, yScale: display.yScale,
        spectralUnit: display.spectralUnit, design,
    });
    return {
        design, evalMode, params, setParams, environment,
        ...display, ...spectrum, ...shown, ...targets, ...csv,
        ...designSummary(design, environment.views, spectrum.data, shown.targets),
    };
}
