/**
 * Full colour report composing the tristimulus, colour-space, locus and sRGB
 * conversions into one result for a spectral response. See ../colorimetry.js
 * for the full physics provenance.
 */

import { tristimulus, whitePoint, chromaticityXy, uvPrime, uv1960, lab, luv, hunterLab } from './colorSpaces.js';
import { dominantWavelength } from './locus.js';
import { correlatedColorTemperature } from './cct.js';
import { xyzToSRGB } from './srgb.js';
import type { Spectrum } from './colorSpaces.js';

/**
 * Full colour report for one spectral response. The reference white is
 * integrated on the response's own grid, so a response of 1 is the white.
 * CCT and Duv come from the 2° chromaticity whatever the observer, since CIE
 * 15:2004 defines correlated colour temperature on the 1931 2° observer.
 * @param {{lambda:number[], values:number[]}} spectrum  λ in nm; R|T as a fraction (0–1)
 */
export function colorReport(spectrum: Spectrum, { observer = '2', illuminant = 'D65' }: { observer?: string; illuminant?: string } = {}) {
  const XYZ   = tristimulus(spectrum, observer, illuminant);
  const white = whitePoint(spectrum.lambda, observer, illuminant);
  const xy    = chromaticityXy(XYZ);
  const wxy   = chromaticityXy(white);
  const xy2   = observer === '2' ? xy : chromaticityXy(tristimulus(spectrum, '2', illuminant));
  return {
    XYZ, xy,
    white, whiteXy: wxy,
    Lab:   lab(XYZ, white),
    Luv:   luv(XYZ, white),
    Hunter: hunterLab(XYZ, white),
    uvP:   uvPrime(XYZ),
    uv60:  uv1960(XYZ),
    dom:   dominantWavelength(xy, wxy, observer),
    cct:   correlatedColorTemperature(xy2, '2'),
    rgb:   xyzToSRGB(XYZ, white),
  };
}

export type ColorReport = ReturnType<typeof colorReport>;
