//! The phase rows: the phase, group delay, GDD and TOD of the coating's reflection or
//! transmission at one wavelength, the difference of the p and s phases, and the RMS
//! deviation of a delay from its target across a band; with their thickness derivatives.
//!
//! A row scores the coating on its own, the back one on a back-only design and the front one
//! otherwise, on the semi-infinite substrate (`tmmcore`'s phase kernel, in its conventions: the
//! phase is Macleod's, the negative of `atan2(Im, Re)`; delays are in fs, fs^2 and fs^3). A
//! material that has no derivatives of third order at the wavelength, a coefficient that is
//! exactly zero, and a wavelength outside the data of a material make the row an error: a
//! target is not looked at, it sets what the optimizer moves the design towards, so a value
//! the data does not support cannot be scored.

use crate::context::Context;
use crate::error::RowError;
use crate::operand::{Operand, PhaseQuantity, PhaseRow, Pol};
use crate::sampling::{band_quadrature_weights, operand_sample_lambdas};
use tf_materials::Material;
use tf_optics::index_jet;
use tmmcore::{
    JetLayer, JetStack, Phase, PhaseDerivatives, Polarization, phase_dispersion,
    phase_thickness_jacobian,
};

/// An angle in degrees brought to `[-180, 180)`.
pub(crate) fn normalize_degrees(value: f64) -> f64 {
    ((value + 180.0) % 360.0 + 360.0) % 360.0 - 180.0
}

/// The name a material is reported under in an error.
fn name_of(material: &Material, role: &str) -> String {
    [material.name(), material.id(), role]
        .into_iter()
        .find(|n| !n.is_empty())
        .unwrap_or(role)
        .to_string()
}

/// The stack the phase kernel reads at one wavelength, and the first material of it the
/// wavelength is outside the data of.
fn stack_at(context: &Context, lambda_nm: f64) -> Result<(JetStack, Option<String>), RowError> {
    let side = context.scored_side();
    let ordered: Vec<(&Material, f64)> = if side.back {
        side.layers.iter().rev().copied().collect()
    } else {
        side.layers.clone()
    };
    let present: Vec<(&Material, f64)> = ordered.into_iter().filter(|(_, d)| *d > 0.0).collect();
    let used: Vec<(&Material, &str)> = [
        (side.incident, "Incident medium"),
        (side.substrate, "Substrate"),
    ]
    .into_iter()
    .chain(present.iter().map(|(m, _)| (*m, "Layer")))
    .collect();
    let mut jets = Vec::with_capacity(used.len());
    let mut outside = None;
    for (material, role) in &used {
        let Some(response) = index_jet(material, lambda_nm, None) else {
            return Err(RowError::Optics(format!(
                "{}: third-order material derivatives are unavailable",
                name_of(material, role)
            )));
        };
        if !response.in_range && outside.is_none() {
            outside = Some(name_of(material, role));
        }
        jets.push(response.jet);
    }
    let stack = JetStack {
        incident: jets[0],
        substrate: jets[1],
        layers: present
            .iter()
            .enumerate()
            .map(|(i, (_, d))| JetLayer {
                index: jets[2 + i],
                thickness_nm: *d,
            })
            .collect(),
        incident_sine: None,
    };
    Ok((stack, outside))
}

fn quantity(phase: &Phase, which: PhaseQuantity) -> f64 {
    match which {
        PhaseQuantity::Phase => phase.phase_deg,
        PhaseQuantity::GroupDelay => phase.gd,
        PhaseQuantity::GroupDelayDispersion => phase.gdd,
        PhaseQuantity::ThirdOrder => phase.tod,
    }
}

fn slope_of(derivatives: &PhaseDerivatives, which: PhaseQuantity) -> &[f64] {
    match which {
        PhaseQuantity::Phase => &derivatives.phase_deg,
        PhaseQuantity::GroupDelay => &derivatives.gd,
        PhaseQuantity::GroupDelayDispersion => &derivatives.gdd,
        PhaseQuantity::ThirdOrder => &derivatives.tod,
    }
}

/// A derivative over the layers of the stack, placed on the vector of variables. The kernel was
/// given the present layers, the back coating's reversed; the back variables are in the order
/// the design lists them, so its derivatives are turned back. A variable on the other coating
/// gets zero.
fn place(context: &Context, derivative: &[f64]) -> Vec<f64> {
    let side = context.scored_side();
    let own = side.layers.len();
    let size = context.thicknesses_nm().len();
    let mut out = vec![0.0; size];
    for (index, slot) in out.iter_mut().enumerate().take(own) {
        let source = if side.back { own - 1 - index } else { index };
        *slot = derivative.get(source).copied().unwrap_or(0.0);
    }
    out
}

/// One polarization's value and, where asked, its derivative over the variables.
fn polarized(
    context: &Context,
    row: &PhaseRow,
    aoi_deg: f64,
    lambda_nm: f64,
    polarization: Polarization,
    with_derivative: bool,
) -> Result<(f64, Option<Vec<f64>>), RowError> {
    let (stack, outside) = stack_at(context, lambda_nm)?;
    let optics = |e: tmmcore::TmmError| RowError::Optics(e.to_string());
    let zero = || {
        RowError::Optics(format!(
            "{} amplitude is exactly zero",
            if row.transmission {
                "Transmission"
            } else {
                "Reflection"
            }
        ))
    };
    let (value, derivative) = if with_derivative {
        let result = phase_thickness_jacobian(lambda_nm, aoi_deg, polarization, None, &stack)
            .map_err(optics)?;
        let side = if row.transmission { result.t } else { result.r }.ok_or_else(zero)?;
        (
            quantity(&side.phase, row.quantity),
            Some(place(context, slope_of(&side.derivatives, row.quantity))),
        )
    } else {
        let result =
            phase_dispersion(lambda_nm, aoi_deg, polarization, None, &stack).map_err(optics)?;
        let side = if row.transmission { result.t } else { result.r }.ok_or_else(zero)?;
        (quantity(&side, row.quantity), None)
    };
    if let Some(name) = outside {
        return Err(RowError::Optics(format!(
            "{name}: wavelength is outside the material model range"
        )));
    }
    Ok((value, derivative))
}

/// The row's value at one wavelength and, where asked, its derivative over the variables: the
/// s or the p value, the mean of the two for natural light (the phase of it the mean taken the
/// short way round the circle), or the p phase less the s phase.
pub(crate) fn phase_point(
    context: &Context,
    op: &Operand,
    row: &PhaseRow,
    lambda_nm: f64,
    with_derivative: bool,
) -> Result<(f64, Option<Vec<f64>>), RowError> {
    let one = |polarization| {
        polarized(
            context,
            row,
            op.aoi_deg,
            lambda_nm,
            polarization,
            with_derivative,
        )
    };
    let combine = |s: Option<Vec<f64>>, p: Option<Vec<f64>>, ws: f64, wp: f64| match (s, p) {
        (Some(s), Some(p)) => Some(s.iter().zip(&p).map(|(s, p)| s * ws + p * wp).collect()),
        _ => None,
    };
    if row.difference {
        let (s, ds) = one(Polarization::S)?;
        let (p, dp) = one(Polarization::P)?;
        return Ok((normalize_degrees(p - s), combine(ds, dp, -1.0, 1.0)));
    }
    match op.pol {
        Pol::Average => {
            let (s, ds) = one(Polarization::S)?;
            let (p, dp) = one(Polarization::P)?;
            let value = if row.quantity == PhaseQuantity::Phase {
                normalize_degrees(s + normalize_degrees(p - s) / 2.0)
            } else {
                (s + p) / 2.0
            };
            Ok((value, combine(ds, dp, 0.5, 0.5)))
        }
        Pol::P => one(Polarization::P),
        Pol::S => one(Polarization::S),
    }
}

/// The value of a phase row: at one wavelength, or for a flatness row the RMS deviation of the
/// quantity from the target across the band with the trapezoid weights of its grid.
pub(crate) fn phase_value(
    context: &Context,
    op: &Operand,
    row: PhaseRow,
) -> Result<f64, RowError> {
    if !row.flat {
        return Ok(phase_point(context, op, &row, op.lambda_start, false)?.0);
    }
    let lambdas = operand_sample_lambdas(op);
    let q = band_quadrature_weights(lambdas.len());
    let mut sum_squares = 0.0;
    for (i, &lambda) in lambdas.iter().enumerate() {
        let difference = phase_point(context, op, &row, lambda, false)?.0 - op.target;
        sum_squares += q[i] * difference * difference;
    }
    Ok(if lambdas.is_empty() {
        0.0
    } else {
        sum_squares.sqrt()
    })
}

/// The mean delay a flatness row achieves across its band, in the unit of its target, with the
/// trapezoid weights of its grid. The row's own value is an RMS deviation from the target, which
/// cannot be read against the target level; this is the number that can. None for a row that is
/// not a flatness row, has no samples or cannot be scored.
pub(crate) fn phase_band_level(context: &Context, op: &Operand, row: PhaseRow) -> Option<f64> {
    if !row.flat {
        return None;
    }
    let lambdas = operand_sample_lambdas(op);
    if lambdas.is_empty() {
        return None;
    }
    let q = band_quadrature_weights(lambdas.len());
    let mut sum = 0.0;
    for (i, &lambda) in lambdas.iter().enumerate() {
        sum += q[i] * phase_point(context, op, &row, lambda, false).ok()?.0;
    }
    Some(sum)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_angle_is_brought_to_the_half_open_circle_around_zero() {
        assert_eq!(normalize_degrees(190.0), -170.0);
        assert_eq!(normalize_degrees(-190.0), 170.0);
        assert_eq!(normalize_degrees(180.0), -180.0);
        assert_eq!(normalize_degrees(-180.0), -180.0);
        assert_eq!(normalize_degrees(725.0), 5.0);
        assert!(normalize_degrees(f64::NAN).is_nan());
    }
}
