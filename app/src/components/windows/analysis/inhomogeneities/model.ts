import { embedDesignMaterials } from '../../../../utils/materials/designMaterials.js';
import { expandWithInterlayers } from '../../../../utils/physics/inhomogeneity.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
export type Side = 'front' | 'back';
export type Interlayer = { afterIndex: number; thickness: number; profile: string; slices: number; enabled?: boolean };
export type Inhomogeneity = { interlayers: Interlayer[]; backInterlayers: Interlayer[] };
export type CurveKey = 'T' | 'R' | 'A' | 'Ts' | 'Rs' | 'As' | 'Tp' | 'Rp' | 'Ap';
export type Spectrum = { lambda: number[] } & Partial<Record<CurveKey, number[]>>;
export type SpectrumAnswer = { lambda: number[]; series: Partial<Record<CurveKey, number[]>>[] }[];

/** What a new interlayer row holds before it is edited: 5 nm, a linear profile, 10 slices. */
export const NEW_INTERLAYER = Object.freeze({ thickness: 5, profile: 'linear', slices: 10, enabled: true });

export function activeDesignSides(design: SavedDesign | null | undefined, evalMode: string): Side[] {
    const hasBack = (design?.backLayers?.length || 0) > 0;
    if (evalMode === 'back') return ['back'];
    if (evalMode === 'total') return hasBack ? ['front', 'back'] : ['front'];
    return ['front'];
}

/**
 * `design` with the graded sublayers of the interlayers `inh` lists inserted in its layer lists
 * (expandWithInterlayers), each sublayer a material of its own among the design's definitions.
 * Interlayers can go on one face of a symmetric design, so the faces are scored as built, not
 * the back as the mirror of the front.
 */
export function interlayerDesign(design: SavedDesign, inh: Inhomogeneity) {
    const embedded = embedDesignMaterials(design);
    const substrate = design.substrate?.material;
    const front = expandWithInterlayers(design.frontLayers || [], design.incidentMedium, substrate, inh.interlayers, 'front');
    const back = expandWithInterlayers(design.backLayers || [], substrate, design.exitMedium, inh.backInterlayers, 'back');
    return {
        ...embedded,
        ...(design.surfaceMode === 'symmetric' ? { surfaceMode: 'both_independent' } : {}),
        frontLayers: front.layers,
        backLayers: back.layers,
        materials: { ...embedded.materials, ...front.materials, ...back.materials },
    };
}

/**
 * The backend request for the spectra of `design` as it is and with the interlayers `inh` in
 * place, scored as `evalMode` says, over the wavelength range of `params` at its angle
 * (averaged over the design's cone of incidence, as Optical Evaluation averages its spectrum).
 * Null for a design with no layers.
 */
export function inhomogeneityRequest({ design, params, inh, evalMode }: { design: SavedDesign; params: { lambdaStart: number; lambdaEnd: number; lambdaStep: number; theta?: number }; inh: Inhomogeneity; evalMode: string }) {
    if (!design?.frontLayers) return null;
    return {
        designs: [design, interlayerDesign(design, inh)],
        evalModes: [evalMode, evalMode],
        params: {
            lambdaStart: params.lambdaStart, lambdaEnd: params.lambdaEnd,
            lambdaStep: params.lambdaStep, thetas: [params.theta ?? 0],
        },
    };
}

// The spectrum of design `index` of an answer: `{ lambda, T, R, A, Ts, Rs, As, Tp, Rp, Ap }`.
function spectrumOf(answer: SpectrumAnswer | null | undefined, index: number): Spectrum | null {
    const one = answer?.[index];
    const series = one?.series?.[0];
    if (!series) return null;
    return {
        lambda: one.lambda,
        T: series.T, R: series.R, A: series.A,
        Ts: series.Ts, Rs: series.Rs, As: series.As,
        Tp: series.Tp, Rp: series.Rp, Ap: series.Ap,
    };
}

/** The homogeneous and the graded spectrum of an answer to inhomogeneityRequest. */
export function inhomogeneitySpectraOf(answer: SpectrumAnswer | null | undefined) {
    return { baseline: spectrumOf(answer, 0), perturbed: spectrumOf(answer, 1) };
}

/** The design the specification verdict is judged on with the interlayers in place. */
export function buildSpecificationInputs(design: SavedDesign, inh: Inhomogeneity) {
    return { specDesign: interlayerDesign(design, inh) };
}
