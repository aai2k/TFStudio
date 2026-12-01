/**
 * The part of the JavaScript app's thin-film math that is not a calculation of the optics:
 * conventions and unit conversions the windows apply to numbers the backend computed. The
 * optics itself (the transfer matrices, the spectra, the field, the admittances, the phase)
 * runs in Rust, so what evaluates is not here.
 */

// Delta as the calculation returns it is `arg(r_p) - arg(r_s) + 180` degrees, in this program's
// time convention. What an ellipsometer writes is the complex conjugate, `360 - Delta`: the
// Azzam-Bashara sign. Psi is the same either way, being a magnitude ratio.
const conjugateDelta = (delta: number[]) => delta.map(value => (((360 - value) % 360) + 360) % 360);

/**
 * The convention the calculation returns Delta in, named so a measured Delta can be moved into
 * it with convertDeltaConvention before it is scored against a calculated one.
 */
export const CALCULATED_DELTA_CONVENTION = 'reversed';

/**
 * Delta in the convention asked for, given Delta as the calculation returns it. 'azzam' is
 * what an instrument writes, 360° − Delta; anything else leaves the value alone.
 *
 * @param {number[]} delta  degrees
 * @param {string} convention
 * @returns {number[]} degrees in [0°, 360°)
 */
export function toDeltaConvention(delta: number[], convention: string) {
    if (convention !== 'azzam') return delta;
    return conjugateDelta(delta);
}

/**
 * Delta moved from the convention it is in to another one. The two differ by the same
 * conjugation, which is its own inverse, so the direction does not change the arithmetic.
 *
 * @param {number[]} delta  degrees
 * @param {string} from     the convention the values are in
 * @param {string} to       the convention to draw them in
 * @returns {number[]} degrees in [0°, 360°)
 */
export function convertDeltaConvention(delta: number[], from: string, to: string) {
    return from === to ? delta : conjugateDelta(delta);
}

// ── Refractive-index profile ──────────────────────────────────────────────────

/**
 * Refractive-index profile n(z) and extinction-coefficient profile k(z) of the
 * layer stack vs geometrical depth, at a single wavelength.
 *
 * This is a structural (non-optical) representation: there is no wave physics
 * here: n and k are just the dispersive material values sampled at `lambda`
 * and laid out as a step function of physical depth z. Depth runs from the
 * incident medium (z < 0, shown as a short lead-in segment), through each
 * layer in the order light meets it, into the substrate (z > total, shown as a
 * short tail). Step edges sit exactly on the layer boundaries.
 *
 * This is the refractive-index profile (Re(n) and Im(n)); the
 * material-coloured bands the UI draws behind the curve are an
 * alternative "bar diagram" representation.
 *
 * The arrays are ready for a left-hand horizontal-vertical step line
 * step): y[i] is held constant from x[i] to x[i+1].
 *
 * @param {{n:number,k:number}} n0    incident medium (n,k ≥ 0)
 * @param {{n:number,k:number}} ns    substrate (n,k ≥ 0)
 * @param {{n:number,k:number,d:number,materialId?:string,name?:string}[]} layers
 *        the layers in the order light meets them, incident side first, as
 *        frontLayers holds them (the reverse of deposition order), d in nm
 * @param {{leadFrac?:number,minLead?:number}} [opts]
 * @returns {{
 *   z:number[], n:number[], k:number[],
 *   layerBounds:number[], validLayers:object[],
 *   n0:{n:number,k:number}, ns:{n:number,k:number},
 *   totalThk:number, optThk:number, maxN:number, minN:number
 * } | null}
 */
export function computeRIProfile(n0: { n: number; k: number }, ns: { n: number; k: number }, layers: Array<{ n: number; k: number; d: number; materialId?: string; name?: string }>, opts: { leadFrac?: number; minLead?: number } = {}) {
    const valid = (layers || []).filter(l => l && l.d > 0);
    if (!valid.length) return null;

    const leadFrac = opts.leadFrac ?? 0.06;
    const minLead  = opts.minLead  ?? 8;

    // Cumulative geometrical boundaries: [0, d1, d1+d2, …, totalThk]
    const layerBounds = [0];
    let acc = 0;
    for (const l of valid) { acc += l.d; layerBounds.push(acc); }
    const totalThk = acc;
    const lead = Math.max(minLead, totalThk * leadFrac);

    // Left-hand-step ('hv') node lists. See JSDoc for the index alignment:
    //   x = [ -lead, 0, b1, …, b_{N-1}, bN, bN+lead ]
    //   y = [   n0 , n1, n2, …,  nN   , ns,   ns    ]
    const z = [-lead, 0];
    const n = [n0.n, valid[0]!.n];
    const k = [n0.k, valid[0]!.k];
    for (let i = 1; i < valid.length; i++) {
        z.push(layerBounds[i]!);
        n.push(valid[i]!.n);
        k.push(valid[i]!.k);
    }
    z.push(totalThk, totalThk + lead);
    n.push(ns.n, ns.n);
    k.push(ns.k, ns.k);

    let optThk = 0, maxN = n0.n, minN = n0.n;
    for (const l of valid) {
        optThk += l.n * l.d;
        if (l.n > maxN) maxN = l.n;
        if (l.n < minN) minN = l.n;
    }
    maxN = Math.max(maxN, ns.n);
    minN = Math.min(minN, ns.n);

    return {
        z, n, k, layerBounds,
        validLayers: valid,
        n0: { n: n0.n, k: n0.k },
        ns: { n: ns.n, k: ns.k },
        totalThk, optThk, maxN, minN,
    };
}

const roundedGridValue = (value: number) => Math.round(value * 1e9) / 1e9;

function lambdaGridLayout(lambdaStart: number, lambdaEnd: number, lambdaStep: number) {
    const step = Number(lambdaStep) > 0 ? Number(lambdaStep) : 5;
    const start = Number(lambdaStart);
    const end = Number(lambdaEnd);
    const span = (end - start) / step;
    if (!(span >= 0)) return { start, step, last: end, count: 0, append: false };
    const count = Math.floor(span + 1e-9 * Math.max(1, span)) + 1;
    const last = roundedGridValue(end);
    const append = last - roundedGridValue(start + (count - 1) * step) > 1e-6 * step;
    return { start, step, last, count, append };
}

/** Counts the same points as buildLambdaGrid without allocating an array. */
export function lambdaGridSampleCount(lambdaStart: number, lambdaEnd: number, lambdaStep: number) {
    const { count, append } = lambdaGridLayout(lambdaStart, lambdaEnd, lambdaStep);
    return count + Number(append);
}

/**
 * The wavelengths of a range at a step, nm: both ends included. The end wavelength is always the
 * last point. A step that does not divide the span stops short of it (300-2500 nm at 3 nm reaches
 * 2499), so it is added after one shorter interval. A gap under a millionth of a step is float
 * residue, as from a step worked out as span/(n - 1): the last point is moved onto the end
 * instead of leaving a sliver interval before it. The same grid as `wavelength_grid` of tf-optics.
 */
export function buildLambdaGrid(lambdaStart: number, lambdaEnd: number, lambdaStep: number) {
    const { start, step, last, count, append } = lambdaGridLayout(lambdaStart, lambdaEnd, lambdaStep);
    const lambdas = new Array(count);
    for (let i = 0; i < count; i++) {
        lambdas[i] = roundedGridValue(start + i * step);
    }
    if (append) lambdas.push(last);
    else if (count > 1) lambdas[count - 1] = last;
    return lambdas;
}

// The speed of light, nm per fs.
const C_NM_PER_FS = 299.792458;

/**
 * Chromatic dispersion coefficient in fs/nm: GDD taken against wavelength rather than against
 * angular frequency, `GDD 2 pi c / lambda^2`. It has the sign of GDD, as Essential Macleod
 * reports it. NaN for a wavelength that is not positive and finite.
 */
export function chromaticDispersionCoefficient(gddFs2: number, wavelengthNm: number) {
    if (!Number.isFinite(gddFs2) || !Number.isFinite(wavelengthNm) || wavelengthNm <= 0) return NaN;
    return gddFs2 * 2 * Math.PI * C_NM_PER_FS / (wavelengthNm * wavelengthNm);
}
