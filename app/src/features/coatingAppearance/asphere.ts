import type { GeometrySettings } from './geometry.js';

export interface AsphereProfile {
  curvature: number;
  conicFactor: number;
  radicandCoefficient: number;
  a4: number;
  a6: number;
  higher?: readonly number[]; // q^4 through q^10, in mm
}

export const higherAsphereOrders = [8, 10, 12, 14, 16, 18, 20] as const;

// OpticStudio User Guide, Extended Asphere: https://ansyshelp.ansys.com/public/Views/Secured/Zemax/v261/en/OpticStudio_User_Guide/OpticStudio_Help/topics/Extended_Asphere.html
// With q = (r / aperture)², the sag coefficients below are in millimeters.
function normalizedTerm(coefficient: number, aperture: number, order: number) {
  if (coefficient === 0) return 0;
  const scale = aperture ** order;
  if (Number.isFinite(scale) && scale >= 2 ** -1022) return coefficient * scale;
  // The product can be representable even when the aperture power is not.
  for (let i = 0; i < order; i++) coefficient *= aperture;
  return coefficient;
}

function asphereProfile(s: GeometrySettings, aperture: number, face: 'front' | 'back'): AsphereProfile | null {
  const radius = s[`${face}RadiusMm`], conic = s[`${face}Conic`] ?? 0;
  const a4 = s[`${face}A4Mm3`] ?? 0, a6 = s[`${face}A6Mm5`] ?? 0;
  const terms = s[`${face}HigherTerms`];
  if (![radius, conic, a4, a6].every(Number.isFinite)) return null;
  if (terms && (terms.length > higherAsphereOrders.length || !terms.every(Number.isFinite))) return null;
  const ratio = radius === 0 ? 0 : aperture / radius;
  const conicFactor = 1 + conic;
  const higher = terms && higherAsphereOrders.map((order, i) => normalizedTerm(terms[i] ?? 0, aperture, order));
  const profile: AsphereProfile = { curvature: aperture * ratio, conicFactor, radicandCoefficient: conicFactor * ratio * ratio,
    a4: normalizedTerm(a4, aperture, 4), a6: normalizedTerm(a6, aperture, 6) };
  if (higher?.some(term => term !== 0)) profile.higher = higher;
  const higherBound = higher?.reduce((sum, term) => sum + Math.abs(term), 0) ?? 0;
  return profile.radicandCoefficient <= 1 && Number.isFinite(profile.radicandCoefficient)
    && Number.isFinite(Math.abs(profile.curvature) + Math.abs(profile.a4) + Math.abs(profile.a6) + higherBound) ? profile : null;
}

export function asphereProfiles(s: GeometrySettings) {
  const aperture = s.diameterMm / 2;
  const front = asphereProfile(s, aperture, 'front');
  const back = asphereProfile(s, aperture, 'back');
  return front && back ? [front, back] as const : null;
}

export function radicand(p: AsphereProfile, q: number) {
  return 1 - p.radicandCoefficient * q;
}

function conicSag(p: AsphereProfile, q: number) {
  return p.curvature * q / (1 + Math.sqrt(radicand(p, q)));
}

function higherPolynomial(terms: readonly number[], q: number, derivative: boolean) {
  let sum = 0;
  for (let i = terms.length - 1; i >= 0; i--) {
    sum = q * sum + (derivative ? i + 4 : 1) * terms[i]!;
  }
  return sum;
}

export function surfaceSag(p: AsphereProfile, q: number) {
  const polynomial = p.higher ? p.a4 + q * (p.a6 + q * higherPolynomial(p.higher, q, false)) : p.a4 + p.a6 * q;
  return conicSag(p, q) + q * q * polynomial;
}

export function polynomialSlope(p: AsphereProfile, q: number) {
  const slope = p.higher ? 2 * p.a4 + q * (3 * p.a6 + q * higherPolynomial(p.higher, q, true)) : 2 * p.a4 + 3 * p.a6 * q;
  return q * slope;
}

function sumRanges(a: [number, number], b: [number, number], c: [number, number]): [number, number] {
  return [Math.min(a[0], a[1]) + Math.min(b[0], b[1]) + Math.min(c[0], c[1]),
    Math.max(a[0], a[1]) + Math.max(b[0], b[1]) + Math.max(c[0], c[1])];
}

function addHigherRange(bounds: [number, number], terms: readonly number[],
  lo: number, hi: number, derivative: boolean): [number, number] {
  let [low, high] = bounds;
  for (const [i, term] of terms.entries()) {
    const power = i + 4;
    const coefficient = derivative ? power * term : term;
    const exponent = derivative ? power - 1 : power;
    const left = coefficient * lo ** exponent, right = coefficient * hi ** exponent;
    low += Math.min(left, right);
    high += Math.max(left, right);
  }
  return [low, high];
}

export function sagRange(p: AsphereProfile, lo: number, hi: number) {
  const bounds = sumRanges([conicSag(p, lo), conicSag(p, hi)], [p.a4 * lo ** 2, p.a4 * hi ** 2], [p.a6 * lo ** 3, p.a6 * hi ** 3]);
  return p.higher ? addHigherRange(bounds, p.higher, lo, hi, false) : bounds;
}

export function conicSlope(p: AsphereProfile, q: number) {
  return p.curvature === 0 ? 0 : .5 * p.curvature / Math.sqrt(radicand(p, q));
}

export function slopeRange(p: AsphereProfile, lo: number, hi: number) {
  const bounds = sumRanges([conicSlope(p, lo), conicSlope(p, hi)], [2 * p.a4 * lo, 2 * p.a4 * hi], [3 * p.a6 * lo ** 2, 3 * p.a6 * hi ** 2]);
  return p.higher ? addHigherRange(bounds, p.higher, lo, hi, true) : bounds;
}

// A monotone function stays between its endpoint values. If the slope changes
// sign, its deviation from the chord is bounded by width * (high - low) / 4.
export function chordError(width: number, low: number, high: number) {
  return low >= 0 || high <= 0 ? 0 : .25 * width * (high - low);
}

export function clearAperture(front: AsphereProfile, back: AsphereProfile, thickness: number): boolean {
  const sameConic = front.radicandCoefficient === back.radicandCoefficient;
  const difference = { ...front, curvature: front.curvature - (sameConic ? back.curvature : 0),
    a4: front.a4 - back.a4, a6: front.a6 - back.a6 };
  if (front.higher || back.higher) {
    difference.higher = higherAsphereOrders.map((_, i) => (front.higher?.[i] ?? 0) - (back.higher?.[i] ?? 0));
  }
  const rear = { ...back, curvature: sameConic ? 0 : back.curvature, a4: 0, a6: 0, higher: undefined };
  const gap = (q: number) => thickness - (surfaceSag(difference, q) - conicSag(rear, q));
  function positive(lo: number, hi: number, left: number, right: number): boolean {
    const minimum = Math.min(left, right);
    if (!(minimum > 0)) return false;
    const [frontLow, frontHigh] = slopeRange(difference, lo, hi);
    const [backLow, backHigh] = slopeRange(rear, lo, hi);
    if (minimum > chordError(hi - lo, backLow - frontHigh, backHigh - frontLow)) return true;
    const mid = (lo + hi) / 2;
    const center = gap(mid);
    if (mid <= lo || mid >= hi || center <= 0) return false;
    return positive(lo, mid, left, center) && positive(mid, hi, center, right);
  }
  return positive(0, 1, thickness, gap(1));
}

export function asphereIssue(settings: GeometrySettings) {
  const profiles = asphereProfiles(settings);
  if (!profiles) return 'radius';
  return clearAperture(...profiles, settings.thicknessMm) ? null : 'intersection';
}

export function lensRadius(settings: GeometrySettings) {
  const radius = .5 * Math.max(settings.diameterMm, settings.thicknessMm);
  if (settings.shape !== 'asphere') return radius;
  const profiles = asphereProfiles(settings);
  if (!profiles) return radius;
  const half = settings.thicknessMm / 2;
  const [frontLow, frontHigh] = sagRange(profiles[0], 0, 1);
  const [backLow, backHigh] = sagRange(profiles[1], 0, 1);
  return Math.max(radius, half - frontLow, frontHigh - half, -half - backLow, half + backHigh);
}
