import { higherAsphereOrders, type AsphereProfile } from './asphere.js';

const floatRoundoff = 2 ** -24;
const floatMinNormal = 2 ** -126;
const higherTermCount = higherAsphereOrders.length;

export function gpuAsphereProfile(apertureMm: number, profile: AsphereProfile) {
    if (!(apertureMm > 0) || !Number.isFinite(apertureMm)) return null;
    const terms = [profile.a4, profile.a6, ...(profile.higher ?? [])].map(term => term / apertureMm);
    if (terms.length > 2 + higherTermCount) return null;
    const curvature = profile.curvature / apertureMm;
    const factor = profile.radicandCoefficient;
    if ([curvature, factor, ...terms].some(value => value !== 0 && Math.abs(value) < floatMinNormal)) return null;
    const roundedCurvature = Math.fround(curvature);
    const roundedFactor = Math.fround(factor);
    const minimumRadicand = 1 - Math.max(0, factor, roundedFactor);
    // Include the error in q from two transverse products and an addition.
    const radicandError = Math.abs(factor - roundedFactor) + 5 * floatRoundoff * Math.abs(roundedFactor);
    if (!(minimumRadicand > 32 * radicandError) || !Number.isFinite(roundedFactor)) return null;

    const axial = Math.sqrt(minimumRadicand - radicandError);
    const axialError = radicandError / (2 * axial);
    const curvatureError = Math.abs(curvature - roundedCurvature);
    const conicMagnitude = Math.abs(roundedCurvature) / (1 + axial);
    const conicRim = roundedCurvature / (1 + Math.sqrt(1 - roundedFactor));
    let sagError = (curvatureError + conicMagnitude * axialError) / (1 + axial);
    let normalError = (curvatureError + Math.abs(roundedCurvature) * axialError / axial) / axial;
    let sagMagnitude = conicMagnitude, slopeMagnitude = Math.abs(roundedCurvature) / axial;
    let lower = Math.min(0, conicRim), upper = Math.max(0, conicRim);
    const rounded = terms.map((term, i) => {
        const value = Math.fround(term), order = i + 2;
        const error = Math.abs(term - value);
        sagError += error;
        normalError += 2 * order * error;
        sagMagnitude += Math.abs(value);
        slopeMagnitude += 2 * order * Math.abs(value);
        lower += Math.min(0, value);
        upper += Math.max(0, value);
        return value;
    });
    // Horner evaluation and the normal may amplify errors when coefficients cancel.
    sagError += 24 * floatRoundoff * sagMagnitude;
    normalError += 64 * floatRoundoff * slopeMagnitude;
    // Keep errors below 1/16384 of the radius in sag and 1/1024 rad in the normal.
    if (!(sagError <= 2 ** -14 && normalError <= 2 ** -10)) return null;

    const higher = new Float32Array(higherTermCount);
    higher.set(rounded.slice(2));
    const coefficients: [number, number, number, number] = [roundedCurvature, roundedFactor, rounded[0]!, rounded[1]!];
    const sagBounds: [number, number] = [Math.fround(lower - sagError), Math.fround(upper + sagError)];
    return { coefficients, sagBounds, higher, sagError };
}
