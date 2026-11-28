import { useDesign } from '../../../../state/DesignContext.js';
import { useUnresolvedMaterials } from '../../../../utils/materials/useUnresolvedMaterials.js';
import { withUniqueCurveIds } from '../../../../utils/io/spectrumTable.js';
import { useDesignExport, useMeasuredExport } from './exportActions.js';
import { useImportActions } from './importActions.js';
import { designSeriesKey, planDesignPreview } from './designPreview.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import {
    clampedFitRange, defaultMeasuredFitOptions, measuredFitConstraintsInvalid,
    measuredFitMeritOperands, measuredFitSnapshot, orphanFitBlocks, restoredFitCurves,
} from './model.js';
import { spectrumExchangeSession, spectrumExchangeView } from './sessionState.js';
import { evalParamsSession } from '../../../../state/evalParamsSession.js';
import { useSplitWindowSession } from '../../windowSession.js';
import { useCurveEditorHost } from '../curveEditor/useCurveEditorHost.js';
import { useActionStatus } from '../chrome/actionStatus.js';
import type en from '../../../../constants/locales/en.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import type { ComponentProps } from 'react';
import type { SpectrumPreview } from './SpectrumPreview.js';
import type { SavedMeritOperand } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type Curve = ReturnType<typeof makeMeasuredCurve>;
type Design = Parameters<typeof planDesignPreview>[0];
type ColumnOverrides = Parameters<typeof useImportActions>[0]['ov'];

const { useCallback, useEffect, useMemo, useState } = React;

const NO_PREVIEW = { data: null, range: null, error: null };
const PREVIEW_FAILED = { data: null, range: null, error: 'evaluation' };

// The design's spectrum behind the curve, from the backend: the measured curve is drawn alone
// until it answers.
function useDesignPreview(design: Design, curve: Curve | null, missing: string[]) {
    const plan = useMemo(() => planDesignPreview(design, curve, missing), [design, curve, missing]);
    const { data, error } = useAnalysisEvaluation<NonNullable<ComponentProps<typeof SpectrumPreview>['controller']['previewData']>[]>(Boolean(plan.payload), 'opticalSpectra', plan.payload);
    if (!plan.payload) return { data: null, range: plan.range, error: plan.error };
    if (error) return { ...PREVIEW_FAILED, range: plan.range };
    return data ? { data: data[0], range: plan.range, error: null } : NO_PREVIEW;
}

function previewCurveSwitches(curve: Curve | null) {
    const switches: Record<string, boolean> = { T: false, R: false, A: false, Ts: false, Rs: false, Tp: false, Rp: false };
    if (curve) switches[designSeriesKey(curve)] = true;
    return switches;
}

export function useSpectrumExchange(sx: (typeof en)['spectrumExchange'], ce: (typeof en)['curveEditor']) {
    const { design, updateDesign, checkpoint, evalMode } = useDesign();
    // The grid Optical Evaluation was last set to, as the export defaults. Read
    // once: these seed the fields below, which the user then owns.
    const evalParams = useMemo(() => evalParamsSession.peek(null), []);
    const missingMaterialIds = useUnresolvedMaterials(design);
    const [session, setField] = useSplitWindowSession(
        spectrumExchangeSession, spectrumExchangeView, design);
    const {
        tab, expSource, expFormat, expSelected = {}, expXUnit, expYScale,
        parsed, fileName, colIdx, selectedCurveId, xUnit, aoi, pol,
        fitOptions = {}, ov,
    } = session;
    const setTab = (value: string) => setField('tab', value);
    const setExpSource = (value: string) => setField('expSource', value);
    const setExpFormat = (value: string) => setField('expFormat', value);
    const setExpXUnit = (value: string) => setField('expXUnit', value);
    const setExpYScale = (value: string) => setField('expYScale', value);
    const setParsed = (value: typeof parsed) => setField('parsed', value);
    const setFileName = (value: string | null) => setField('fileName', value as string);
    // The preview shows whichever of the two lists was touched last: a column of
    // the file being configured, or a curve already on the design. Choosing a
    // column hands the preview back to the configure panel.
    const setColIdx = (value: number) => { setField('colIdx', value); setField('selectedCurveId', null); };
    const setSelectedCurveId = (value: string | null) => setField('selectedCurveId', value);
    const setXUnit = (value: string) => setField('xUnit', value);
    const setAoi = (value: number | null) => setField('aoi', value);
    const setPol = (value: string) => setField('pol', value);
    const setOv = (value: ColumnOverrides | ((previous: ColumnOverrides) => ColumnOverrides)) => setField('ov', value);
    const [loading, setLoading] = useState(false);
    const { status, flash, clear: clearStatus } = useActionStatus();
    const [fitDialogCurveId, setFitDialogCurveId] = useState<string | null>(null);
    const curves = (design.measuredCurves || []) as Curve[];
    // A design saved while two curves shared an id keeps them, and a shared id
    // makes both answer to one card. Repair it the first time the window sees it.
    useEffect(() => {
        const repaired = withUniqueCurveIds(curves);
        if (repaired !== curves) updateDesign({ measuredCurves: repaired });
    }, [curves, updateDesign]);
    // A merit function loaded from a preset brings its fit targets but not the
    // curves behind them. The snapshots hold everything a curve needs, so the
    // measurement can be put back rather than imported again.
    const orphanFits = useMemo(() => orphanFitBlocks(design), [design]);
    const onRestoreFitCurves = useCallback(() => {
        const restored = restoredFitCurves(design);
        if (!restored) return;
        checkpoint();
        updateDesign(restored);
        flash('success', sx.fitCurvesRestored(restored.measuredCurves.length - curves.length));
    }, [design, updateDesign, checkpoint, sx, curves.length]);
    const selectedCurve = curves.find(curve => curve.id === selectedCurveId) || curves[0] || null;
    const fitDialogCurve = curves.find(curve => curve.id === fitDialogCurveId) || null;
    const fitConfig = useMemo(() => clampedFitRange(design, {
        ...defaultMeasuredFitOptions(fitDialogCurve as Curve),
        ...(fitDialogCurve ? fitOptions[fitDialogCurve.id] : {}),
    }), [design, fitDialogCurve, fitOptions]);
    const setFitOption = (key: string, value: unknown) => {
        if (!fitDialogCurve) return;
        setField('fitOptions', previous => ({
            ...previous,
            [fitDialogCurve.id]: { ...(previous[fitDialogCurve.id] || {}), [key]: value },
        }));
    };
    const fitSnapshot = useMemo(
        () => measuredFitSnapshot(design, fitDialogCurve, fitConfig),
        [design, fitDialogCurve, fitConfig],
    );
    const openFitDialog = (id: string) => {
        setSelectedCurveId(id);
        setFitDialogCurveId(id);
    };
    const closeFitDialog = () => setFitDialogCurveId(null);
    const onCreateFitOperand = useCallback(() => {
        if (!fitSnapshot.operand) {
            flash('error', (sx.fitErrors as Record<string, string>)[fitSnapshot.error as string] || sx.fitErrors.range);
            return;
        }
        if (measuredFitConstraintsInvalid(fitConfig)) {
            flash('error', sx.fitConstraintError);
            return;
        }
        checkpoint();
        updateDesign({
            meritOperands: measuredFitMeritOperands(
                design.meritOperands, fitSnapshot.operand as unknown as SavedMeritOperand, fitConfig),
        });
        // The dialog's range fields already state the range being stored, so
        // the confirmation does not need to report a clip.
        const message = sx.fitAdded(
            fitSnapshot.operand.curveName, fitSnapshot.operand.sampleLambdas.length);
        flash('success', message);
        closeFitDialog();
    }, [fitSnapshot, fitConfig, design, updateDesign, checkpoint, sx]);
    const selectedExportCurves = curves.filter(curve => expSelected[curve.id] !== false);
    const setExportCurveSelected = (id: string, selected: boolean) => setField('expSelected', previous => ({
        ...previous,
        [id]: selected,
    }));
    const selectAllExportCurves = (selected: boolean) => setField('expSelected', Object.fromEntries(
        curves.map(curve => [curve.id, selected]),
    ));
    const col = (parsed?.columns?.[colIdx] || null) as (NonNullable<typeof parsed>['columns'][number] & { quantity?: string; isAbsorbance?: boolean; isPercent?: boolean }) | null;
    const colOv = ov[colIdx] || {};
    const setColOv = (patch: Record<string, unknown>) => setOv((previous) => ({
        ...previous,
        [colIdx]: { ...previous[colIdx], ...patch },
    }));
    const baseName = (fileName || 'spectrum').replace(/\.[^.]+$/, '');
    const defaultName = (parsed?.columns?.length as number) > 1 ? `${baseName}: ${col?.name || ''}` : baseName;
    const name = colOv.name ?? defaultName;
    const setName = (value: string) => setColOv({ name: value });
    const quantity = colOv.quantity || col?.quantity || 'T';
    const yscale = colOv.yscale || (col?.isAbsorbance ? 'absorbance' : (col?.isPercent ? 'percent' : 'fraction'));

    const importActions = useImportActions({
        sx, design: design as Parameters<typeof useImportActions>[0]['design'], updateDesign, checkpoint, flash, parsed, col, name, xUnit,
        quantity, yscale, fileName, colIdx, ov, aoi, pol,
        setLoading, clearStatus, setParsed, setFileName, setColIdx, setOv, setXUnit,
        setSelectedCurveId, setAoi, setPol,
    });
    const previewCurve = (selectedCurveId ? selectedCurve : null) || importActions.previewCurve || selectedCurve;
    const preview = useDesignPreview(design, previewCurve, missingMaterialIds);
    const previewShowCurves = useMemo(() => previewCurveSwitches(previewCurve), [previewCurve]);
    const onExport = useMeasuredExport({
        design, expFormat, curves: selectedExportCurves,
        xUnit: expXUnit, asPercent: expYScale === 'percent', flash, sx,
    });
    const [dStart, setDStart] = useState(evalParams?.lambdaStart ?? 400);
    const [dEnd, setDEnd] = useState(evalParams?.lambdaEnd ?? 800);
    const [dStep, setDStep] = useState(evalParams?.lambdaStep ?? 0.5);
    const [dAoi, setDAoi] = useState((evalParams?.thetas?.length ? evalParams.thetas : [0]).join(', '));
    const [dQ, setDQ] = useState({ T: true, R: true, A: true });
    const [dSP, setDSP] = useState(false);
    const onExportDesign = useDesignExport({
        design, evalMode, dStart, dEnd, dStep, dAoi, dQ, dSP, expFormat, flash, sx,
    });
    const curveEditor = useCurveEditorHost({
        kind: 'spectrum', listKey: 'measuredCurves', design: design as Parameters<typeof useCurveEditorHost>[0]['design'], updateDesign, checkpoint, flash: flash as (kind: string, message: string) => void, ce,
        onAdded: (added: Curve[]) => setSelectedCurveId(added[0]!.id),
    });

    return {
        design, tab, setTab, expSource, setExpSource, expFormat, setExpFormat,
        expXUnit, setExpXUnit, expYScale, setExpYScale,
        selectedExportCurves, setExportCurveSelected, selectAllExportCurves,
        parsed, fileName, colIdx, setColIdx, name, setName, loading, status,
        xUnit, setXUnit, quantity, yscale, setColOv, curves,
        aoi, setAoi, pol, setPol,
        selectedCurve, selectedCurveId, setSelectedCurveId,
        orphanFits, onRestoreFitCurves,
        fitDialogCurve, openFitDialog, closeFitDialog,
        fitConfig, setFitOption, fitSnapshot, onCreateFitOperand,
        // Spread the raw import actions first. Its `previewCurve` describes a
        // not-yet-added delimited table and is null after a direct JCAMP import;
        // the merged value below must win so stored/imported curves reach the
        // chart instead of being replaced by that null.
        ...importActions, onExport,
        previewCurve, previewData: preview.data, previewRange: preview.range,
        previewError: preview.error, previewShowCurves,
        dStart, setDStart, dEnd, setDEnd, dStep, setDStep, dAoi, setDAoi,
        dQ, setDQ, dSP, setDSP, onExportDesign, evalMode, missingMaterialIds, curveEditor,
    };
}
