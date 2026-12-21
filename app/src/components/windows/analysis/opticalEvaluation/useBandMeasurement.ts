import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { bracketExtrema, type ExtremumBracket, type Reading, type WavelengthBand } from './bandMeasurements.js';
import type { BandCurve } from './bandCurves.js';

declare const React: typeof import('react');
const { useMemo } = React;

type Options = { notch: boolean; absolute: boolean; levels: number[]; flag: number; extrema: boolean };
type Setup = {
    design?: SavedDesign; curve: string | undefined; aoi: number | undefined;
    samples?: { x: number[]; y: number[]; extrema: boolean };
    notch: boolean; absolute: boolean; levels: number[]; flag?: number;
};
type Request = Setup & { band: WavelengthBand; extremumBrackets: ExtremumBracket[] | undefined };
type Answer = Reading | { sampleLimit: number } | { noSamples: true } | { conflictingSamples: true };

export function useBandMeasurement(open: boolean, selected: BandCurve | undefined, band: WavelengthBand,
    { notch, absolute, levels, flag, extrema }: Options) {
    const curve = selected?.key;
    const aoi = selected?.aoi;
    const design = selected && 'design' in selected ? selected.design : undefined;
    const measured = selected && 'samples' in selected ? selected.samples : undefined;
    const setup = useMemo<Setup>(() => ({
        curve, aoi, notch, absolute, levels,
        ...(measured ? { samples: { ...measured, extrema } } : { design, flag }),
    }), [curve, aoi, notch, absolute, levels, measured, extrema, design, flag]);
    const extremumBrackets = useMemo(() => extrema && selected && 'design' in selected
        ? bracketExtrema(selected.lambda, selected.ys, band) : undefined, [extrema, selected, band]);
    const request = useMemo<Request>(() => ({ ...setup, band, extremumBrackets }), [setup, band, extremumBrackets]);
    const active = open && !!selected;
    const reading = useAnalysisEvaluation<Answer, Request>(active, 'bandMeasurements', request);
    const previous = reading.payload;
    const answered = active && previous === request;
    const pending = active && !answered;
    // Keep the last reading across band edits. A change to the curve or measurement setup clears it.
    const sameSetup = previous && (Object.keys(setup) as (keyof Setup)[]).every(key => previous[key] === setup[key]);
    const data = active && sameSetup ? reading.data : null;
    const result = data && 'levels' in data ? data : null;
    return {
        result,
        pending,
        reply: answered ? reading.data : null,
        error: answered ? reading.error : null,
    };
}
