/**
 * XYZ → sRGB swatch conversion with Bradford chromatic adaptation. See
 * ../colorimetry.js for the full physics provenance.
 */

type Triple = [number, number, number];
type Matrix = [Triple, Triple, Triple];
export type Xyz = { X: number; Y: number; Z: number };

// Bradford chromatic-adaptation matrix product (von Kries in LMS).
const M_BFD: Matrix = [[ 0.8951, 0.2664,-0.1614],
                   [-0.7502, 1.7135, 0.0367],
                   [ 0.0389,-0.0685, 1.0296]];
const M_BFD_INV: Matrix = [[ 0.9869929,-0.1470543, 0.1599627],
                   [ 0.4323053, 0.5183603, 0.0492912],
                   [-0.0085287, 0.0400428, 0.9684867]];
const M_XYZ_RGB: Matrix = [[ 3.2406255,-1.5372080,-0.4986286],
                   [-0.9689307, 1.8757561, 0.0415175],
                   [ 0.0557101,-0.2040211, 1.0569959]]; // sRGB, D65

// The D65 white the sRGB matrix is defined on, Y 1.
const D65_WHITE: Triple = [0.95047, 1.0, 1.08883];

function mul3(M: Matrix, v: Triple): Triple {
  return [M[0][0]*v[0]+M[0][1]*v[1]+M[0][2]*v[2],
          M[1][0]*v[0]+M[1][1]*v[1]+M[1][2]*v[2],
          M[2][0]*v[0]+M[2][1]*v[1]+M[2][2]*v[2]];
}

// XYZ seen under the white `from` as the XYZ that looks the same under the
// white `to`: Bradford, a von Kries scaling in its cone space. Both whites are
// [X, Y, Z] on the scale of `xyz`.
function bradford(xyz: Triple, from: Triple, to: Triple) {
  const lmsS = mul3(M_BFD, from), lmsD = mul3(M_BFD, to);
  const lms  = mul3(M_BFD, xyz);
  return mul3(M_BFD_INV,
    [lms[0]*lmsD[0]/lmsS[0], lms[1]*lmsD[1]/lmsS[1], lms[2]*lmsD[2]/lmsS[2]]);
}

// A white's XYZ, any scale, as [X, Y, Z] with Y 1.
const unitWhite = (white: Xyz): Triple => [white.X / white.Y, 1, white.Z / white.Y];

// The sRGB transfer curve, linear 0..1 to encoded 0..1 (IEC 61966-2-1).
function encode(v: number) {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/**
 * Chromaticities x, y of the sRGB primaries and white, IEC 61966-2-1. The
 * matrix above takes each primary to one channel alone and the white to equal
 * channels.
 */
export const SRGB_PRIMARIES = {
  red: { x: 0.64, y: 0.33 }, green: { x: 0.30, y: 0.60 }, blue: { x: 0.15, y: 0.06 },
  white: { x: 0.3127, y: 0.3290 },
};

/**
 * Chromaticities x, y of the sRGB primaries as seen under the illuminant whose
 * white has the XYZ `white`: the colours a display shows as its primaries once
 * they are adapted from that white to D65 (Bradford), as the colour patches
 * are. Mixtures of two primaries are straight lines in XYZ, and the adaptation
 * is linear, so they stay a triangle.
 */
export function srgbPrimariesUnder(white: Xyz) {
  const under = ({ x, y }: { x: number; y: number }) => {
    const [X, Y, Z] = bradford([x / y, 1, (1 - x - y) / y], D65_WHITE, unitWhite(white));
    return { x: X / (X + Y + Z), y: Y / (X + Y + Z) };
  };
  const { red, green, blue } = SRGB_PRIMARIES;
  return { red: under(red), green: under(green), blue: under(blue) };
}

/**
 * The colour a chromaticity diagram is filled with at x, y: the chromaticity as
 * an sRGB display shows it, at full brightness. Returns [r, g, b], each 0 to
 * 255, or null where y is not positive.
 *
 * Without `white`, there is no chromatic adaptation: the chromaticity is shown
 * as a D65 display shows it, whatever illuminant the colour was computed under.
 * With `white`, the XYZ of an illuminant's white, the chromaticity is taken as
 * seen under that illuminant and adapted from its white to D65 first
 * (Bradford), as the colour patches are, so that white is shown white.
 *
 * Linear sRGB of the stimulus next. A chromaticity outside the sRGB primaries
 * has a negative channel; equal parts of R, G and B, the display's white, are
 * added until none is negative. That moves the point straight toward the white
 * it is shown against, D65 or `white`, so the colour shown keeps the dominant
 * wavelength, measured from that white, of the chromaticity it stands for and
 * gives up purity only: a colour is its spectral line mixed with white
 * (Macleod, Thin-Film Optical Filters, 5th ed., §12.2). The brightest channel
 * is then set to 1 and the result encoded with the sRGB transfer curve.
 *
 * The sRGB matrix is defined on the 1931 2° observer, so on a 10° diagram the
 * fill is that matrix applied to 10° chromaticities, which is close but not
 * exact.
 */
export function chromaticityDisplayRgb(x: number, y: number, white: Xyz | null = null): Triple | null {
  if (!(y > 0)) return null;
  const stimulus: Triple = [x / y, 1, (1 - x - y) / y];
  const linear = mul3(M_XYZ_RGB, white ? bradford(stimulus, unitWhite(white), D65_WHITE) : stimulus);
  const low = Math.min(linear[0], linear[1], linear[2]);
  const lifted = low < 0 ? linear.map(v => v - low) : linear;
  const peak = Math.max(lifted[0]!, lifted[1]!, lifted[2]!);
  if (!(peak > 0)) return null;
  return lifted.map(v => Math.round(encode(v / peak) * 255)) as Triple;
}

/** Linear sRGB relative to the source white. XYZ and white have Y on a 0 to 100 scale. */
export function xyzToLinearSRGB(XYZ: Xyz, white: Xyz): Triple {
  const src: Triple = [XYZ.X / 100, XYZ.Y / 100, XYZ.Z / 100];
  const wS: Triple = [white.X / 100, white.Y / 100, white.Z / 100];
  return mul3(M_XYZ_RGB, bradford(src, wS, D65_WHITE));
}

/**
 * sRGB swatch for the sample, Bradford-adapted from the source illuminant
 * white to D65 so the patch shows the perceived colour under that source.
 * Returns 'rgb(r,g,b)' (clamped, gamut-projected by clipping).
 *
 * Without `fit` the swatch is scaled relative to a perfect (100%) white
 * reflector, so a near-zero luminance renders as black: faithful, but it hides
 * the hue. A strong antireflection coating, for example, has a saturated but
 * extremely dim reflected colour; against a bright source the eye still reads
 * that hue, which a fixed-reference patch cannot show.
 *   - `fit`: normalise the sample's linear RGB to its peak channel, showing the
 *     hue at full brightness independent of luminance.
 */
export function xyzToSRGB(XYZ: Xyz, white: Xyz, { fit = false } = {}) {
  let rgb: number[] = xyzToLinearSRGB(XYZ, white);
  if (fit) {
    const peak = Math.max(rgb[0]!, rgb[1]!, rgb[2]!, 1e-12);
    rgb = rgb.map(v => Math.max(0, v) / peak);
  }
  rgb = rgb.map(v => Math.round(encode(Math.max(0, Math.min(1, v))) * 255));
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}
