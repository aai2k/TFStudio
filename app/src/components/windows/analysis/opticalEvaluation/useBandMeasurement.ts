import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import type { ExtremumBracket, Reading, WavelengthBand } from './bandMeasurements.js';

declare const React: typeof import('react');
const { useMemo } = React;

type Setup = {
    design: SavedDesign | undefined; curve: string | undefined; aoi: number | undefined;
    notch: boolean; absolute: boolean; levels: number[]; flag: number;
};
type Request = Setup & { band: WavelengthBand; extremumBrackets: ExtremumBracket[] | undefined };
type Answer = Reading | { sampleLimit: number };

export function useBandMeasurement(open: boolean, setup: Setup, band: WavelengthBand, extremumBrackets: ExtremumBracket[] | undefined) {
    const request = useMemo<Request>(() => ({ ...setup, band, extremumBrackets }), [setup, band, extremumBrackets]);
    const active = open && !!setup.design && !!setup.curve;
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
