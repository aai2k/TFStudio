import type { electronApi } from '../../../../backend/electronApi.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Curve = ReturnType<typeof makeMeasuredCurve>;
type Design = { name?: string; measuredCurves?: Curve[] };
type Flash = (kind: 'info' | 'success' | 'error', message: string) => void;
type Common = { design: Design; expFormat: string; flash: Flash; sx: typeof en.spectrumExchange };
type Host = Window & { electronAPI?: Pick<typeof electronApi, 'spectrumSaveFile'> };
type SaveResult = Awaited<ReturnType<typeof electronApi.spectrumSaveFile>> & { canceled?: boolean; error?: string; filePath?: string };
type Spectrum = { lambda: number[]; series: ({ theta: number } & Record<string, number | number[]>)[] };
type Params = { lambdaStart: number | null; lambdaEnd: number | null; lambdaStep: number | null; thetas: number[] };

import { evaluateOnAnalysisWorker } from '../../analysis/useAnalysisEvaluation.js';
import {
    designExportBaseName,
    designExportDocument,
    designExportSelection,
    measuredExportDocument,
} from './model.js';

const { useCallback } = React;

// The design's spectrum as Optical Evaluation computes it, averaged over the design's cone of
// incidence, from the backend.
function designSpectrum(design: Design, params: Params, evalMode: string) {
    return evaluateOnAnalysisWorker('opticalSpectra', { designs: [design], params, evalModes: [evalMode] })
        .then(spectra => (spectra as Spectrum[])[0]!);
}

export function useMeasuredExport({ design, expFormat, curves, xUnit, asPercent, flash, sx }: Common & { curves: Curve[]; xUnit: string; asPercent: boolean }) {
    return useCallback(async () => {
        const list = curves || [];
        if (!list.length) {
            flash('info', sx.nothingToExport);
            return;
        }
        const output = measuredExportDocument(design, expFormat, {
            curves: list, xUnit, asPercent,
        });
        try {
            const result = await (window as Host).electronAPI!.spectrumSaveFile(output.text, output.fileName) as SaveResult;
            if (result?.success) flash('success', sx.exported(result.filePath));
            else if (!result?.canceled) flash('error', sx.errExport(result?.error || ''));
        } catch (err) {
            flash('error', sx.errExport((err as { message: string }).message));
        }
    }, [design, expFormat, curves, xUnit, asPercent, sx]);
}

export function useDesignExport(options: Common & { evalMode: string; dStart: number | null; dEnd: number | null; dStep: number | null; dAoi: string; dQ: Record<string, boolean>; dSP: boolean }) {
    const { design, evalMode, dStart, dEnd, dStep, dAoi, dQ, dSP, expFormat, flash, sx } = options;
    return useCallback(async () => {
        const { thetas, quantities } = designExportSelection(dAoi, dQ);
        if (!quantities.length) {
            flash('info', sx.pickQuantity);
            return;
        }
        const params = { lambdaStart: dStart, lambdaEnd: dEnd, lambdaStep: dStep, thetas };
        const base = designExportBaseName(design);
        try {
            const spectrum = await designSpectrum(design, params, evalMode);
            if (!spectrum.lambda.length) {
                flash('error', sx.errParse);
                return;
            }
            const output = designExportDocument({
                spec: spectrum,
                design,
                quantities,
                includeSP: dSP,
                expFormat,
                base,
            });
            const result = await (window as Host).electronAPI!.spectrumSaveFile(output.text, output.fileName) as SaveResult;
            if (result?.success) flash('success', sx.exported(result.filePath));
            else if (!result?.canceled) flash('error', sx.errExport(result?.error || ''));
        } catch (err) {
            flash('error', sx.errExport((err as { message: string }).message));
        }
    }, [design, evalMode, dStart, dEnd, dStep, dAoi, dQ, dSP, expFormat, sx]);
}
