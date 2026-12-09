import type { GeometrySettings } from './geometry.js';

export interface AsphereProfile {
  curvature: number;
  conicFactor: number;
  radicandCoefficient: number;
  a4: number;
  a6: number;
}

// OpticStudio User Guide, Even Asphere: https://ansyshelp.ansys.com/public/Views/Secured/Zemax/v261/en/OpticStudio_User_Guide/OpticStudio_Help/topics/Even_Asphere.html
// With q = (r / aperture)², the sag coefficients below are in millimeters.
function asphereProfile(aperture: number, radius: number, conic: number, a4: number, a6: number): AsphereProfile | null {
  if (![radius, conic, a4, a6].every(Number.isFinite)) return null;
  const ratio = radius === 0 ? 0 : aperture / radius;
  const conicFactor = 1 + conic;
  const profile = { curvature: aperture * ratio, conicFactor, radicandCoefficient: conicFactor * ratio * ratio,
    a4: a4 * aperture ** 4, a6: a6 * aperture ** 6 };
  return profile.radicandCoefficient <= 1 && Number.isFinite(profile.radicandCoefficient)
    && Number.isFinite(Math.abs(profile.curvature) + Math.abs(profile.a4) + Math.abs(profile.a6)) ? profile : null;
}

export function asphereProfiles(s: GeometrySettings) {
  const aperture = s.diameterMm / 2;
  const front = asphereProfile(aperture, s.frontRadiusMm, s.frontConic ?? 0, s.frontA4Mm3 ?? 0, s.frontA6Mm5 ?? 0);
  const back = asphereProfile(aperture, s.backRadiusMm, s.backConic ?? 0, s.backA4Mm3 ?? 0, s.backA6Mm5 ?? 0);
  return front && back ? [front, back] as const : null;
}

export function radicand(p: AsphereProfile, q: number) {
  return 1 - p.radicandCoefficient * q;
}

function conicSag(p: AsphereProfile, q: number) {
  return p.curvature * q / (1 + Math.sqrt(radicand(p, q)));
}

export function surfaceSag(p: AsphereProfile, q: number) {
  return conicSag(p, q) + q * q * (p.a4 + p.a6 * q);
}

function sumRanges(a: [number, number], b: [number, number], c: [number, number]): [number, number] {
  return [Math.min(...a) + Math.min(...b) + Math.min(...c), Math.max(...a) + Math.max(...b) + Math.max(...c)];
}

export function sagRange(p: AsphereProfile, lo: number, hi: number) {
  return sumRanges([conicSag(p, lo), conicSag(p, hi)], [p.a4 * lo ** 2, p.a4 * hi ** 2], [p.a6 * lo ** 3, p.a6 * hi ** 3]);
}

export function conicSlope(p: AsphereProfile, q: number) {
  return p.curvature === 0 ? 0 : .5 * p.curvature / Math.sqrt(radicand(p, q));
}

export function slopeRange(p: AsphereProfile, lo: number, hi: number) {
  return sumRanges([conicSlope(p, lo), conicSlope(p, hi)], [2 * p.a4 * lo, 2 * p.a4 * hi], [3 * p.a6 * lo ** 2, 3 * p.a6 * hi ** 2]);
}

// A monotone function stays between its endpoint values. If the slope changes
// sign, its deviation from the chord is bounded by width * (high - low) / 4.
export function chordError(width: number, low: number, high: number) {
  return low >= 0 || high <= 0 ? 0 : .25 * width * (high - low);
}

function clearAperture(front: AsphereProfile, back: AsphereProfile, thickness: number): boolean {
  const sameConic = front.radicandCoefficient === back.radicandCoefficient;
  const difference = { ...front, curvature: front.curvature - (sameConic ? back.curvature : 0),
    a4: front.a4 - back.a4, a6: front.a6 - back.a6 };
  const rear = { ...back, curvature: sameConic ? 0 : back.curvature, a4: 0, a6: 0 };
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
