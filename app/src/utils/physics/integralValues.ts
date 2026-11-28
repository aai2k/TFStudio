/**
 * Integral Values & Characteristics — weighted averages of T(λ), R(λ), A(λ).
 *
 * Computes integral figures of merit such as
 *   • Photopic transmittance/reflectance:  Tvis, Rvis (CIE V(λ) × D65)
 *   • Solar transmittance/reflectance:     Tsol, Rsol (ASTM G173 AM1.5G)
 *   • Flat-band UV/NIR integrals
 *   • Arbitrary user-defined spectral weighting
 *
 * All integrals are of the form
 *
 *     C̄ = ∫ C(λ)·w(λ)·dλ  /  ∫ w(λ)·dλ
 *
 * evaluated by trapezoidal integration on the *design's* spectrum λ grid
 * (so the result respects the same spectral resolution as the rest of the
 * Optical Evaluation tool). The weighting w(λ) is sampled by linear
 * interpolation on its own table. The integral runs over the weighting's whole
 * band; a spectrum that does not span the band gives no value.
 *
 * Photopic Tvis/Rvis use w(λ) = D65(λ)·ȳ(λ) with the CIE tables from
 * `colorimetry.js`, so the average is the luminance factor Y/100 of Macleod
 * Eq. (12.2), integrated on the design grid like the other weightings.
 *
 * Provenance:
 *   - Photopic V(λ): CIE 1924 photopic standard observer (= y-CMF of CIE
 *     1931 2°; CIE 15:2004 Table T.4)
 *   - D65 illuminant: CIE 15:2004 Table T.1
 *   - AM1.5G:        ASTM G173-03, NREL public-domain dataset (see solarSpectrum.js)
 */

// The integrals themselves are computed by the backend; what is exported here is the
// weightings and presets the windows list and the file a weighting is read from.
export { BUILTIN_WEIGHTINGS, makeUserWeighting } from './integralValues/builtinWeightings.js';
export {
    DEFAULT_INTEGRALS, useIntegralPresets, buildMfePresetList,
} from './integralValues/presets.js';
export { parseWeightingCSV } from './integralValues/csv.js';
