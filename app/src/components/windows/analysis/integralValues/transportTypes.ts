// The opticalSpectra worker response is the renderer adapter's series format.
export type Spectrum = { lambda: number[]; series: ({ theta: number } & Record<string, number | number[]>)[] };
export type IntegralSpectrum = { lambda: number[]; [channel: string]: number | number[] };

// Non-finite Rust numbers cross the JSON boundary as null; the window turns
// those it displays into NaN, as it did for the JavaScript calculation.
export type IntegralAnswer = {
    value: number | null; min: number | null; max: number | null;
    lamAtMin: number | null; lamAtMax: number | null;
    lamMin: number | null; lamMax: number | null; nSamples: number;
    covered: boolean; spectrumSpan: [number | null, number | null];
};
export type IntegralResult = Omit<IntegralAnswer, 'value' | 'min' | 'max' | 'lamAtMin' | 'lamAtMax' | 'spectrumSpan'> & {
    value: number; min: number; max: number; lamAtMin: number; lamAtMax: number;
    spectrumSpan: number[];
};
