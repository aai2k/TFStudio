/**
 * 3D surface spec — default spec construction, axis sampling, and the
 * exact-λ set the surface compute will query (for worker pre-sampling).
 */

import { buildLambdaGrid, lambdaGridSampleCount } from '../thinFilmMath.js';
import { buildAxisVarOptions, sweptLayers } from './axisVars.js';
import type { SavedDesign } from '../../io/newDesign.js';

// What a surface can show: a curve's quantities but the phase, which has no
// value of its own at a point, only along a line it is unwrapped on.
export const Z_QUANTITIES = [
    'T', 'R', 'A', 'gdR', 'gdT', 'gddR', 'gddT', 'todR', 'todT', 'psi', 'delta', 'MF',
];
export const COLORSCALES = ['Turbo', 'Jet', 'Viridis', 'Cividis', 'Hot', 'Portland', 'Electric', 'Greys'];

/**
 * The samples an axis asked for `steps` gets: that many, rounded, and at least
 * the two a grid axis needs. A count that is not finite gives two, so a step
 * typed fine enough to overflow cannot reach an array length.
 */
export function axisSampleCount(steps: number) {
    const count = Math.round(steps);
    return Number.isFinite(count) ? Math.max(2, count) : 2;
}

/** Number of points an axis requests before building its grid. */
export function axisPointCount(from: number, to: number, steps: number, step?: number) {
    const size = Math.abs(step ?? 0);
    if (!(size > 0)) return axisSampleCount(steps);
    return Math.max(2, lambdaGridSampleCount(Math.min(from, to), Math.max(from, to), size));
}

/** Linearly spaced sample array (inclusive), `axisSampleCount(steps)` long. */
export function linspace(from: number, to: number, steps: number) {
    const n = axisSampleCount(steps);
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = from + (to - from) * (i / (n - 1));
    return out;
}

/**
 * The samples of a surface axis. With `step`, the spacing the axis was asked
 * for, they are from + i × step and then `to` after one shorter interval when
 * the step does not divide the range, as a spectrum's wavelengths are
 * (buildLambdaGrid), so the step entered is the spacing sampled; a range with
 * no span, or a step too fine to count, gives the two ends. Without a step,
 * `steps` samples spread evenly (linspace).
 */
export function axisValues(from: number, to: number, steps: number, step?: number) {
    if (!(Math.abs(step!) > 0)) return linspace(from, to, steps);
    const size = Math.abs(step!);
    const lo = Math.min(from, to), hi = Math.max(from, to);
    if (!Number.isFinite((hi - lo) / size)) return [from, to];
    const values = buildLambdaGrid(lo, hi, size);
    if (values.length < 2) return [from, to];
    return from <= to ? values : values.reverse();
}

/**
 * The step a wavelength axis is computed at in one spectrum: the axis's own
 * step when it has one, else the even spacing of its samples. The spectrum
 * rebuilds its wavelengths from the ends and this step (buildLambdaGrid).
 */
export function lambdaRowStep(lambdas: number[], axisStep?: number) {
    if (Math.abs(axisStep!) > 0) return Math.abs(axisStep!);
    return (lambdas[lambdas.length - 1]! - lambdas[0]!) / (lambdas.length - 1);
}

/**
 * Build a default 3D surface spec for a design.
 *   X = the thickness of the swept side's first stored layer (axisVars.js
 *   sweptSide), Y = its second (or AOI if <2 layers), Z = T. Sensible ranges
 *   around the nominal values.
 */
export function makeDefaultSurfaceSpec(design: SavedDesign | null | undefined, defaults: { surfaceMode?: string; [key: string]: unknown } = {}) {
    const layers = sweptLayers(design);
    const d0 = layers[0]?.thickness ?? 100;
    const hasL0 = layers.length >= 1;
    const hasL1 = layers.length >= 2;
    const d1 = layers[1]?.thickness ?? 100;
    const compact = (value: number) => Math.round(value * 1000) / 1000;
    return {
        z: 'T',
        polarization: 'avg',
        surfaceMode: defaults.surfaceMode || 'front',
        fixedLambda_nm: 550,
        fixedAOI_deg: 0,
        xVar: hasL0 ? 'thk:0' : 'wavelength',
        xFrom: hasL0 ? compact(Math.max(1, d0 * 0.5)) : 400,
        xTo:   hasL0 ? compact(d0 * 1.5) : 800,
        xSteps: 40,
        yVar: hasL1 ? 'thk:1' : 'aoi',
        yFrom: hasL1 ? compact(Math.max(1, d1 * 0.5)) : 0,
        yTo:   hasL1 ? compact(d1 * 1.5) : 60,
        ySteps: 40,
        colorscale: 'Turbo',
        ...defaults,
    };
}

/**
 * Axis title for a surface axis variable. `labels` is t.plotEngine, which carries
 * the translated names for the wavelength and AOI axes; layer variables are
 * designations rather than words and read the same in every language.
 */
export function surfaceAxisLabel(varTok: string, design: SavedDesign | null | undefined, labels: { varWavelength: string; varAOI: string }) {
    if (varTok === 'wavelength') return labels.varWavelength;
    if (varTok === 'aoi') return labels.varAOI;
    const opts = buildAxisVarOptions(design, true);
    const found = opts.find(o => o.value === varTok);
    return found ? found.label : varTok;
}
