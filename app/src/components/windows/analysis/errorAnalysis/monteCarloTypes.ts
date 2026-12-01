// Shapes emitted by tf-montecarlo. Spectral values are fractions and wavelengths
// are in nanometres; thickness perturbations are also in nanometres.
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { monteCarloRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import type { SpectralUnitId } from '../../../../utils/physics/spectralAxis.js';

export interface MonteCarloProgress {
    i: number;
    total: number;
    stage?: 'delayGrid' | 'delayTrials';
    stageDone?: number;
}

export interface MonteCarloSpread {
    lambda: number[];
    theory: number[];
    mean: number[];
    stdev: number[];
    lower: number[];
    upper: number[];
    envLower: number[];
    envUpper: number[];
}

export interface MonteCarloEnvironment {
    id: string;
    number: number;
    name: string | null;
}

export interface MonteCarloYield {
    evaluated: number;
    passCount: number;
    yield: number | null;
    yieldInterval: [number, number] | null;
}

export interface MonteCarloSpec extends MonteCarloYield {
    nTrials: number;
    perQualifier: { label: string; failRate: number }[];
    environments?: (MonteCarloEnvironment & MonteCarloYield)[];
}

export interface MonteCarloTrial {
    i: number;
    dThkF: number[] | null;
    dThkB: number[] | null;
    dnF: number[] | null;
    dkF: number[] | null;
    dnB: number[] | null;
    dkB: number[] | null;
    spec: {
        allPass: boolean;
        passing: number;
        total: number;
        results: { label: string; pass: boolean | null; value: number | null; unit: string; env?: { number: number; name: string | null } }[];
    } | null;
}

export interface MonteCarloResult extends MonteCarloSpread {
    nTrials: number;
    char: string;
    seed: number;
    settings: {
        corridorSigma: number;
        rmsAbsNm: number;
        rmsRelPct: number;
        rmsReN: number;
        rmsImN: number;
        distribution: string;
        theta: number;
        polarization: string;
        threads?: number;
    };
    spec: MonteCarloSpec | null;
    trials: MonteCarloTrial[] | null;
    environments: (MonteCarloEnvironment & MonteCarloSpread)[] | null;
}

type OpticalView = { theta: number; polarization: 'avg' | 's' | 'p' };

export type SpectrumMonteCarloView = OpticalView & {
    kind: 'spectrum';
    side: 'front' | 'back' | 'total';
    char: 'T' | 'R' | 'A';
    lambdaStart: number;
    lambdaEnd: number;
    lambdaStep: number;
    wavenumberStep: number;
    evenIn: 'wavelength' | 'wavenumber';
    spectralUnit: SpectralUnitId;
    yScale?: 'percent' | 'fraction' | 'dB' | 'OD';
};

export type FieldMonteCarloView = OpticalView & {
    kind: 'field';
    side: 'front' | 'back';
    wavelengthNm: number;
    quantity: 'amplitude' | 'fractionSquared' | 'absoluteSquared';
    component: 'total' | 'tangential' | 'normal';
    xUnit: 'nm' | 'OT' | 'QWOT' | 'FWOT';
    axisRefNm: number;
};

export type DelayMonteCarloView = OpticalView & {
    kind: 'delay';
    side: 'front' | 'back';
    lambdaStart: number;
    lambdaEnd: number;
    response: 'R' | 'T';
    quantity: 'phase' | 'gd' | 'gdd' | 'tod' | 'cdc';
    referenceNm?: number;
};

export type MonteCarloView = SpectrumMonteCarloView | FieldMonteCarloView | DelayMonteCarloView;
export type MonteCarloViewKind = MonteCarloView['kind'];

/** Wavelength in nm, field depth in its selected units, and null for unavailable ordinates. */
export interface MonteCarloViewSpread {
    x: number[];
    theory: (number | null)[];
    mean: (number | null)[];
    stdev: (number | null)[];
    envLower: (number | null)[];
    envUpper: (number | null)[];
    validCounts: number[];
    layerBounds?: number[];
    xUnit?: FieldMonteCarloView['xUnit'];
    axisRefNm?: number;
    referenceNm?: number;
}

export interface CompletedMonteCarloView {
    resultId: string;
    completionOrder: number;
    key: string;
    view: MonteCarloView;
    environment: MonteCarloEnvironment;
    spread: MonteCarloViewSpread;
    corridorSigma: number;
    showEnvelope: boolean;
    yRange?: readonly [number | null, number | null];
}

export type RunResult = MonteCarloResult & {
    snapshot: ReturnType<typeof monteCarloRequest<SavedDesign>>;
    viewResults?: CompletedMonteCarloView[];
};

export interface ErrorAnalysisSession {
    lambdaStart: number;
    lambdaEnd: number;
    lambdaStep: number;
    theta: number;
    polarization: string;
    char: string;
    viewKind: MonteCarloViewKind;
    spectrumSide: SpectrumMonteCarloView['side'];
    spectralUnit: SpectralUnitId;
    wavenumberStep: number;
    spectrumYScale: NonNullable<SpectrumMonteCarloView['yScale']>;
    spectrumYAuto: boolean;
    spectrumYMin: number;
    spectrumYMax: number;
    fieldSide: FieldMonteCarloView['side'];
    fieldTheta: number;
    fieldPolarization: FieldMonteCarloView['polarization'];
    fieldWavelength: number | null;
    fieldQuantity: FieldMonteCarloView['quantity'];
    fieldComponent: FieldMonteCarloView['component'];
    fieldXUnit: FieldMonteCarloView['xUnit'];
    fieldAxisFromDesign: boolean;
    fieldAxisReference: number | null;
    delaySide: DelayMonteCarloView['side'];
    delayTheta: number;
    delayPolarization: DelayMonteCarloView['polarization'];
    delayStart: number;
    delayEnd: number;
    delayResponse: DelayMonteCarloView['response'];
    delayQuantity: DelayMonteCarloView['quantity'];
    delayShowReference: boolean;
    delayReference: number | null;
    delayYAuto: boolean;
    delayYMin: number | null;
    delayYMax: number | null;
    nTrials: number;
    threads: string;
    corridorSigma: number;
    rmsAbsNm: number;
    rmsRelPct: number;
    rmsReN: number;
    rmsImN: number;
    distribution: string;
    perMaterial: boolean;
    keepOPT: boolean;
    showEnvelope: boolean;
    showEditor: boolean;
    showTable: boolean;
    seed: number | null;
    result: RunResult | null;
}
