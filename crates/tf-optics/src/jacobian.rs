//! Derivatives of R, T and A of a design's coatings with respect to the layer thicknesses, at
//! one wavelength, angle of incidence and polarization.
//!
//! One coated face is `tmmcore`'s exact Jacobian (Sullivan and Dobrowolski, Appl. Opt. 35, 5484
//! (1996)). The whole part combines three of them the way [`crate::spectrum`] combines the
//! spectra of three passes (see `total.rs`): with
//!
//! ```text
//! D = 1 - R_f' R_b P^2
//! T = T_f P T_b / D                    R = R_f + T_f T_f' P^2 R_b / D
//! ```
//!
//! (Macleod, Thin-Film Optical Filters 5th ed., Section 2.6, incoherent reflection at two or
//! more surfaces) the quotient rule gives the derivative of each pass's R and T in the
//! thickness of a layer of the front coating (seen by the forward pass and, in reverse order,
//! by the pass from inside the substrate) or of the back coating. A is `1 - R - T`.

use crate::error::OpticsError;
use crate::mode::EvalMode;
use crate::total::{substrate_pass, substrate_ray};
use num_complex::Complex64;
use tmmcore::{Jacobian, Layer, Polarization, Stack, thickness_jacobian};

/// The indices of a design at one wavelength, and its two coatings with the thickness of
/// each layer.
#[derive(Clone, Copy, Debug)]
pub struct PointStacks<'a> {
    pub incident: Complex64,
    pub substrate: Complex64,
    pub exit: Complex64,
    /// The front coating, listed from the incident medium to the substrate.
    pub front: &'a [Layer],
    /// The back coating, listed from the substrate to the exit medium.
    pub back: &'a [Layer],
    /// The substrate's thickness in mm, which its bulk absorption counts.
    pub substrate_thickness_mm: f64,
}

/// The derivative of R, T and A in the thickness of each layer of one coating, per nm, in the
/// order the coating is listed.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Derivatives {
    pub d_reflectance: Vec<f64>,
    pub d_transmittance: Vec<f64>,
    pub d_absorptance: Vec<f64>,
}

/// R, T and A of what [`EvalMode`] evaluates, and their derivatives in the thickness of every
/// layer of the coatings it contains: the front coating for `Front`, the back coating for
/// `Back`, both for `Total`. The coating a mode leaves out has no derivatives.
#[derive(Clone, Debug, PartialEq)]
pub struct ThicknessJacobian {
    pub reflectance: f64,
    pub transmittance: f64,
    pub absorptance: f64,
    pub front: Derivatives,
    pub back: Derivatives,
}

/// One pass as the combination reads it.
fn derivatives_of(j: &Jacobian) -> Derivatives {
    Derivatives {
        d_reflectance: j.d_reflectance.clone(),
        d_transmittance: j.d_transmittance.clone(),
        d_absorptance: j.d_absorptance.clone(),
    }
}

fn reversed(layers: &[Layer]) -> Vec<Layer> {
    layers.iter().rev().copied().collect()
}

/// R, T and A and their derivatives in every layer thickness, for one polarization.
///
/// - `Front`: the incident medium, the front coating and the substrate as the exit medium.
/// - `Back`: light from the exit medium through the back coating, taken in the order light
///   meets it, into the substrate. The derivatives come back in the order the coating is
///   listed.
/// - `Total`: the three passes of the part with the incoherent substrate, as the spectrum
///   [`crate::spectrum`] combines them. A layer of no thickness has a derivative, a layer of
///   negative or unknown thickness none (`tmmcore`'s rule). Where no light leaves the plate
///   the part is a mirror (R = 1) and every derivative is 0.
pub fn thickness_jacobian_at(
    mode: EvalMode,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
    stacks: &PointStacks<'_>,
) -> Result<ThicknessJacobian, OpticsError> {
    let jacobian = |angle_deg, incident, substrate, layers: &[Layer]| {
        thickness_jacobian(
            wavelength_nm,
            angle_deg,
            polarization,
            &Stack {
                incident,
                substrate,
                layers,
            },
        )
    };
    match mode {
        EvalMode::Front => {
            let j = jacobian(angle_deg, stacks.incident, stacks.substrate, stacks.front)?;
            Ok(ThicknessJacobian {
                reflectance: j.rta.reflectance,
                transmittance: j.rta.transmittance,
                absorptance: j.rta.absorptance,
                front: derivatives_of(&j),
                back: Derivatives::default(),
            })
        }
        EvalMode::Back => {
            let layers = reversed(stacks.back);
            let j = jacobian(angle_deg, stacks.exit, stacks.substrate, &layers)?;
            let mut back = derivatives_of(&j);
            back.d_reflectance.reverse();
            back.d_transmittance.reverse();
            back.d_absorptance.reverse();
            Ok(ThicknessJacobian {
                reflectance: j.rta.reflectance,
                transmittance: j.rta.transmittance,
                absorptance: j.rta.absorptance,
                front: Derivatives::default(),
                back,
            })
        }
        EvalMode::Total => {
            let ray = substrate_ray(
                stacks.incident.re,
                stacks.substrate.re,
                angle_deg.to_radians().sin(),
            );
            let forward = jacobian(angle_deg, stacks.incident, stacks.substrate, stacks.front)?;
            let reverse = jacobian(
                ray.angle_deg,
                stacks.substrate,
                stacks.incident,
                &reversed(stacks.front),
            )?;
            let back = jacobian(ray.angle_deg, stacks.substrate, stacks.exit, stacks.back)?;
            let bulk = substrate_pass(
                stacks.substrate.im,
                stacks.substrate_thickness_mm,
                wavelength_nm,
                ray.cos_theta,
            );
            Ok(combine(&forward, &reverse, &back, bulk))
        }
    }
}

/// The part's R, T and A and their derivatives from its three passes and the bulk
/// transmittance `P` of the substrate.
fn combine(
    forward: &Jacobian,
    reverse: &Jacobian,
    back: &Jacobian,
    bulk: f64,
) -> ThicknessJacobian {
    let p2 = bulk * bulk;
    let (rf, tf) = (forward.rta.reflectance, forward.rta.transmittance);
    let (rfp, tfp) = (reverse.rta.reflectance, reverse.rta.transmittance);
    let (rb, tb) = (back.rta.reflectance, back.rta.transmittance);
    let denominator = 1.0 - rfp * rb * p2;
    let n_front = forward.d_reflectance.len();
    let n_back = back.d_reflectance.len();
    if denominator <= 1e-15 {
        return ThicknessJacobian {
            reflectance: 1.0,
            transmittance: 0.0,
            absorptance: 0.0,
            front: zero_derivatives(n_front),
            back: zero_derivatives(n_back),
        };
    }
    let inverse_square = 1.0 / (denominator * denominator);
    let reflectance = rf + (tf * tfp * p2 * rb) / denominator;
    let transmittance = (tf * bulk * tb) / denominator;

    let mut front = Derivatives::default();
    for i in 0..n_front {
        let (d_rf, d_tf) = (forward.d_reflectance[i], forward.d_transmittance[i]);
        // Layer i of the front coating is layer n - 1 - i of the pass from inside.
        let (d_rfp, d_tfp) = (
            reverse.d_reflectance[n_front - 1 - i],
            reverse.d_transmittance[n_front - 1 - i],
        );
        let d_t = (bulk * tb) * inverse_square * (denominator * d_tf + tf * p2 * rb * d_rfp);
        let d_r = d_rf
            + (p2 * rb)
                * inverse_square
                * (denominator * (d_tf * tfp + tf * d_tfp) + tf * tfp * p2 * rb * d_rfp);
        push(&mut front, d_r, d_t);
    }
    let mut rear = Derivatives::default();
    for i in 0..n_back {
        let (d_rb, d_tb) = (back.d_reflectance[i], back.d_transmittance[i]);
        let d_t = (bulk * tf) * inverse_square * (denominator * d_tb + tb * p2 * rfp * d_rb);
        let d_r = (tf * tfp * p2) * inverse_square * d_rb;
        push(&mut rear, d_r, d_t);
    }
    ThicknessJacobian {
        reflectance,
        transmittance,
        absorptance: (1.0 - reflectance - transmittance).max(0.0),
        front,
        back: rear,
    }
}

fn push(into: &mut Derivatives, d_reflectance: f64, d_transmittance: f64) {
    into.d_reflectance.push(d_reflectance);
    into.d_transmittance.push(d_transmittance);
    into.d_absorptance.push(-(d_reflectance + d_transmittance));
}

fn zero_derivatives(n: usize) -> Derivatives {
    Derivatives {
        d_reflectance: vec![0.0; n],
        d_transmittance: vec![0.0; n],
        d_absorptance: vec![0.0; n],
    }
}
