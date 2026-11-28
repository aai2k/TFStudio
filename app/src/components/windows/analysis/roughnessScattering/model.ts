import { embedDesignMaterials } from '../../../../utils/materials/designMaterials.js';
import { isCoated } from '../../../../utils/physics/coatedFace.js';
import {
    countInterfaces, extrapolateSlicing, GRADED_SLICES, resolveRanges, resolveSigmas,
    roughenBackStack, roughenFrontStack,
} from '../../../../utils/physics/scattering.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import type { ScatterCurve } from './figure.js';

type Side = 'front' | 'back';
type Roughness = { mode: string; sigma: number; range: string; sigmas: number[]; backSigmas: number[]; ranges: string[]; backRanges: string[] };
type SideRoughness = { sigmas: number[]; ranges: string[] };
type Spectrum = { lambda: number[]; T: number[]; R: number[]; A: number[]; Ts?: number[]; Rs?: number[]; As?: number[]; Tp?: number[]; Rp?: number[]; Ap?: number[] };
type Answer = { lambda: number[]; series: Array<Omit<Spectrum, 'lambda'>> }[];
type Meta = { short: boolean; long: boolean; thinned: Record<Side, number[]> };
type Roughened = { thinned: number[]; materials: NonNullable<SavedDesign['materials']>; layers: SavedLayer[] };

// A face is roughened only when it is coated: one with no layers, or with
// layers of 0 nm alone, keeps its bare surface and has no interface.
const coated = (layers: SavedLayer[] | undefined) => isCoated((layers || []).map(layer => layer.thickness));
const interfacesOf = (layers: SavedLayer[] | undefined) => (coated(layers) ? countInterfaces(layers!.length) : 0);

export function getRoughnessContext(design: SavedDesign | null | undefined, evalMode: string) {
    const hasBack = coated(design?.backLayers);
    const activeSides: Side[] = evalMode === 'back'
        ? ['back']
        : evalMode === 'total'
            ? (hasBack ? ['front', 'back'] : ['front'])
            : ['front'];
    const frontN = interfacesOf(design?.frontLayers);
    const backN = interfacesOf(design?.backLayers);
    const nIfaces = activeSides.reduce((sum, side) => sum + (side === 'back' ? backN : frontN), 0);
    return { hasBack, activeSides, frontN, backN, nIfaces };
}

/** σ and roughness kind for every interface of one side, in the editor's order. */
function sideRoughness(rough: Roughness, side: Side, count: number): SideRoughness {
    const back = side === 'back';
    const spec = {
        mode: rough.mode, sigma: rough.sigma, range: rough.range,
        sigmas: back ? rough.backSigmas : rough.sigmas,
        ranges: back ? rough.backRanges : rough.ranges,
    };
    return { sigmas: resolveSigmas(spec, count), ranges: resolveRanges(spec, count) };
}

const hasShortRange = ({ sigmas, ranges }: SideRoughness) => sigmas.some((s, i) => s > 0 && ranges[i] === 'short');
const hasLongRange = ({ sigmas, ranges }: SideRoughness) => sigmas.some((s, i) => s > 0 && ranges[i] === 'long');

/**
 * `design` with every rough interface made a transition layer (scattering.js), `slices` graded
 * sub-layers to each short-range one, the transition layers' materials among the design's
 * definitions. A side that is not coated keeps its bare surface; the sides the evaluation does
 * not read are left as they are. `thinned` lists, per side, the layers the transition layers
 * thinned to nothing.
 */
function roughDesign(embedded: SavedDesign, sides: Record<Side, SideRoughness>, evalMode: string, slices: number) {
    const ids = {
        incident: embedded.incidentMedium, substrate: embedded.substrate?.material, exit: embedded.exitMedium,
    };
    const thinned: Record<Side, number[]> = { front: [], back: [] };
    let materials = embedded.materials;
    const roughen = (side: Side, layers: SavedLayer[] | undefined, make: (layers: SavedLayer[]) => Roughened) => {
        if (!coated(layers)) return layers || [];
        const result = make(layers!);
        thinned[side] = result.thinned;
        materials = { ...materials, ...result.materials };
        return result.layers;
    };
    const frontLayers = evalMode === 'back' ? embedded.frontLayers
        : roughen('front', embedded.frontLayers, layers => roughenFrontStack(
            layers as Parameters<typeof roughenFrontStack>[0], ids as Parameters<typeof roughenFrontStack>[1], sides.front, slices,
        ) as unknown as Roughened);
    const backLayers = evalMode === 'back' || evalMode === 'total'
        ? roughen('back', embedded.backLayers, layers => roughenBackStack(
            layers as Parameters<typeof roughenBackStack>[0], { substrate: ids.substrate, exit: ids.exit } as Parameters<typeof roughenBackStack>[1], sides.back, slices,
        ) as unknown as Roughened)
        : embedded.backLayers;
    return {
        design: {
            ...embedded,
            ...(embedded.surfaceMode === 'symmetric' ? { surfaceMode: 'both_independent' } : {}),
            frontLayers, backLayers, ...(materials ? { materials } : {}),
        },
        thinned,
    };
}

/**
 * The backend request for the specular R and T of the design with and without interface
 * roughness: the design, then the rough one with GRADED_SLICES graded sub-layers per short-range
 * interface, then, when an interface is short-range, with twice as many, which
 * extrapolateSlicing combines with the first. The spectra are averaged over the design's cone of
 * incidence. `meta` is what roughnessResultOf needs of the request. Null for a design with no
 * layers.
 */
export function roughnessRequest({
    design, params, rough, evalMode = 'front', context = getRoughnessContext(design, evalMode),
}: { design: SavedDesign; params: { lambdaStart: number; lambdaEnd: number; lambdaStep: number; theta?: number }; rough: Roughness; evalMode?: string; context?: ReturnType<typeof getRoughnessContext> }) {
    if (!design?.frontLayers) return null;
    const embedded = embedDesignMaterials(design);
    const sides = {
        front: sideRoughness(rough, 'front', context.frontN),
        back: sideRoughness(rough, 'back', context.hasBack ? context.backN : 0),
    };
    const active = context.activeSides.map(side => sides[side]);
    const short = active.some(hasShortRange);
    const coarse = roughDesign(embedded, sides, evalMode, GRADED_SLICES);
    const designs = [embedded, coarse.design];
    if (short) designs.push(roughDesign(embedded, sides, evalMode, 2 * GRADED_SLICES).design);
    return {
        request: {
            designs,
            evalModes: designs.map(() => evalMode),
            params: {
                lambdaStart: params.lambdaStart, lambdaEnd: params.lambdaEnd,
                lambdaStep: params.lambdaStep, thetas: [params.theta ?? 0],
            },
        },
        meta: { short, long: active.some(hasLongRange), thinned: coarse.thinned },
    };
}

// The spectrum of design `index` of an answer, with the curves a window switches between.
function spectrumOf(answer: Answer, index: number): Spectrum | null {
    const one = answer?.[index];
    const series = one?.series?.[0];
    if (!series) return null;
    return {
        lambda: one.lambda, T: series.T, R: series.R, A: series.A,
        Ts: series.Ts, Rs: series.Rs, As: series.As, Tp: series.Tp, Rp: series.Rp, Ap: series.Ap,
    };
}

/** The R and T curves both spectra carry, keyed as the curve switches are. */
function pairCurves(smooth: Spectrum, withRoughness: Spectrum) {
    const ideal: Partial<Record<ScatterCurve, number[]>> = {};
    const specular: Partial<Record<ScatterCurve, number[]>> = {};
    for (const key of ['R', 'T', 'Rs', 'Ts', 'Rp', 'Tp'] as const) {
        if (!smooth[key] || !withRoughness[key]) continue;
        ideal[key] = smooth[key];
        specular[key] = withRoughness[key];
    }
    return { ideal, specular };
}

/**
 * Specular R and T of the design with and without interface roughness, from the backend's answer
 * to roughnessRequest: `{ data, error }`. `loss` is the averaged-polarization specular loss,
 * smooth (R + T) minus rough (R + T). With a short-range interface the rough spectrum is the
 * extrapolation of the two slicings; otherwise the first one alone.
 */
export function roughnessResultOf(answer: Answer, meta: Meta) {
    const smooth = spectrumOf(answer, 0);
    const coarse = spectrumOf(answer, 1);
    if (!smooth || !coarse) return { data: null, error: null };
    const withRoughness = meta.short ? extrapolateSlicing(coarse, spectrumOf(answer, 2)!) : coarse;
    const loss = smooth.lambda.map((_, i) =>
        (smooth.R[i]! + smooth.T[i]!) - (withRoughness.R[i]! + withRoughness.T[i]!));
    return {
        data: {
            lambda: smooth.lambda,
            ...pairCurves(smooth, withRoughness),
            loss,
            thinned: meta.thinned,
            hasLongRange: meta.long,
        },
        error: null,
    };
}
