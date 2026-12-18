//! Reflection Ψ, Δ, tan Ψ and cos Δ for individual merit operands.
//!
//! The kernel computes both polarizations and the reflected p direction
//! (Macleod, Thin-Film Optical Filters, 5th ed., Eq. 14.17, p. 554 and
//! Eq. 16.2, p. 609). The row chooses its Δ sign. Measured front curves
//! remain tied to the front coating even when only the rear layers vary.

use crate::context::Context;
use crate::error::RowError;
use crate::operand::{EllipsometricQuantity, Operand};
use tf_optics::DeltaConvention;
use tmmcore::{EllipsometryOptions, Layer, Stack, TmmError, ellipsometry, ellipsometry_jacobian};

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

fn measured(op: &Operand) -> bool {
    op.measurement_side
        .as_deref()
        .is_some_and(|s| !s.is_empty())
}

fn at_point<T>(
    context: &Context,
    op: &Operand,
    solve: impl FnOnce(&Stack<'_>, f64, EllipsometryOptions) -> Result<T, TmmError>,
) -> Result<T, RowError> {
    let side = if measured(op) {
        assert_front(context, op)?;
        context.coating(false)
    } else {
        context.scored_side()
    };
    let nm = op.lambda_start;
    let mut layers: Vec<_> = side
        .layers
        .into_iter()
        .map(|(material, thickness_nm)| Layer {
            index: material.nk(nm).complex(),
            thickness_nm,
        })
        .collect();
    if side.back {
        layers.reverse();
    }
    let stack = Stack {
        incident: side.incident.nk(nm).complex(),
        substrate: side.substrate.nk(nm).complex(),
        layers: &layers,
    };
    let options = EllipsometryOptions {
        angle_deg: op.aoi_deg,
        delta_convention: row_convention(op).into(),
    };
    solve(&stack, nm, options).map_err(|error| RowError::Optics(error.to_string()))
}

pub(crate) fn ellipsometric_value(
    context: &Context,
    op: &Operand,
    which: EllipsometricQuantity,
) -> Result<f64, RowError> {
    let angles = at_point(context, op, ellipsometry)?;
    Ok(match which {
        EllipsometricQuantity::Psi => angles.psi_deg,
        EllipsometricQuantity::Delta => angles.delta_deg,
        EllipsometricQuantity::TanPsi => angles.psi_deg.to_radians().tan(),
        EllipsometricQuantity::CosDelta => angles.delta_deg.to_radians().cos(),
    })
}

/// Slopes in design order. Undefined reflection phases decline the analytic
/// step, so the solver can difference the same residuals.
pub(crate) fn ellipsometric_slopes(
    context: &Context,
    op: &Operand,
    which: EllipsometricQuantity,
) -> Result<Option<Vec<f64>>, RowError> {
    let point = at_point(context, op, ellipsometry_jacobian)?;
    if !point.delta_deg.is_finite() {
        return Ok(None);
    }
    let to_radians = std::f64::consts::PI / 180.0;
    let (mut slopes, scale) = match which {
        EllipsometricQuantity::Psi => (point.d_psi_dd, 1.0),
        EllipsometricQuantity::Delta => (point.d_delta_dd, 1.0),
        EllipsometricQuantity::TanPsi => {
            let tan = point.psi_deg.to_radians().tan();
            (point.d_psi_dd, (1.0 + tan * tan) * to_radians)
        }
        EllipsometricQuantity::CosDelta => (
            point.d_delta_dd,
            -point.delta_deg.to_radians().sin() * to_radians,
        ),
    };
    if slopes.iter().any(|d| !d.is_finite()) {
        return Ok(None);
    }
    slopes.iter_mut().for_each(|d| *d *= scale);
    if context.surface_mode() == "back_only" {
        if measured(op) {
            slopes.clear();
        } else {
            slopes.reverse();
        }
    }
    slopes.resize(context.thicknesses_nm().len(), 0.0);
    Ok(Some(slopes))
}
