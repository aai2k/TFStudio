import type { electronApi } from '../../../../backend/electronApi.js';
import type { EllipsometryView } from '../../../../backend/types/EllipsometryView.js';
import type { measuredEllipsometrySession, measuredEllipsometryView } from './sessionState.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Session = ReturnType<typeof measuredEllipsometrySession.read> & ReturnType<typeof measuredEllipsometryView.read>;
type Design = Parameters<typeof measuredDocument>[0];
type Curve = Parameters<typeof measuredDocument>[1]['curves'][number];
type Options = { design: Design; curves: Curve[]; session: Session; missingMaterialIds: string[];
    flash: (kind: 'info' | 'error' | 'success', message: string) => void; mx: typeof en.measuredEllipsometry };
type Host = Window & { electronAPI?: Pick<typeof electronApi, 'spectrumSaveFile'> };
type SaveResult = Awaited<ReturnType<typeof electronApi.spectrumSaveFile>> & { canceled?: boolean; error?: string; filePath?: string };
type Sweep = { x: EllipsometryView['x']; psi: EllipsometryView['psiDeg']; delta: EllipsometryView['deltaDeg'] };

/**
 * Writing measured Ψ/Δ, or the design's own, to a file.
 */
import { evaluateOnAnalysisWorker } from '../../analysis/useAnalysisEvaluation.js';
import { calculatedDocument, measuredDocument } from './model.js';

const { useCallback } = React;

export function useExportActions({ design, curves, session, missingMaterialIds, flash, mx }: Options) {
    const {
        expSelected = {}, expXUnit, expStart, expEnd, expStep, expAoi, side, expDeltaConvention,
    } = session;

    const save = useCallback(async (document: ReturnType<typeof measuredDocument>) => {
        if (!document.text) {
            flash('info', mx.nothingToExport);
            return;
        }
        try {
            const result = await (window as Host).electronAPI!.spectrumSaveFile(document.text, document.fileName) as SaveResult;
            if (result?.success) flash('success', mx.exported(result.filePath));
            else if (!result?.canceled) flash('error', mx.errExport(result?.error || ''));
        } catch (err) {
            flash('error', mx.errExport((err as { message: string }).message));
        }
    }, [flash, mx]);

    const onExportMeasured = useCallback(() => {
        const chosen = curves.filter(curve => expSelected[curve.id] !== false);
        return save(measuredDocument(design, { curves: chosen, xUnit: expXUnit }));
    }, [curves, expSelected, design, expXUnit, save]);

    const onExportCalculated = useCallback(async () => {
        if (missingMaterialIds.length) {
            flash('error', mx.errMaterials(missingMaterialIds.join(', ')));
            return;
        }
        const options = {
            lambdaStart: Number(expStart), lambdaEnd: Number(expEnd), lambdaStep: Number(expStep),
            thetaDeg: Number(expAoi), side, deltaConvention: expDeltaConvention, xUnit: expXUnit,
        };
        let spectrum;
        try {
            // The design's own Ψ and Δ come from the backend, Δ in the convention asked for.
            [spectrum] = await evaluateOnAnalysisWorker('ellipsometrySweeps', {
                designs: [design],
                options: {
                    mode: 'spectral', side, lambdaStart: Math.min(options.lambdaStart, options.lambdaEnd),
                    lambdaEnd: Math.max(options.lambdaStart, options.lambdaEnd), lambdaStep: options.lambdaStep,
                    thetaDeg: options.thetaDeg, deltaConvention: expDeltaConvention,
                },
            }) as Sweep[];
        } catch (err) {
            flash('error', mx.errExport((err as { message: string }).message));
            return;
        }
        await save(calculatedDocument(design, options, spectrum!));
    }, [design, expStart, expEnd, expStep, expAoi, side, expDeltaConvention, expXUnit,
        missingMaterialIds, flash, mx, save]);
    return { onExportMeasured, onExportCalculated };
}
