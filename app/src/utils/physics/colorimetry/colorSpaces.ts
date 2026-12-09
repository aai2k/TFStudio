/**
 * Tristimulus integration and colour-space conversions (CIELAB / CIELUV /
 * u'v' / Hunter Lab). See ../colorimetry.js for the full physics provenance.
 */

import { RANGE_MIN, RANGE_MAX, cmfTable, interp, illumValue } from './tables.js';
import { trapezoidalWeighted } from '../integralValues/weightedIntegral.js';
export type Xyz = { X: number; Y: number; Z: number };
export type Lab = { L: number; a: number; b: number };
export type Luv = { L: number; u: number; v: number };
export type Spectrum = { lambda: number[]; values: number[] };

/**
 * Tristimulus X,Y,Z of a sampled spectral response, Macleod Eqs. (12.1)–(12.3):
 *
 *     X = 100 · ∫S(λ)R(λ)x̄(λ)dλ / ∫S(λ)ȳ(λ)dλ,  Y and Z alike with ȳ and z̄.
 *
 * The integrals are taken by the trapezoidal rule on the response's own
 * wavelength grid over 380–780 nm, with S and x̄, ȳ, z̄ linearly interpolated
 * from their 5 nm CIE tables to the grid nodes. A feature narrower than the
 * table spacing therefore counts at the width the grid resolves; nothing
 * between two grid nodes is seen.
 *
 * @param {{lambda:number[], values:number[]}} spectrum
 *        `lambda` ascending in nm; `values` R(λ)|T(λ) as a *fraction* (0–1)
 * @param {string} observer    '2' | '10'
 * @param {string} illuminant  'D65' | 'D50' | 'A' | 'E'
 * @returns {{X,Y,Z}}  with Y in percent (luminance factor)
 */
export function tristimulus(spectrum: Spectrum, observer: string, illuminant: string): Xyz {
  const cmf = cmfTable(observer);
  const integrate = (col: number) => trapezoidalWeighted(spectrum.lambda, spectrum.values,
    (lam: number) => illumValue(illuminant, lam) * interp(cmf, lam, col), RANGE_MIN, RANGE_MAX);
  const x = integrate(1), y = integrate(2), z = integrate(3);
  // ∫S·ȳ·dλ, the denominator of all three.
  const norm = y.den;
  if (!(norm > 0)) return { X: 0, Y: 0, Z: 0 };
  const k = 100 / norm;
  return { X: k * x.num, Y: k * y.num, Z: k * z.num };
}

/**
 * The weights `tristimulus` gives each sample of a response on the grid
 * `lambda`: X = Σ x[i]·R(λᵢ), and Y and Z alike with y and z. The same
 * trapezoids over 380–780 nm, an interval cut by a band end taking the
 * response interpolated linearly to that end, so ∂X/∂R(λᵢ) is x[i] exactly.
 *
 * @returns {{x: Float64Array, y: Float64Array, z: Float64Array}} all zero when
 *          the grid has no width inside the band
 */
export function tristimulusWeights(lambda: number[], observer: string, illuminant: string | ((nm: number) => number)) {
  const cmf = cmfTable(observer);
  const n = lambda.length;
  const cols = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  const sourceAt = typeof illuminant === 'string' ? (nm: number) => illumValue(illuminant, nm) : illuminant;
  const weightAt = (lam: number, col: number) => sourceAt(lam) * interp(cmf, lam, col);
  let norm = 0;
  for (let i = 1; i < n; i++) {
    const cut = bandInterval(lambda[i - 1]!, lambda[i]!);
    if (!cut) continue;
    for (let c = 0; c < 3; c++) {
      const wFrom = weightAt(cut.from, c + 1), wTo = weightAt(cut.to, c + 1);
      cols[c]![i - 1]! += cut.half * ((1 - cut.atFrom) * wFrom + (1 - cut.atTo) * wTo);
      cols[c]![i]! += cut.half * (cut.atFrom * wFrom + cut.atTo * wTo);
    }
    norm += cut.half * (weightAt(cut.from, 2) + weightAt(cut.to, 2));
  }
  const scale = norm > 0 ? 100 / norm : 1;
  return { x: cols[0]!.map(w => w * scale), y: cols[1]!.map(w => w * scale), z: cols[2]!.map(w => w * scale) };
}

// The part of the grid interval [left, right] inside 380–780 nm, as the
// trapezoidal rule takes it: its ends `from` and `to`, where they fall in the
// interval as fractions `atFrom` and `atTo`, and half its width. Null when
// none of it is inside.
function bandInterval(left: number, right: number) {
  const from = Math.max(left, RANGE_MIN), to = Math.min(right, RANGE_MAX);
  if (to <= from || right <= left) return null;
  return { from, to, half: 0.5 * (to - from), atFrom: (from - left) / (right - left), atTo: (to - left) / (right - left) };
}

/** Reference-white XYZ (R ≡ 1) on the wavelength grid `lambda` (nm). */
export function whitePoint(lambda: number[], observer: string, illuminant: string) {
  return tristimulus({ lambda, values: Array.from(lambda, () => 1) }, observer, illuminant);
}

export function chromaticityXy({ X, Y, Z }: Xyz) {
  const s = X + Y + Z;
  if (s <= 0) return { x: 0, y: 0 };
  return { x: X / s, y: Y / s };
}

// CIE 1976 UCS u',v'  and  CIE 1960 UCS u,v  (v' = 1.5·v).
export function uvPrime({ X, Y, Z }: Xyz) {
  const d = X + 15 * Y + 3 * Z;
  if (d <= 0) return { up: 0, vp: 0 };
  return { up: 4 * X / d, vp: 9 * Y / d };
}
export function uv1960(XYZ: Xyz) {
  const { up, vp } = uvPrime(XYZ);
  return { u: up, v: (2 / 3) * vp };
}

const f_lab = (t: number) => t > 0.008856451679 ? Math.cbrt(t) : (7.787037037 * t + 16 / 116);

/** CIE L*a*b* + C*ab, h°ab (CIE 15:2004 §8.2). White Yn = 100. */
export function lab(XYZ: Xyz, white: Xyz) {
  const fx = f_lab(XYZ.X / white.X);
  const fy = f_lab(XYZ.Y / white.Y);
  const fz = f_lab(XYZ.Z / white.Z);
  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const b = 200 * (fy - fz);
  const C = Math.hypot(a, b);
  let h = Math.atan2(b, a) * 180 / Math.PI; if (h < 0) h += 360;
  return { L, a, b, C, h };
}

/** CIE L*u*v* + C*uv, h°uv, suv (CIE 15:2004 §8.2.1). */
export function luv(XYZ: Xyz, white: Xyz) {
  const yr = XYZ.Y / white.Y;
  const L = yr > 0.008856451679 ? 116 * Math.cbrt(yr) - 16 : 903.296296 * yr;
  const s  = uvPrime(XYZ), sw = uvPrime(white);
  const u = 13 * L * (s.up - sw.up);
  const v = 13 * L * (s.vp - sw.vp);
  const C = Math.hypot(u, v);
  let h = Math.atan2(v, u) * 180 / Math.PI; if (h < 0) h += 360;
  const suv = L > 0 ? C / L : 0;
  return { L, u, v, C, h, s: suv };
}

// The inverse of f_lab and of the L* formula: f_lab's two branches meet at
// t = 0.008856451679, where f_lab is 6/29 and L* is 8.
const f_lab_inv = (f: number) => f > 6 / 29 ? f * f * f : (f - 16 / 116) / 7.787037037;

/** Y / Yn for a lightness L*, the inverse of L* in `lab` and `luv`. */
export function lightnessToY(L: number) {
  return f_lab_inv((L + 16) / 116);
}

/**
 * XYZ of a CIE L*a*b* colour against `white`: `lab` (Macleod, Thin-Film Optical
 * Filters 5th ed., Eqs. 12.7, 12.10 and 12.11) solved for X, Y and Z.
 */
export function labToXyz({ L, a, b }: Lab, white: Xyz) {
  const fy = (L + 16) / 116;
  return {
    X: white.X * f_lab_inv(fy + a / 500),
    Y: white.Y * f_lab_inv(fy),
    Z: white.Z * f_lab_inv(fy - b / 200),
  };
}

/**
 * XYZ of a CIE L*u*v* colour against `white`: `luv` (Macleod, Thin-Film Optical
 * Filters 5th ed., Eqs. 12.7 to 12.9) solved for X, Y and Z through u′ and v′.
 * L* must be above 0.
 */
export function luvToXyz({ L, u, v }: Luv, white: Xyz) {
  const sw = uvPrime(white);
  const up = sw.up + u / (13 * L);
  const vp = sw.vp + v / (13 * L);
  const Y = white.Y * lightnessToY(L);
  // u′ = 4X / (X + 15Y + 3Z) and v′ = 9Y / (X + 15Y + 3Z) solved for X and Z.
  return { X: Y * 9 * up / (4 * vp), Y, Z: Y * (12 - 3 * up - 20 * vp) / (4 * vp) };
}

/** Hunter Lab (Hunter, *JOSA* 48, 985 (1958); CIE 15 Annex). */
export function hunterLab(XYZ: Xyz, white: Xyz) {
  const Ka = 175 / 198.04 * (white.X + white.Y);
  const Kb =  70 / 218.11 * (white.Y + white.Z);
  const xr = XYZ.X / white.X, yr = XYZ.Y / white.Y, zr = XYZ.Z / white.Z;
  const sy = Math.sqrt(Math.max(yr, 0));
  const L = 100 * sy;
  const a = sy > 0 ? Ka * (xr - yr) / sy : 0;
  const b = sy > 0 ? Kb * (yr - zr) / sy : 0;
  return { L, a, b };
}
