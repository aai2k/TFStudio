import { useDesign } from '../../../../state/DesignContext.js';
import { useUnresolvedMaterials } from '../../../../utils/materials/useUnresolvedMaterials.js';
import { chartData, ellipsometryCurves, looksLikeCosDelta } from './model.js';
import {
    ellipsometryFitSnapshot, orphanEllipsometryFitBlocks, restoredEllipsometryCurves,
} from './fitModel.js';
import { useImportActions } from './importActions.js';
import { defaultCurveName } from './importedCurves.js';
import { useExportActions } from './exportActions.js';
import {
    clampedFitRange, defaultMeasuredFitOptions, measuredFitConstraintsInvalid,
    measuredFitMeritOperands,
} from '../spectrumExchange/model.js';
import { measuredEllipsometrySession, measuredEllipsometryView } from './sessionState.js';
import { useSplitWindowSession } from '../../windowSession.js';
import { useCurveEditorHost } from '../curveEditor/useCurveEditorHost.js';
import { useActionStatus } from '../chrome/actionStatus.js';
import type en from '../../../../constants/locales/en.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import type { fitDialogText } from './fitModel.js';
import type { SavedMeritOperand } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type Curve = ReturnType<typeof makeMeasuredCurve>;
type DesignContext = ReturnType<typeof useDesign>;
type Session = ReturnType<typeof measuredEllipsometrySession.read> & ReturnType<typeof measuredEllipsometryView.read>;
type SetField = <K extends keyof Session>(key: K, value: Session[K] | ((previous: Session[K]) => Session[K])) => void;
type Flash = ReturnType<typeof useActionStatus>['flash'];
type FitText = ReturnType<typeof fitDialogText>;
type FitProps = Pick<DesignContext, 'design' | 'updateDesign' | 'checkpoint'> & { curves: Curve[]; fitOptions: Session['fitOptions']; setField: SetField; flash: Flash; mx: typeof en.measuredEllipsometry; fitText: FitText };
type CurvePatch = Partial<Omit<Curve, 'aoi' | 'side'>> & { aoi?: number | null; side?: string };

const { useCallback, useMemo, useState } = React;

/**
 * Turning one measured Ψ or Δ into a merit target, through the dialog
 * Measured Spectra uses.
 */
function useFitDialog({ design, curves, fitOptions, setField, updateDesign, checkpoint, flash, mx, fitText }: FitProps) {
    const [fitCurveId, setFitCurveId] = useState<string | null>(null);
    const fitDialogCurve = useMemo(
        () => curves.find(curve => curve.id === fitCurveId) || null,
        [curves, fitCurveId]);
    const fitConfig = useMemo(() => clampedFitRange(design, {
        ...defaultMeasuredFitOptions(fitDialogCurve!),
        ...(fitDialogCurve ? fitOptions[fitCurveId!] : {}),
    }), [design, fitDialogCurve, fitCurveId, fitOptions]);
    const setFitOption = useCallback((key: string, value: unknown) => {
        if (!fitCurveId) return;
        setField('fitOptions', previous => ({
            ...previous,
            [fitCurveId]: { ...(previous[fitCurveId] || {}), [key]: value },
        }));
    }, [fitCurveId, setField]);
    const fitSnapshot = useMemo(
        () => ellipsometryFitSnapshot(design, fitDialogCurve, fitConfig),
        [design, fitDialogCurve, fitConfig]);
    const closeFitDialog = useCallback(() => setFitCurveId(null), []);
    const onCreateFitOperand = useCallback(() => {
        if (!fitSnapshot.operand) {
            flash('error', fitText.fitErrors[fitSnapshot.error as keyof typeof fitText.fitErrors] || fitText.fitErrors.range);
            return;
        }
        if (measuredFitConstraintsInvalid(fitConfig)) {
            flash('error', fitText.fitConstraintError);
            return;
        }
        checkpoint();
        updateDesign({
            // This snapshot's explicit inputs and factory defaults do not add row-reference fields.
            meritOperands: measuredFitMeritOperands(design.meritOperands, fitSnapshot.operand as SavedMeritOperand, fitConfig),
        });
        flash('success', mx.fitAdded(fitDialogCurve!.name, fitSnapshot.sampled!.lambdas.length));
        setFitCurveId(null);
    }, [fitSnapshot, fitConfig, fitDialogCurve, design, updateDesign, checkpoint, flash, fitText, mx]);
    return {
        fitDialogCurve, fitConfig, setFitOption, fitSnapshot, onCreateFitOperand, closeFitDialog,
        openFitDialog: (curve: Curve) => setFitCurveId(curve.id),
    };
}

// Edits to the curves already on the design.
function useCurveEdits({ design, updateDesign, checkpoint }: Pick<DesignContext, 'design' | 'updateDesign' | 'checkpoint'>) {
    const updateCurve = useCallback((id: string, patch: CurvePatch) => {
        checkpoint();
        updateDesign({
            measuredEllipsometry: ellipsometryCurves(design)
                .map(curve => (curve.id === id ? { ...curve, ...patch } : curve)),
        });
    }, [design, updateDesign, checkpoint]);

    // Visibility is a view state, not an edit, so it takes no undo checkpoint.
    const toggleCurve = useCallback((id: string) => {
        updateDesign({
            measuredEllipsometry: ellipsometryCurves(design).map(curve => (
                curve.id === id ? { ...curve, visible: curve.visible === false } : curve
            )),
        });
    }, [design, updateDesign]);

    const removeCurve = useCallback((id: string) => {
        checkpoint();
        updateDesign({
            measuredEllipsometry: ellipsometryCurves(design).filter(curve => curve.id !== id),
        });
    }, [design, updateDesign, checkpoint]);

    return { updateCurve, toggleCurve, removeCurve };
}

export function useMeasuredEllipsometry(mx: typeof en.measuredEllipsometry, xLabel: string, fitText: FitText, ce: typeof en.curveEditor) {
    const { design, updateDesign, checkpoint } = useDesign();
    const missingMaterialIds = useUnresolvedMaterials(design);
    const [session, setField] = useSplitWindowSession(
        measuredEllipsometrySession, measuredEllipsometryView, design);
    const {
        tab, parsed, fileName, colIdx, selectedCurveId, xUnit, aoi, side, deltaConvention,
        expSource, expXUnit, expSelected = {}, expStart, expEnd, expStep, expAoi,
        expDeltaConvention, ov = {},
        fitOptions = {}, panelWidth,
    } = session;
    const { status, flash, clear: clearStatus } = useActionStatus();
    const [loading, setLoading] = useState(false);

    const curves = ellipsometryCurves(design);
    const selectedCurve = curves.find(curve => curve.id === selectedCurveId) || null;
    const column = parsed?.columns?.[colIdx] || null;
    const override = ov[colIdx] || {};

    const importActions = useImportActions({
        design, updateDesign, checkpoint, flash, mx, setField: setField as Parameters<typeof useImportActions>[0]['setField'], setLoading, clearStatus, session,
    });
    const { columnQuantity, previewCurves, previewColumn, addCurves } = importActions;
    const edits = useCurveEdits({ design, updateDesign, checkpoint });
    const exportActions = useExportActions({ design, curves, session, missingMaterialIds, flash, mx });
    const fit = useFitDialog({
        design, curves, fitOptions, setField, updateDesign, checkpoint, flash, mx, fitText,
    });
    const curveEditor = useCurveEditorHost({
        kind: 'ellipsometry', listKey: 'measuredEllipsometry', design: design as Parameters<typeof useCurveEditorHost>[0]['design'], updateDesign, checkpoint, flash: flash as Parameters<typeof useCurveEditorHost>[0]['flash'], ce,
        onAdded: added => setField('selectedCurveId', added[0]!.id),
    });

    // A merit function loaded from a preset brings its fit targets but not the
    // curves behind them. The snapshots hold everything a curve needs, so the
    // measurement can be put back rather than imported again.
    const orphanFits = useMemo(() => orphanEllipsometryFitBlocks(design), [design]);
    const onRestoreFitCurves = useCallback(() => {
        const restored = restoredEllipsometryCurves(design);
        if (!restored) return;
        checkpoint();
        updateDesign(restored);
        flash('success', mx.fitCurvesRestored(restored.measuredEllipsometry!.length - curves.length));
    }, [design, updateDesign, checkpoint, flash, mx, curves.length]);

    // The preview follows the file being configured until a curve on the design
    // is picked, so the panel the operator is looking at is the one drawn.
    const previewSource = selectedCurve || previewColumn;
    const preview = useMemo(
        () => chartData(previewSource ? [previewSource] : [], xLabel),
        [previewSource, xLabel]);

    return {
        design, curves, selectedCurve, missingMaterialIds,
        // Which face a curve belongs to matters only when there is a coating
        // on each face to tell apart.
        hasBackCoating: (design.backLayers || []).length > 0,
        tab, setTab: (value: string) => setField('tab', value),
        panelWidth, setPanelWidth: (value: number | null) => setField('panelWidth', value),
        parsed, fileName, colIdx,
        // Configuring a column puts the preview back on the file, the way
        // Measured Spectra does: otherwise the plot keeps drawing whichever
        // imported curve was last clicked and the column controls look dead.
        setColIdx: (value: number) => { setField('colIdx', value); setField('selectedCurveId', null); },
        xUnit, setXUnit: (value: string) => setField('xUnit', value),
        aoi, setAoi: (value: number | null) => setField('aoi', value),
        side, setSide: (value: string) => setField('side', value),
        deltaConvention, setDeltaConvention: (value: string) => setField('deltaConvention', value),
        quantity: columnQuantity(colIdx),
        name: override.name || (column ? defaultCurveName(fileName, parsed!, column) : ''),
        setName: (value: string) => setField('ov', { ...ov, [colIdx]: { ...override, name: value } }),
        setColQuantity: (value: string) => {
            setField('ov', { ...ov, [colIdx]: { ...override, quantity: value } });
            setField('selectedCurveId', null);
        },
        setSelectedCurveId: (value: string | null) => setField('selectedCurveId', value),
        previewCurves, previewColumn, preview,
        onImport: importActions.onImport, queue: importActions.queue, loading, status,
        cosDeltaCurve: curves.find(looksLikeCosDelta) || null,
        onAddSelected: () => addCurves([previewColumn]),
        onAddAll: () => addCurves(previewCurves.filter((_, index) => !!columnQuantity(index))),
        ...edits, ...fit, orphanFits, onRestoreFitCurves, curveEditor,
        expSource, setExpSource: (value: string) => setField('expSource', value),
        expXUnit, setExpXUnit: (value: string) => setField('expXUnit', value),
        expSelected, setExpSelected: (id: string, on: boolean) => setField('expSelected', { ...expSelected, [id]: on }),
        expStart, setExpStart: (value: number | null) => setField('expStart', value),
        expEnd, setExpEnd: (value: number | null) => setField('expEnd', value),
        expStep, setExpStep: (value: number | null) => setField('expStep', value),
        expAoi, setExpAoi: (value: number | null) => setField('expAoi', value),
        expDeltaConvention, setExpDeltaConvention: (value: string) => setField('expDeltaConvention', value),
        ...exportActions,
    };
}
