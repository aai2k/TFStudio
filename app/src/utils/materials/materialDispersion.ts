/**
 * Where a material's tables start and stop and where its model changes piece: the part of
 * materialDispersion.js of the JavaScript app that the interface needs. The derivatives of the
 * optical constants with respect to angular frequency are worked out in Rust.
 */

import { evaluateDispersionFit } from './dispersionFits.js';
type Interpolator = ((value: number) => number) & { knots: number[] };
type Fit = { active?: boolean; rangeNm: number[]; [key: string]: unknown };
type Material = { dispersionFit?: Fit | null; getNK?: { nInterpolator?: unknown; kInterpolator?: Interpolator; kInterpolatorUnit?: string; dispersionFit?: Fit | null } | null };

/**
 * The tables a material's optical constants are read from, with the factor that
 * turns their knots into nm. One statement of the unit convention, for
 * everything that has to reason about where a table starts and stops: a
 * tabulated n,k pair is sampled in nm, while a k table read beside an analytic n
 * carries the unit the material tagged it with and is µm when untagged, the unit
 * a catalog record stores a k table in.
 */
function tableInterpolatorsNm(material: Material | null | undefined) {
    const getNK = material?.getNK;
    if (getNK?.nInterpolator && getNK?.kInterpolator) {
        return { tables: [getNK.nInterpolator as Interpolator, getNK.kInterpolator], scale: 1 };
    }
    if (getNK?.kInterpolator) {
        return {
            tables: [getNK.kInterpolator],
            scale: getNK.kInterpolatorUnit === 'nm' ? 1 : 1000,
        };
    }
    return { tables: [], scale: 1 };
}

/**
 * Wavelength extents in nm of those tables, one `[minNm, maxNm]` pair each.
 *
 * For warnings, a separate k table can follow the n formula past an endpoint
 * where k is held at zero. Sample at each formula limit with the design's
 * own sampler so the held value includes any trial offset.
 */
export function materialTableExtentsNm(material: Material | null | undefined,
    warning?: { nRange: [number, number]; getNK?: (nm: number) => number[] }) {
    const { tables, scale } = tableInterpolatorsNm(material);
    return tables.map((at): [number, number] => {
        const low = at.knots[0]! * scale, high = at.knots[at.knots.length - 1]! * scale;
        if (!warning?.getNK || material?.getNK?.nInterpolator) return [low, high];
        const [from, to] = warning.nRange;
        return [
            from < low && warning.getNK(from)[1] === 0 ? from : low,
            to > high && warning.getNK(to)[1] === 0 ? to : high,
        ];
    });
}

// The dispersion fit a material reads inside its range, or null.
function activeFit(material: Material | null | undefined) {
    const fit = material?.dispersionFit || material?.getNK?.dispersionFit;
    return fit?.active ? fit : null;
}

/**
 * Where an active dispersion fit hands over to the table it was fitted to, and
 * by how much n and k step there.
 *
 * Inside its range the fit is read and outside it the table, so at each end the
 * material changes model and the value itself jumps, by the fit's residual at
 * that wavelength. An end strictly inside the table is listed. One at or past
 * the table's first or last row is not: the material's data ends there anyway,
 * as it does at the table's own end knots.
 *
 * @returns {Array<{ wavelengthNm:number, dn:number, dk:number }>} in ascending
 *          wavelength; dn and dk are the fit minus the table
 */
export function dispersionFitEdges(material: Material | null | undefined) {
    const fit = activeFit(material);
    const nAt = material?.getNK?.nInterpolator as Interpolator | undefined;
    const kAt = material?.getNK?.kInterpolator;
    if (!fit || !nAt || !kAt) return [];
    return fitEndsInsideTable(fit, nAt).map((wavelengthNm) => {
        const [n, k] = evaluateDispersionFit(fit, wavelengthNm);
        return { wavelengthNm, dn: n - nAt(wavelengthNm), dk: k - kAt(wavelengthNm) };
    });
}

// The ends of the fit's range strictly inside the n table, ascending.
function fitEndsInsideTable(fit: Fit, nAt: Interpolator) {
    const first = nAt.knots[0]!;
    const last = nAt.knots[nAt.knots.length - 1]!;
    return [...new Set(fit.rangeNm)]
        .filter(edge => edge > first && edge < last)
        .sort((left, right) => left - right);
}
