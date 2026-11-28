//! The ellipsometric rows: Psi, Delta, tan Psi and cos Delta of the coating at one wavelength
//! and angle, and their thickness derivatives.
//!
//! The coating is the one the phase rows read ([`crate::context::Context::scored_side`]).
//! `rho = r_p / r_s = tan(Psi) exp(i Delta)` (Macleod, Thin-Film Optical Filters 5th ed.,
//! Eq. 16.2), so both polarizations enter and the row's own polarization is not read. Delta
//! is `arg r_p - arg r_s + 180` degrees in `[0, 360)` as `tmmcore`'s reflection coefficients
//! give it; a row records the sign it reads in (`deltaConvention`), `azzam` being `360 - Delta`,
//! what an instrument writes.
//!
//! With `phi = -arg r` the phase the kernel reports and `R = |r|^2`:
//!
//! ```text
//! d Delta / dd = d phi_s / dd - d phi_p / dd
//! d Psi / dd   = (1/4) sin(2 Psi) (d ln R_p / dd - d ln R_s / dd)
//! ```
//!
//! since `tan Psi = sqrt(R_p / R_s)`. Both come from one pass of the phase kernel per
//! polarization with the indices held as constant jets.

use crate::context::Context;
use crate::error::RowError;
use crate::operand::{EllipsometricQuantity, Operand};
use num_complex::Complex64;
use tf_optics::{DeltaConvention, psi_delta};
use tmmcore::{
    Jet, JetLayer, JetStack, Layer, Polarization, Stack, coefficients, phase_thickness_jacobian,
};

/// The message of a fit target on the back side.
const FRONT_ONLY: &str = "An ellipsometric fit target is evaluated on the front side only.";

/// The sign of Delta a row reads in: the kernel's unless the row says it records another.
pub(crate) fn row_convention(op: &Operand) -> DeltaConvention {
    match op.delta_convention.as_deref() {
        None | Some("") | Some("reversed") => DeltaConvention::Reversed,
        Some(_) => DeltaConvention::Azzam,
    }
}

/// A row that records which side of the part it was measured from is refused where it cannot
/// be scored against that side: Psi and Delta are evaluated on the front stack alone, so a
/// back-side measurement has nothing to be scored against, and a design evaluated on its back
/// side cannot take a front-side one.
pub(crate) fn assert_front(context: &Context, op: &Operand) -> Result<(), RowError> {
    let named = |side: &Option<String>| side.clone().filter(|s| !s.is_empty());
    let requested = named(&op.side)
        .or_else(|| named(&op.measurement_side))
        .unwrap_or_else(|| "front".to_string());
    if requested == "back" {
        return Err(RowError::Optics(FRONT_ONLY.to_string()));
    }
    let evaluated = context.evaluated_side();
    if requested == evaluated {
        Ok(())
    } else {
        Err(RowError::MeasurementSide {
            requested,
            evaluated,
        })
    }
}

/// The stack of the coating at one wavelength: indices of the media and the layers in the order
/// light meets them, every layer listed.
fn stack_parts(context: &Context, lambda_nm: f64) -> (Complex64, Complex64, Vec<(Complex64, f64)>) {
    let side = context.scored_side();
    let ordered: Vec<(Complex64, f64)> = {
        let layers = side
            .layers
            .iter()
            .map(|(m, d)| (m.nk(lambda_nm).complex(), *d));
        if side.back {
            layers.rev().collect()
        } else {
            layers.collect()
        }
    };
    (
        side.incident.nk(lambda_nm).complex(),
        side.substrate.nk(lambda_nm).complex(),
        ordered,
    )
}

fn angles(context: &Context, op: &Operand) -> Result<(f64, f64), RowError> {
    let (incident, substrate, layers) = stack_parts(context, op.lambda_start);
    let layers: Vec<Layer> = layers
        .into_iter()
        .map(|(index, thickness_nm)| Layer {
            index,
            thickness_nm,
        })
        .collect();
    let stack = Stack {
        incident,
        substrate,
        layers: &layers,
    };
    let reflection = |polarization| {
        coefficients(op.lambda_start, op.aoi_deg, polarization, &stack)
            .map(|c| c.reflection)
            .map_err(|e| RowError::Optics(e.to_string()))
    };
    Ok(psi_delta(
        reflection(Polarization::S)?,
        reflection(Polarization::P)?,
    ))
}

/// The row's own quantity from Psi and Delta in degrees, the kernel's Delta.
fn quantity(op: &Operand, which: EllipsometricQuantity, psi: f64, delta: f64) -> f64 {
    match which {
        EllipsometricQuantity::Psi => psi,
        EllipsometricQuantity::Delta => row_convention(op).apply(delta),
        EllipsometricQuantity::TanPsi => psi.to_radians().tan(),
        EllipsometricQuantity::CosDelta => delta.to_radians().cos(),
    }
}

/// The value of an ellipsometric row.
pub(crate) fn ellipsometric_value(
    context: &Context,
    op: &Operand,
    which: EllipsometricQuantity,
) -> Result<f64, RowError> {
    if op
        .measurement_side
        .as_deref()
        .is_some_and(|s| !s.is_empty())
    {
        assert_front(context, op)?;
    }
    let (psi, delta) = angles(context, op)?;
    Ok(quantity(op, which, psi, delta))
}

/// Psi, Delta and their derivatives over the layers of the stack, degrees and degrees per nm;
/// none where a reflection amplitude vanishes.
struct Point {
    psi: f64,
    delta: f64,
    d_psi: Vec<f64>,
    d_delta: Vec<f64>,
}

fn point(context: &Context, lambda_nm: f64, aoi_deg: f64) -> Result<Option<Point>, RowError> {
    let (incident, substrate, layers) = stack_parts(context, lambda_nm);
    let constant = |index: Complex64| Jet::constant(index);
    let stack = JetStack {
        incident: constant(incident),
        substrate: constant(substrate),
        layers: layers
            .iter()
            .map(|(index, thickness_nm)| JetLayer {
                index: constant(*index),
                thickness_nm: *thickness_nm,
            })
            .collect(),
        incident_sine: None,
    };
    let reflection = |polarization| {
        phase_thickness_jacobian(lambda_nm, aoi_deg, polarization, None, &stack)
            .map(|j| j.r)
            .map_err(|e| RowError::Optics(e.to_string()))
    };
    let (Some(s), Some(p)) = (reflection(Polarization::S)?, reflection(Polarization::P)?) else {
        return Ok(None);
    };
    let positive = |x: f64| x > 0.0;
    if !positive(s.phase.magnitude_squared) || !positive(p.phase.magnitude_squared) {
        return Ok(None);
    }
    // The kernel's phase is the negative of the argument.
    let reflection_s = Complex64::from_polar(s.phase.magnitude_squared.sqrt(), -s.phase.phase_rad);
    let reflection_p = Complex64::from_polar(p.phase.magnitude_squared.sqrt(), -p.phase.phase_rad);
    let (psi, delta) = psi_delta(reflection_s, reflection_p);
    // `0.25 sin(2 Psi)` per radian, in degrees.
    let psi_slope = 0.25 * (2.0 * psi.to_radians()).sin() * (180.0 / std::f64::consts::PI);
    let n = s.derivatives.phase_deg.len();
    Ok(Some(Point {
        psi,
        delta,
        d_psi: (0..n)
            .map(|k| {
                psi_slope
                    * (p.derivatives.log_magnitude_squared[k]
                        - s.derivatives.log_magnitude_squared[k])
            })
            .collect(),
        d_delta: (0..n)
            .map(|k| s.derivatives.phase_deg[k] - p.derivatives.phase_deg[k])
            .collect(),
    }))
}

/// The derivative placed on the vector of variables: a variable on the other coating gets
/// zero, and the back coating, which the kernel was given reversed, is turned back to the order
/// the design lists it.
fn place(context: &Context, side_derivative: &[f64]) -> Vec<f64> {
    let side = context.scored_side();
    let size = context.thicknesses_nm().len();
    let count = side_derivative.len().min(side.layers.len()).min(size);
    let mut out = vec![0.0; size];
    for (index, slot) in out.iter_mut().enumerate().take(count) {
        *slot = side_derivative[if side.back { count - 1 - index } else { index }];
    }
    out
}

/// The row's value and its exact derivative over the variables, or none where a reflection
/// amplitude vanishes and the quantities are undefined.
pub(crate) fn ellipsometric_point(
    context: &Context,
    op: &Operand,
    which: EllipsometricQuantity,
) -> Result<Option<(f64, Vec<f64>)>, RowError> {
    ellipsometric_point_at(context, op, which, op.lambda_start)
}

pub(crate) fn ellipsometric_point_at(
    context: &Context,
    op: &Operand,
    which: EllipsometricQuantity,
    lambda_nm: f64,
) -> Result<Option<(f64, Vec<f64>)>, RowError> {
    let Some(p) = point(context, lambda_nm, op.aoi_deg)? else {
        return Ok(None);
    };
    let to_radians = std::f64::consts::PI / 180.0;
    let (value, side) = match which {
        EllipsometricQuantity::Psi => (p.psi, p.d_psi.clone()),
        EllipsometricQuantity::Delta => {
            // Azzam-Bashara Delta is 360 degrees less the kernel's: its slope has the other sign.
            let reads_kernel = row_convention(op) == DeltaConvention::Reversed;
            let side = if reads_kernel {
                p.d_delta.clone()
            } else {
                p.d_delta.iter().map(|s| -s).collect()
            };
            (quantity(op, which, p.psi, p.delta), side)
        }
        EllipsometricQuantity::TanPsi => {
            let tan = (p.psi * to_radians).tan();
            (
                tan,
                p.d_psi
                    .iter()
                    .map(|s| (1.0 + tan * tan) * s * to_radians)
                    .collect(),
            )
        }
        EllipsometricQuantity::CosDelta => {
            let radians = p.delta * to_radians;
            (
                radians.cos(),
                p.d_delta
                    .iter()
                    .map(|s| -radians.sin() * s * to_radians)
                    .collect(),
            )
        }
    };
    Ok(Some((value, place(context, &side))))
}
