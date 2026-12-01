// Shapes emitted by tf-montecarlo. Spectral values are fractions and wavelengths
// are in nanometres; thickness perturbations are also in nanometres.
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { monteCarloRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';

export interface MonteCarloProgress { i: number; total: number }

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
    };
    spec: MonteCarloSpec | null;
    trials: MonteCarloTrial[] | null;
    environments: (MonteCarloEnvironment & MonteCarloSpread)[] | null;
}

export type RunResult = MonteCarloResult & { snapshot: ReturnType<typeof monteCarloRequest<SavedDesign>> };

export interface ErrorAnalysisSession {
    lambdaStart: number;
    lambdaEnd: number;
    lambdaStep: number;
    theta: number;
    polarization: string;
    char: string;
    nTrials: number;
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
