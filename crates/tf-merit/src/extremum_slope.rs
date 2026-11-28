//! Thickness derivatives of a band-extremum row at the extremum wavelength its evaluation
//! found.
//!
//! The differences in wavelength are taken on `g = +-1/P` (`P` = T, 1 - R or A), the function
//! the search minimised, which is close to a parabola in wavelength near a resonance:
//!
//! - worst case: the derivative of the extremum value is `dC/dd` at the stationary point
//!   (Danskin, The Theory of Max-Min, 1967). It is taken at the Newton-corrected stationary
//!   point, `g_d - g_ld g_l / g_ll`, so a wavelength a hair off a narrow peak, where `dC/dd`
//!   swings with wavelength, does not carry `g_ld` times the offset into the row;
//! - MXW* and MNW*: the shift of the wavelength with a thickness is `-g_ld / g_ll`, the
//!   implicit-function derivative of `g_l(lambda*, d) = 0`.
//!
//! At a band end the wavelength stays where it is: the worst case is `dC/dd` there and the
//! wavelength does not move.

use crate::context::Context;
use crate::error::RowError;
use crate::extremum::search_step_nm;
use crate::operand::{Channel, Operand, Pol};
use crate::sampling::{band_of, looks_for_peak};

/// Smallest step, nm, of the width probe. A hundredth of a 0.001 nm search step would be 1e-5
/// nm, at which the second difference of a feature hundreds of nanometres wide is lost to
/// rounding.
const MIN_PROBE_NM: f64 = 1e-3;

/// What a row's slope is: for a worst case, the fraction at the extremum and the derivative of
/// the extremum value in every variable; for a wavelength row the derivative of the wavelength
/// in every variable, or none where it does not move or the peak is flat to rounding there.
pub(crate) enum ExtremumSlope {
    WorstCase { fraction: f64, derivative: Vec<f64> },
    Wavelength { derivative: Option<Vec<f64>> },
}

struct Spec {
    channel: Channel,
    pol: Pol,
    peak: bool,
    argwave: bool,
}

fn spec_of(op: &Operand) -> Option<Spec> {
    op.kind.extremum().map(|search| Spec {
        channel: search.channel,
        pol: op.pol,
        peak: looks_for_peak(search.channel, search.lowest),
        argwave: search.wavelength,
    })
}

impl Spec {
    /// `g = s / P(C)`, `s` = +1 for a row that looks for a peak and -1 for one that looks for a
    /// dip.
    fn g(&self, c: f64) -> f64 {
        self.sign() / self.p(c)
    }

    /// `dg/dC = -s P'(C) / P^2`.
    fn dg_dc(&self, c: f64) -> f64 {
        let d_p = if self.channel == Channel::R {
            -1.0
        } else {
            1.0
        };
        -self.sign() * d_p / (self.p(c) * self.p(c))
    }

    fn sign(&self) -> f64 {
        if self.peak { 1.0 } else { -1.0 }
    }

    fn p(&self, c: f64) -> f64 {
        let p = if self.channel == Channel::R {
            1.0 - c
        } else {
            c
        };
        // `Math.max(x, 1e-300)`: a NaN stays one.
        if p.is_nan() { p } else { p.max(1e-300) }
    }
}

/// C and its derivative in every variable at one wavelength.
struct Point {
    c: f64,
    d: Vec<f64>,
}

fn point_at(
    op: &Operand,
    spec: &Spec,
    context: &Context,
    lambda_nm: f64,
) -> Result<Point, RowError> {
    let (c, d) = context.point(lambda_nm, op.aoi_deg, spec.pol, spec.channel)?;
    Ok(Point { c, d })
}

/// The wavelength step of the differences: a thousandth of the peak's width
/// `w = sqrt(8 g / g'')`, from `g = g*(1 + 4 delta^2 / w^2)` near a resonance, so the cubic part
/// of `g`, which sets in on the scale of `w`, stays out of them, and a broad feature is not
/// differenced finer than rounding allows. The width comes from a probe a hundredth of the
/// search step wide, never under [`MIN_PROBE_NM`]; where the probe finds no curvature its own
/// step is used.
fn difference_step(
    op: &Operand,
    context: &Context,
    spec: &Spec,
    lambda_nm: f64,
    g0: f64,
) -> Result<f64, RowError> {
    let e0 = (1e-2 * search_step_nm(op, context)).max(MIN_PROBE_NM);
    let g_at = |lambda: f64| -> Result<f64, RowError> {
        let c = context.property(&[lambda], op.aoi_deg, spec.pol, spec.channel)?;
        Ok(spec.g(c[0]))
    };
    let curvature = (g_at(lambda_nm + e0)? - 2.0 * g0 + g_at(lambda_nm - e0)?) / (e0 * e0);
    let width = if curvature > 0.0 {
        (8.0 * g0.abs() / curvature).sqrt()
    } else {
        f64::INFINITY
    };
    Ok(if width.is_finite() { 1e-3 * width } else { e0 })
}

/// The slope of a band-extremum row at the extremum `lambda_nm` its evaluation found. A row
/// that is not one has none.
pub(crate) fn extremum_slope(
    op: &Operand,
    lambda_nm: f64,
    context: &Context,
) -> Result<Option<ExtremumSlope>, RowError> {
    let Some(spec) = spec_of(op) else {
        return Ok(None);
    };
    let (low, high) = band_of(op);
    let at_end = lambda_nm == low || lambda_nm == high;
    let z = point_at(op, &spec, context, lambda_nm)?;
    let plain = |z: Point| {
        if spec.argwave {
            ExtremumSlope::Wavelength { derivative: None }
        } else {
            ExtremumSlope::WorstCase {
                fraction: z.c,
                derivative: z.d,
            }
        }
    };
    if at_end {
        return Ok(Some(plain(z)));
    }
    let e = difference_step(op, context, &spec, lambda_nm, spec.g(z.c))?;
    let plus = point_at(op, &spec, context, lambda_nm + e)?;
    let minus = point_at(op, &spec, context, lambda_nm - e)?;
    let g_plus = spec.g(plus.c);
    let g_minus = spec.g(minus.c);
    let g_l = (g_plus - g_minus) / (2.0 * e);
    let g_ll = (g_plus - 2.0 * spec.g(z.c) + g_minus) / (e * e);
    if g_ll.is_nan() || g_ll <= 0.0 {
        return Ok(Some(plain(z)));
    }
    let dg_plus = spec.dg_dc(plus.c);
    let dg_minus = spec.dg_dc(minus.c);
    let g_ld = |k: usize| (dg_plus * plus.d[k] - dg_minus * minus.d[k]) / (2.0 * e);
    let n = z.d.len();
    if spec.argwave {
        return Ok(Some(ExtremumSlope::Wavelength {
            derivative: Some((0..n).map(|k| -g_ld(k) / g_ll).collect()),
        }));
    }
    let dg0 = spec.dg_dc(z.c);
    Ok(Some(ExtremumSlope::WorstCase {
        fraction: z.c,
        derivative: (0..n)
            .map(|k| (dg0 * z.d[k] - g_ld(k) * g_l / g_ll) / dg0)
            .collect(),
    }))
}
