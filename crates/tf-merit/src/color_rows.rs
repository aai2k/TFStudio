//! The colour rows, RCOL and TCOL: one quantity of the colour of R or T under the row's
//! illuminant and observer, and its derivative in the layer thicknesses.
//!
//! R or T is read at every sample of the row's band grid, through the spectrum of the design,
//! and the tristimulus values X, Y and Z are the integrals of that spectrum (Macleod,
//! Thin-Film Optical Filters 5th ed., Eqs. 12.1 to 12.3, `tf-color`). They are linear in the
//! spectrum, `X = sum x_s C_s` with the tristimulus weights `x_s`, so their derivatives are
//! exact; every quantity is a function of X, Y and Z, and its slope comes by the chain rule
//! from theirs (CIE 15:2004 for the spaces).
//!
//! The quantities are X, Y, Z, x, y, u', v', u, v, L*, a*, b*, C*ab, hab, u*, v*, C*uv, huv,
//! suv, Hunter L, a and b, which have a closed form in X, Y and Z, and the dominant and
//! complementary wavelength, the excitation purity, CCT and Duv, which search a locus
//! (tf-color) and are differentiated there. CCT and Duv are defined on the CIE 1931 2 degree
//! observer and take it whatever the row says.

use crate::context::Context;
use crate::error::RowError;
use crate::operand::{Channel, Operand};
use crate::sampling::operand_sample_lambdas;
use tf_color::{
    Illuminant, Observer, Xy, Xyz, chromaticity_xy, correlated_color_temperature_slopes,
    dominant_wavelength, dominant_wavelength_slopes, hunter_lab, lab, luv, tristimulus,
    tristimulus_weights, uv_1960, uv_prime, white_point,
};

/// The hue rows and the chroma beside each, which a hue's miss is taken at.
fn chroma_of(quantity: &str) -> Option<&'static str> {
    match quantity {
        "hab" => Some("C*ab"),
        "huv" => Some("C*uv"),
        _ => None,
    }
}

/// Whether a quantity is a hue angle.
pub(crate) fn is_hue(quantity: &str) -> bool {
    chroma_of(quantity).is_some()
}

/// The unit scale of a colour row, by the quantity it reads: a miss a viewer just notices
/// scores 0.01, like a 1 % miss of a fraction at scale 1. X, Y and Z are in percent (a 1 % miss
/// weighs as it does in R) and the colour-space quantities take 100 (the delta E formulas take
/// 1.0 as about a just-noticeable step), a hue taken as its miss in delta E units at the
/// chroma; chromaticity coordinates 0.4 (the usual step of 0.004 in u'v'), suv 5.2 (13 times the
/// distance from the white in u'v', CIE 15:2004), CCT 500 on the miss in mired, a dominant or
/// complementary wavelength 500 nm and the purity 1.
pub(crate) fn color_scale(quantity: &str) -> f64 {
    match quantity {
        "X" | "Y" | "Z" | "L*" | "a*" | "b*" | "C*ab" | "hab" | "u*" | "v*" | "C*uv" | "huv"
        | "Hunter L" | "Hunter a" | "Hunter b" => 100.0,
        "x" | "y" | "u'" | "v'" | "u" | "v" | "Duv" => 0.4,
        "suv" => 5.2,
        "CCT" | "dominant" | "complementary" => 500.0,
        _ => 1.0,
    }
}

/// What a row reads.
struct Reads {
    lambdas: Vec<f64>,
    illuminant: Illuminant,
    observer: Observer,
}

/// A row that names a quantity, illuminant or observer this version does not have is refused
/// and not read under D65 and the 2 degree observer.
fn reads_of(op: &Operand) -> Result<Reads, RowError> {
    let quantity = op.color.as_deref().unwrap_or("");
    if !is_known(quantity) {
        return Err(RowError::Optics(format!(
            "A colour row cannot read {quantity}: it is not in the Color list."
        )));
    }
    let illuminant = op.illuminant.as_deref().and_then(Illuminant::from_name);
    let observer = op.observer.as_deref().and_then(Observer::from_name);
    let (Some(illuminant), Some(observer)) = (illuminant, observer) else {
        return Err(RowError::Optics(format!(
            "A colour row cannot be read under illuminant {} with observer {}.",
            op.illuminant.as_deref().unwrap_or("undefined"),
            op.observer.as_deref().unwrap_or("undefined")
        )));
    };
    if quantity == "CCT" && (op.target.is_nan() || op.target <= 0.0) {
        return Err(RowError::Optics(
            "A CCT row needs a target above 0 K.".to_string(),
        ));
    }
    // CCT and Duv are defined on the 2 degree observer, whatever the row says.
    let observer = if matches!(quantity, "CCT" | "Duv") {
        Observer::Two
    } else {
        observer
    };
    Ok(Reads {
        lambdas: operand_sample_lambdas(op),
        illuminant,
        observer,
    })
}

/// The quantity names accepted by RCOL and TCOL rows.
pub const COLOR_QUANTITIES: [&str; 27] = [
    "X",
    "Y",
    "Z",
    "x",
    "y",
    "u'",
    "v'",
    "u",
    "v",
    "L*",
    "a*",
    "b*",
    "C*ab",
    "hab",
    "u*",
    "v*",
    "C*uv",
    "huv",
    "suv",
    "Hunter L",
    "Hunter a",
    "Hunter b",
    "dominant",
    "complementary",
    "purity",
    "CCT",
    "Duv",
];

fn is_known(quantity: &str) -> bool {
    COLOR_QUANTITIES.contains(&quantity)
}

/// A quantity's value and its derivative in X, Y and Z.
struct Quantity {
    value: f64,
    slope: [f64; 3],
}

const ZERO: [f64; 3] = [0.0; 3];

fn add(terms: &[(f64, [f64; 3])]) -> [f64; 3] {
    let mut out = ZERO;
    for (coefficient, vector) in terms {
        for k in 0..3 {
            out[k] += coefficient * vector[k];
        }
    }
    out
}

/// x, y and their derivatives.
fn chromaticity(xyz: Xyz) -> (f64, f64, [f64; 3], [f64; 3]) {
    let s = xyz.x + xyz.y + xyz.z;
    let xy = chromaticity_xy(xyz);
    if s <= 0.0 {
        return (xy.x, xy.y, ZERO, ZERO);
    }
    let s2 = s * s;
    (
        xy.x,
        xy.y,
        [(xyz.y + xyz.z) / s2, -xyz.x / s2, -xyz.x / s2],
        [-xyz.y / s2, (xyz.x + xyz.z) / s2, -xyz.y / s2],
    )
}

/// u', v' and their derivatives.
fn ucs(xyz: Xyz) -> (f64, f64, [f64; 3], [f64; 3]) {
    let d = xyz.x + 15.0 * xyz.y + 3.0 * xyz.z;
    let uv = uv_prime(xyz);
    if d <= 0.0 {
        return (uv.u, uv.v, ZERO, ZERO);
    }
    let d2 = d * d;
    (
        uv.u,
        uv.v,
        [
            4.0 / d - 4.0 * xyz.x / d2,
            -60.0 * xyz.x / d2,
            -12.0 * xyz.x / d2,
        ],
        [
            -9.0 * xyz.y / d2,
            9.0 / d - 135.0 * xyz.y / d2,
            -27.0 * xyz.y / d2,
        ],
    )
}

/// The derivatives of the chroma and the hue angle of the pair (a, b) from those of a and b;
/// both 0 at zero chroma, where the hue has no direction.
fn polar(a: f64, b: f64, da: [f64; 3], db: [f64; 3]) -> ([f64; 3], [f64; 3]) {
    let chroma = a.hypot(b);
    if chroma.is_nan() || chroma <= 0.0 {
        return (ZERO, ZERO);
    }
    let degrees = 180.0 / std::f64::consts::PI;
    (
        add(&[(a / chroma, da), (b / chroma, db)]),
        add(&[
            (degrees * a / (chroma * chroma), db),
            (-degrees * b / (chroma * chroma), da),
        ]),
    )
}

/// The slope of f of CIELAB: the cube root above (6/29)^3, a line below.
fn lab_slope(t: f64) -> f64 {
    if t > 0.008856451679 {
        1.0 / (3.0 * (t * t).cbrt())
    } else {
        7.787037037
    }
}

fn quantity_of(name: &str, xyz: Xyz, white: Xyz, observer: Observer) -> Option<Quantity> {
    let (value, slope) = match name {
        "X" => (xyz.x, [1.0, 0.0, 0.0]),
        "Y" => (xyz.y, [0.0, 1.0, 0.0]),
        "Z" => (xyz.z, [0.0, 0.0, 1.0]),
        "x" => {
            let (x, _, dx, _) = chromaticity(xyz);
            (x, dx)
        }
        "y" => {
            let (_, y, _, dy) = chromaticity(xyz);
            (y, dy)
        }
        "u'" => {
            let (u, _, du, _) = ucs(xyz);
            (u, du)
        }
        "v'" => {
            let (_, v, _, dv) = ucs(xyz);
            (v, dv)
        }
        "u" => {
            let (_, _, du, _) = ucs(xyz);
            (uv_1960(xyz).u, du)
        }
        "v" => {
            let (_, _, _, dv) = ucs(xyz);
            (uv_1960(xyz).v, dv.map(|d| (2.0 / 3.0) * d))
        }
        "L*" | "a*" | "b*" | "C*ab" | "hab" => {
            let v = lab(xyz, white);
            let dfx = [lab_slope(xyz.x / white.x) / white.x, 0.0, 0.0];
            let dfy = [0.0, lab_slope(xyz.y / white.y) / white.y, 0.0];
            let dfz = [0.0, 0.0, lab_slope(xyz.z / white.z) / white.z];
            let d_l = add(&[(116.0, dfy)]);
            let da = add(&[(500.0, dfx), (-500.0, dfy)]);
            let db = add(&[(200.0, dfy), (-200.0, dfz)]);
            let (d_c, d_h) = polar(v.a, v.b, da, db);
            match name {
                "L*" => (v.l, d_l),
                "a*" => (v.a, da),
                "b*" => (v.b, db),
                "C*ab" => (v.chroma, d_c),
                _ => (v.hue_deg, d_h),
            }
        }
        "u*" | "v*" | "C*uv" | "huv" | "suv" => {
            let v = luv(xyz, white);
            let yr = xyz.y / white.y;
            let d_l = [
                0.0,
                (if yr > 0.008856451679 {
                    116.0 / (3.0 * (yr * yr).cbrt())
                } else {
                    903.296296
                }) / white.y,
                0.0,
            ];
            let (sp, sv, dup, dvp) = ucs(xyz);
            let white_uv = uv_prime(white);
            let du = add(&[(13.0 * (sp - white_uv.u), d_l), (13.0 * v.l, dup)]);
            let dv = add(&[(13.0 * (sv - white_uv.v), d_l), (13.0 * v.l, dvp)]);
            let (d_c, d_h) = polar(v.u, v.v, du, dv);
            let ds = if v.l > 0.0 {
                add(&[(1.0 / v.l, d_c), (-v.chroma / (v.l * v.l), d_l)])
            } else {
                ZERO
            };
            match name {
                "u*" => (v.u, du),
                "v*" => (v.v, dv),
                "C*uv" => (v.chroma, d_c),
                "huv" => (v.hue_deg, d_h),
                _ => (v.saturation, ds),
            }
        }
        "Hunter L" | "Hunter a" | "Hunter b" => {
            let v = hunter_lab(xyz, white);
            let yr = xyz.y / white.y;
            let sy = yr.max(0.0).sqrt();
            let (d_l, da, db) = if sy > 0.0 {
                let ka = 175.0 / 198.04 * (white.x + white.y);
                let kb = 70.0 / 218.11 * (white.y + white.z);
                let (xr, zr) = (xyz.x / white.x, xyz.z / white.z);
                let sy3 = sy * sy * sy;
                (
                    [0.0, 50.0 / (sy * white.y), 0.0],
                    [
                        ka / (white.x * sy),
                        (ka / white.y) * (-1.0 / sy - (xr - yr) / (2.0 * sy3)),
                        0.0,
                    ],
                    [
                        0.0,
                        (kb / white.y) * (1.0 / sy - (yr - zr) / (2.0 * sy3)),
                        -kb / (white.z * sy),
                    ],
                )
            } else {
                (ZERO, ZERO, ZERO)
            };
            match name {
                "Hunter L" => (v.l, d_l),
                "Hunter a" => (v.a, da),
                _ => (v.b, db),
            }
        }
        "dominant" | "complementary" | "purity" => {
            let (x, y, dx, dy) = chromaticity(xyz);
            let (sample, white_xy) = (Xy { x, y }, chromaticity_xy(white));
            let value = dominant_wavelength(sample, white_xy, observer);
            let slopes = dominant_wavelength_slopes(sample, white_xy, observer);
            let through = |slope: [f64; 2]| add(&[(slope[0], dx), (slope[1], dy)]);
            match name {
                "dominant" => (
                    value.dominant_nm.unwrap_or(f64::NAN),
                    through(slopes.dominant),
                ),
                "complementary" => (
                    value.complementary_nm.unwrap_or(f64::NAN),
                    through(slopes.complementary),
                ),
                _ => (value.purity, through(slopes.purity)),
            }
        }
        "CCT" | "Duv" => {
            let (x, y, dx, dy) = chromaticity(xyz);
            let found = correlated_color_temperature_slopes(Xy { x, y }, observer);
            let through = |slope: [f64; 2]| add(&[(slope[0], dx), (slope[1], dy)]);
            if name == "CCT" {
                (found.value.cct_k, through(found.d_cct))
            } else {
                (found.value.duv, through(found.d_duv))
            }
        }
        _ => return None,
    };
    Some(Quantity {
        value,
        slope: if value.is_finite() { slope } else { ZERO },
    })
}

/// The colour of the row's spectrum: X, Y and Z and the white on its grid.
fn color_of(reads: &Reads, values: &[f64]) -> (Xyz, Xyz) {
    (
        tristimulus(&reads.lambdas, values, reads.observer, reads.illuminant),
        white_point(&reads.lambdas, reads.observer, reads.illuminant),
    )
}

/// The value of a colour row, and for a hue row the chroma beside it, which its miss is taken
/// at.
pub(crate) fn color_value(
    context: &Context,
    op: &Operand,
    channel: Channel,
) -> Result<(f64, Option<f64>), RowError> {
    let reads = reads_of(op)?;
    let values = context.property(&reads.lambdas, op.aoi_deg, op.pol, channel)?;
    let (xyz, white) = color_of(&reads, &values);
    let name = op.color.as_deref().unwrap_or("");
    let chroma = chroma_of(name)
        .and_then(|id| quantity_of(id, xyz, white, reads.observer))
        .map(|q| q.value);
    let own = quantity_of(name, xyz, white, reads.observer).expect("a known quantity");
    Ok((own.value, chroma))
}

/// The row's value and the derivative of the value, and of the chroma beside a hue, in X, Y and Z,
/// with the derivatives of X, Y and Z over the free variables.
pub(crate) struct ColorSlopes {
    pub quantity: [f64; 3],
    pub chroma: Option<(f64, [f64; 3])>,
    /// `[dX, dY, dZ]` over the free variables.
    pub tristimulus: [Vec<f64>; 3],
}

pub(crate) fn color_slopes(
    context: &Context,
    op: &Operand,
    channel: Channel,
    free: &[usize],
) -> Result<ColorSlopes, RowError> {
    let reads = reads_of(op)?;
    let n = reads.lambdas.len();
    let mut values = Vec::with_capacity(n);
    let mut derivatives = Vec::with_capacity(n);
    let weights = tristimulus_weights(&reads.lambdas, reads.observer, reads.illuminant);
    for (s, &lambda) in reads.lambdas.iter().enumerate() {
        let skip = weights.iter().all(|w| w[s] == 0.0);
        let (value, d) = context.point(lambda, op.aoi_deg, op.pol, channel)?;
        values.push(value);
        derivatives.push(if skip { None } else { Some(d) });
    }
    let (xyz, white) = color_of(&reads, &values);
    let mut tristimulus = [
        vec![0.0; free.len()],
        vec![0.0; free.len()],
        vec![0.0; free.len()],
    ];
    for (s, d) in derivatives.iter().enumerate() {
        let Some(d) = d else { continue };
        for (c, &k) in free.iter().enumerate() {
            for (axis, slot) in tristimulus.iter_mut().enumerate() {
                slot[c] += weights[axis][s] * d[k];
            }
        }
    }
    let name = op.color.as_deref().unwrap_or("");
    let own = quantity_of(name, xyz, white, reads.observer).expect("a known quantity");
    let chroma = chroma_of(name)
        .and_then(|id| quantity_of(id, xyz, white, reads.observer))
        .map(|q| (q.value, q.slope));
    Ok(ColorSlopes {
        quantity: own.slope,
        chroma,
        tristimulus,
    })
}

/// `sum_k g_k dX_k` over the free variables, times `scale`.
pub(crate) fn along(g: [f64; 3], tristimulus: &[Vec<f64>; 3], scale: f64) -> Vec<f64> {
    (0..tristimulus[0].len())
        .map(|c| {
            scale * (g[0] * tristimulus[0][c] + g[1] * tristimulus[1][c] + g[2] * tristimulus[2][c])
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn xyz(x: f64, y: f64, z: f64) -> Xyz {
        Xyz { x, y, z }
    }

    #[test]
    fn every_closed_form_slope_is_the_derivative_of_its_value() {
        let white = xyz(95.047, 100.0, 108.883);
        let at = xyz(30.0, 42.0, 55.0);
        let names = [
            "X", "Y", "Z", "x", "y", "u'", "v'", "u", "v", "L*", "a*", "b*", "C*ab", "hab", "u*",
            "v*", "C*uv", "huv", "suv", "Hunter L", "Hunter a", "Hunter b",
        ];
        let h = 1e-5;
        for name in names {
            let here = quantity_of(name, at, white, Observer::Two).unwrap();
            for axis in 0..3 {
                let moved = |sign: f64| {
                    let mut p = [at.x, at.y, at.z];
                    p[axis] += sign * h;
                    quantity_of(name, xyz(p[0], p[1], p[2]), white, Observer::Two)
                        .unwrap()
                        .value
                };
                let numeric = (moved(1.0) - moved(-1.0)) / (2.0 * h);
                let scale = here.slope[axis].abs().max(1e-3);
                assert!(
                    (here.slope[axis] - numeric).abs() / scale < 1e-6,
                    "{name} axis {axis}: {} against {numeric}",
                    here.slope[axis]
                );
            }
        }
    }

    #[test]
    fn the_names_of_the_quantities_are_the_color_list() {
        for name in ["dominant", "complementary", "purity", "CCT", "Duv"] {
            assert!(is_known(name));
        }
        assert!(!is_known("nothing"));
        assert_eq!(COLOR_QUANTITIES.len(), 27);
    }

    #[test]
    fn the_scales_are_those_of_the_javascript_app() {
        assert_eq!(color_scale("Y"), 100.0);
        assert_eq!(color_scale("x"), 0.4);
        assert_eq!(color_scale("suv"), 5.2);
        assert_eq!(color_scale("CCT"), 500.0);
        assert_eq!(color_scale("purity"), 1.0);
        assert!(is_hue("hab") && is_hue("huv") && !is_hue("C*ab"));
    }
}
