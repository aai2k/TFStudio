//! Tristimulus integration and the colour spaces built on it: CIE xyY, u'v', CIELAB,
//! CIELUV and Hunter Lab.

use crate::tables::{Illuminant, Observer, RANGE_NM, cmf_table, illuminant_value, interpolate};

/// Tristimulus values. With the reference white at `Y = 100`, `y` is the luminance
/// factor in percent.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Xyz {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// CIE chromaticity coordinates.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Xy {
    pub x: f64,
    pub y: f64,
}

/// CIE 1976 UCS `u'` and `v'`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct UvPrime {
    pub u: f64,
    pub v: f64,
}

/// CIE 1960 UCS `u` and `v`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Uv1960 {
    pub u: f64,
    pub v: f64,
}

/// CIE L*a*b* with chroma `C*ab` and hue angle `h_ab` in degrees, `[0, 360)`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lab {
    pub l: f64,
    pub a: f64,
    pub b: f64,
    pub chroma: f64,
    pub hue_deg: f64,
}

impl Lab {
    /// The L*a*b* colour with these coordinates, its chroma and hue angle worked out.
    pub fn new(l: f64, a: f64, b: f64) -> Lab {
        Lab {
            l,
            a,
            b,
            chroma: a.hypot(b),
            hue_deg: hue_deg(a, b),
        }
    }
}

/// CIE L*u*v* with chroma `C*uv`, hue angle `h_uv` in degrees and saturation `s_uv`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Luv {
    pub l: f64,
    pub u: f64,
    pub v: f64,
    pub chroma: f64,
    pub hue_deg: f64,
    pub saturation: f64,
}

/// Hunter Lab.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HunterLab {
    pub l: f64,
    pub a: f64,
    pub b: f64,
}

/// The trapezoidal integral of `values * weight` and of `weight` over the part of the
/// grid inside `[low, high]`: the intervals that straddle a band end are cut, with the
/// response taken linearly to the cut. Nothing between two grid nodes is seen, so a
/// feature narrower than the grid counts at the width the grid resolves.
fn weighted_integral(
    lambda_nm: &[f64],
    values: &[f64],
    weight: impl Fn(f64) -> f64,
    low: f64,
    high: f64,
) -> (f64, f64) {
    let (mut numerator, mut denominator) = (0.0, 0.0);
    for i in 1..lambda_nm.len() {
        let (left, right) = (lambda_nm[i - 1], lambda_nm[i]);
        let (clipped_left, clipped_right) = (left.max(low), right.min(high));
        if clipped_right <= clipped_left || right <= left {
            continue;
        }
        let width = right - left;
        let left_fraction = (clipped_left - left) / width;
        let right_fraction = (clipped_right - left) / width;
        let left_value = values[i - 1] * (1.0 - left_fraction) + values[i] * left_fraction;
        let right_value = values[i - 1] * (1.0 - right_fraction) + values[i] * right_fraction;
        let (left_weight, right_weight) = (weight(clipped_left), weight(clipped_right));
        let span = clipped_right - clipped_left;
        numerator += 0.5 * (left_value * left_weight + right_value * right_weight) * span;
        denominator += 0.5 * (left_weight + right_weight) * span;
    }
    (numerator, denominator)
}

/// The tristimulus values of a sampled spectral response, Macleod Eqs. 12.1 to 12.3:
///
/// `X = 100 integral(S R x-bar) / integral(S y-bar)`, and `Y` and `Z` alike with
/// `y-bar` and `z-bar`.
///
/// `lambda_nm` is ascending, `values` is R(lambda) or T(lambda) as a fraction. The
/// integrals run over 380 to 780 nm by the trapezoidal rule on the response's own grid,
/// with `S` and the colour-matching functions interpolated linearly from their 5 nm
/// tables to the grid nodes. All zero for a grid with no width inside the band.
pub fn tristimulus(
    lambda_nm: &[f64],
    values: &[f64],
    observer: Observer,
    illuminant: Illuminant,
) -> Xyz {
    let cmf = cmf_table(observer);
    let integrate = |column: usize| {
        weighted_integral(
            lambda_nm,
            values,
            |lambda| illuminant_value(illuminant, lambda) * interpolate(cmf, lambda, column),
            RANGE_NM[0],
            RANGE_NM[1],
        )
    };
    let (x, y, z) = (integrate(1), integrate(2), integrate(3));
    // The integral of S y-bar, the denominator of all three.
    let norm = y.1;
    if norm.is_nan() || norm <= 0.0 {
        return Xyz {
            x: 0.0,
            y: 0.0,
            z: 0.0,
        };
    }
    let k = 100.0 / norm;
    Xyz {
        x: k * x.0,
        y: k * y.0,
        z: k * z.0,
    }
}

/// The weights `w` for which `X = sum(w_x[i] values[i])`, and `Y` and `Z` alike, on the grid
/// `lambda_nm`: [`tristimulus`] is linear in the response, so they are its derivatives. All
/// zero where the grid has no width inside the band.
pub fn tristimulus_weights(
    lambda_nm: &[f64],
    observer: Observer,
    illuminant: Illuminant,
) -> [Vec<f64>; 3] {
    let cmf = cmf_table(observer);
    let n = lambda_nm.len();
    let mut weights = [vec![0.0; n], vec![0.0; n], vec![0.0; n]];
    let mut norm = 0.0;
    for i in 1..n {
        let (left, right) = (lambda_nm[i - 1], lambda_nm[i]);
        let (clipped_left, clipped_right) = (left.max(RANGE_NM[0]), right.min(RANGE_NM[1]));
        if clipped_right <= clipped_left || right <= left {
            continue;
        }
        let width = right - left;
        let left_fraction = (clipped_left - left) / width;
        let right_fraction = (clipped_right - left) / width;
        let span = clipped_right - clipped_left;
        let source = |lambda: f64| illuminant_value(illuminant, lambda);
        for (column, slot) in weights.iter_mut().enumerate() {
            let at = |lambda: f64| source(lambda) * interpolate(cmf, lambda, column + 1);
            let (left_weight, right_weight) = (at(clipped_left), at(clipped_right));
            slot[i - 1] +=
                0.5 * ((1.0 - left_fraction) * left_weight + (1.0 - right_fraction) * right_weight) * span;
            slot[i] += 0.5 * (left_fraction * left_weight + right_fraction * right_weight) * span;
        }
        let (left_y, right_y) = (
            source(clipped_left) * interpolate(cmf, clipped_left, 2),
            source(clipped_right) * interpolate(cmf, clipped_right, 2),
        );
        norm += 0.5 * (left_y + right_y) * span;
    }
    if norm.is_nan() || norm <= 0.0 {
        return [vec![0.0; n], vec![0.0; n], vec![0.0; n]];
    }
    let k = 100.0 / norm;
    for slot in &mut weights {
        for w in slot.iter_mut() {
            *w *= k;
        }
    }
    weights
}

/// The reference white, a response of 1, on the grid `lambda_nm`.
pub fn white_point(lambda_nm: &[f64], observer: Observer, illuminant: Illuminant) -> Xyz {
    tristimulus(lambda_nm, &vec![1.0; lambda_nm.len()], observer, illuminant)
}

pub fn chromaticity_xy(xyz: Xyz) -> Xy {
    let s = xyz.x + xyz.y + xyz.z;
    if s <= 0.0 {
        return Xy { x: 0.0, y: 0.0 };
    }
    Xy {
        x: xyz.x / s,
        y: xyz.y / s,
    }
}

/// CIE 1976 UCS `u'`, `v'`.
pub fn uv_prime(xyz: Xyz) -> UvPrime {
    let d = xyz.x + 15.0 * xyz.y + 3.0 * xyz.z;
    if d <= 0.0 {
        return UvPrime { u: 0.0, v: 0.0 };
    }
    UvPrime {
        u: 4.0 * xyz.x / d,
        v: 9.0 * xyz.y / d,
    }
}

/// CIE 1960 UCS `u`, `v` (`v' = 1.5 v`).
pub fn uv_1960(xyz: Xyz) -> Uv1960 {
    let p = uv_prime(xyz);
    Uv1960 {
        u: p.u,
        v: (2.0 / 3.0) * p.v,
    }
}

/// The threshold below which the CIE lightness functions are linear, `(6/29)^3`.
const LINEAR_BELOW: f64 = 0.008856451679;

fn f_lab(t: f64) -> f64 {
    if t > LINEAR_BELOW {
        t.cbrt()
    } else {
        7.787037037 * t + 16.0 / 116.0
    }
}

/// The hue angle of `(a, b)` in degrees, `[0, 360)`.
fn hue_deg(a: f64, b: f64) -> f64 {
    let h = b.atan2(a) * 180.0 / std::f64::consts::PI;
    if h < 0.0 { h + 360.0 } else { h }
}

/// CIE L*a*b* of `xyz` against `white` (CIE 15:2004 section 8.2; Macleod Eqs. 12.7, 12.10,
/// 12.11), with `Y_n = 100`.
pub fn lab(xyz: Xyz, white: Xyz) -> Lab {
    let fx = f_lab(xyz.x / white.x);
    let fy = f_lab(xyz.y / white.y);
    let fz = f_lab(xyz.z / white.z);
    Lab::new(116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))
}

/// CIE L*u*v* of `xyz` against `white` (CIE 15:2004 section 8.2.1; Macleod Eqs. 12.7 to
/// 12.9).
pub fn luv(xyz: Xyz, white: Xyz) -> Luv {
    let yr = xyz.y / white.y;
    let l = if yr > LINEAR_BELOW {
        116.0 * yr.cbrt() - 16.0
    } else {
        903.296296 * yr
    };
    let (s, sw) = (uv_prime(xyz), uv_prime(white));
    let u = 13.0 * l * (s.u - sw.u);
    let v = 13.0 * l * (s.v - sw.v);
    let chroma = u.hypot(v);
    Luv {
        l,
        u,
        v,
        chroma,
        hue_deg: hue_deg(u, v),
        saturation: if l > 0.0 { chroma / l } else { 0.0 },
    }
}

/// Hunter Lab (Hunter, JOSA 48, 985 (1958); CIE 15 Annex).
pub fn hunter_lab(xyz: Xyz, white: Xyz) -> HunterLab {
    let ka = 175.0 / 198.04 * (white.x + white.y);
    let kb = 70.0 / 218.11 * (white.y + white.z);
    let (xr, yr, zr) = (xyz.x / white.x, xyz.y / white.y, xyz.z / white.z);
    let sy = yr.max(0.0).sqrt();
    HunterLab {
        l: 100.0 * sy,
        a: if sy > 0.0 { ka * (xr - yr) / sy } else { 0.0 },
        b: if sy > 0.0 { kb * (yr - zr) / sy } else { 0.0 },
    }
}

/// XYZ of a chromaticity at luminance `luminance`; all zero where `y` is not positive.
pub fn xy_to_xyz(xy: Xy, luminance: f64) -> Xyz {
    if xy.y <= 0.0 {
        return Xyz {
            x: 0.0,
            y: 0.0,
            z: 0.0,
        };
    }
    Xyz {
        x: xy.x * luminance / xy.y,
        y: luminance,
        z: (1.0 - xy.x - xy.y) * luminance / xy.y,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GRID: [f64; 5] = [380.0, 480.0, 580.0, 680.0, 780.0];

    #[test]
    fn a_perfect_reflector_has_a_luminance_factor_of_100() {
        for illuminant in [
            Illuminant::D65,
            Illuminant::D50,
            Illuminant::A,
            Illuminant::E,
        ] {
            let white = white_point(&GRID, Observer::Two, illuminant);
            assert!(
                (white.y - 100.0).abs() < 1e-12,
                "{illuminant:?}: {}",
                white.y
            );
        }
    }

    #[test]
    fn the_white_has_the_chromaticity_of_its_illuminant() {
        // CIE 15:2004: D65 is at x = 0.3127, y = 0.3290 (2 degrees); equal energy at 1/3.
        let grid: Vec<f64> = (0..=80).map(|i| 380.0 + 5.0 * f64::from(i)).collect();
        let d65 = chromaticity_xy(white_point(&grid, Observer::Two, Illuminant::D65));
        assert!(
            (d65.x - 0.3127).abs() < 2e-4 && (d65.y - 0.3290).abs() < 2e-4,
            "{d65:?}"
        );
        let e = chromaticity_xy(white_point(&grid, Observer::Two, Illuminant::E));
        assert!(
            (e.x - 1.0 / 3.0).abs() < 2e-3 && (e.y - 1.0 / 3.0).abs() < 2e-3,
            "{e:?}"
        );
    }

    #[test]
    fn a_grid_with_no_width_in_the_band_has_no_colour() {
        let none = tristimulus(
            &[900.0, 1000.0],
            &[1.0, 1.0],
            Observer::Two,
            Illuminant::D65,
        );
        assert_eq!((none.x, none.y, none.z), (0.0, 0.0, 0.0));
        let one = tristimulus(&[550.0], &[1.0], Observer::Two, Illuminant::D65);
        assert_eq!(one.y, 0.0);
    }

    #[test]
    fn a_response_is_cut_at_the_ends_of_the_band_and_not_extrapolated_beyond() {
        // Ones from 300 to 900 nm give the same as ones from 380 to 780.
        let wide = tristimulus(&[300.0, 900.0], &[1.0, 1.0], Observer::Two, Illuminant::D65);
        let inside = tristimulus(&[380.0, 780.0], &[1.0, 1.0], Observer::Two, Illuminant::D65);
        assert!((wide.x - inside.x).abs() < 1e-9 && (wide.y - 100.0).abs() < 1e-9);
    }

    #[test]
    fn lab_of_the_white_is_100_0_0_and_the_hue_stays_in_a_turn() {
        let w = white_point(&GRID, Observer::Two, Illuminant::D65);
        let l = lab(w, w);
        assert!((l.l - 100.0).abs() < 1e-12 && l.a.abs() < 1e-12 && l.b.abs() < 1e-12);
        let blue = lab(
            Xyz {
                x: 10.0,
                y: 5.0,
                z: 90.0,
            },
            w,
        );
        assert!((0.0..360.0).contains(&blue.hue_deg), "{}", blue.hue_deg);
        assert_eq!(f_lab(0.0), 16.0 / 116.0);
    }

    #[test]
    fn the_uv_spaces_agree_on_the_white_and_differ_by_the_factor_of_v() {
        let xyz = Xyz {
            x: 30.0,
            y: 40.0,
            z: 20.0,
        };
        let p = uv_prime(xyz);
        let q = uv_1960(xyz);
        assert_eq!(p.u, q.u);
        assert!((q.v * 1.5 - p.v).abs() < 1e-15);
        let w = Xyz {
            x: 95.047,
            y: 100.0,
            z: 108.883,
        };
        let l = luv(w, w);
        assert!(l.u.abs() < 1e-12 && l.v.abs() < 1e-12 && (l.l - 100.0).abs() < 1e-12);
        assert_eq!(
            luv(
                Xyz {
                    x: 0.0,
                    y: 0.0,
                    z: 0.0
                },
                w
            )
            .saturation,
            0.0
        );
    }

    #[test]
    fn xy_and_xyz_convert_back_and_forth() {
        let xyz = xy_to_xyz(Xy { x: 0.3, y: 0.4 }, 2.0);
        assert_eq!(xyz.y, 2.0);
        let xy = chromaticity_xy(xyz);
        assert!((xy.x - 0.3).abs() < 1e-15 && (xy.y - 0.4).abs() < 1e-15);
        assert_eq!(xy_to_xyz(Xy { x: 0.3, y: 0.0 }, 1.0).y, 0.0);
    }

    #[test]
    fn hunter_lab_is_zero_chroma_at_the_white() {
        let w = Xyz {
            x: 95.047,
            y: 100.0,
            z: 108.883,
        };
        let h = hunter_lab(w, w);
        assert!((h.l - 100.0).abs() < 1e-12 && h.a.abs() < 1e-12 && h.b.abs() < 1e-12);
        let black = hunter_lab(
            Xyz {
                x: 0.0,
                y: 0.0,
                z: 0.0,
            },
            w,
        );
        assert_eq!((black.l, black.a, black.b), (0.0, 0.0, 0.0));
    }
}
