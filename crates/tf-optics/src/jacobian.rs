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
//! (Macleod, Thin-Film Optical Filters 5th ed., Section 2.14, pp. 60-63, incoherent reflection at two or
//! more surfaces) the quotient rule gives the derivative of each pass's R and T in the
//! thickness of a layer of the front coating (seen by the forward pass and, in reverse order,
//! by the pass from inside the substrate) or of the back coating. A also carries the
//! derivative of the net flux at the entrance.

use crate::embedded::ZERO;
use crate::error::OpticsError;
use crate::mode::EvalMode;
use crate::total::SubstratePass;
use num_complex::Complex64;
use tmmcore::{Jacobian, Layer, Polarization, RtaDerivative, Stack, thickness_jacobian};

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
///   negative or unknown thickness none (`tmmcore`'s rule).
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
            let slab = SubstratePass::new(
                stacks.incident,
                stacks.substrate,
                angle_deg,
                stacks.substrate_thickness_mm,
                wavelength_nm,
            );
            let forward = jacobian(angle_deg, stacks.incident, stacks.substrate, stacks.front)?;
            let internal = |end, layers: &[Layer]| {
                slab.jacobian(
                    wavelength_nm,
                    polarization,
                    &Stack {
                        incident: stacks.substrate,
                        substrate: end,
                        layers,
                    },
                )
            };
            let reverse = internal(stacks.incident, &reversed(stacks.front))?;
            let back = internal(stacks.exit, stacks.back)?;
            Ok(combine(&forward, &reverse, &back, slab))
        }
    }
}

/// The part's R, T and A and their derivatives from its three passes and the bulk
/// transmittance `P` of the substrate.
fn combine(
    forward: &Jacobian,
    reverse: &Jacobian,
    back: &Jacobian,
    slab: SubstratePass,
) -> ThicknessJacobian {
    let plate = slab.plate(forward.rta, reverse.rta, back.rta);
    let rta = plate.powers();
    let mut front = Derivatives::default();
    let mut rear = Derivatives::default();
    for i in 0..forward.d_reflectance.len() {
        let j = reverse.d_reflectance.len() - 1 - i;
        let f = RtaDerivative {
            d_reflectance: forward.d_reflectance[i],
            d_transmittance: forward.d_transmittance[i],
            d_absorptance: forward.d_absorptance[i],
        };
        let r = RtaDerivative {
            d_reflectance: reverse.d_reflectance[j],
            d_transmittance: reverse.d_transmittance[j],
            ..ZERO
        };
        front.push(plate.derivative(f, r, ZERO));
    }
    for i in 0..back.d_reflectance.len() {
        let b = RtaDerivative {
            d_reflectance: back.d_reflectance[i],
            d_transmittance: back.d_transmittance[i],
            ..ZERO
        };
        rear.push(plate.derivative(ZERO, ZERO, b));
    }
    ThicknessJacobian {
        reflectance: rta.reflectance,
        transmittance: rta.transmittance,
        absorptance: rta.absorptance,
        front,
        back: rear,
    }
}

impl Derivatives {
    fn push(&mut self, d: RtaDerivative) {
        self.d_reflectance.push(d.d_reflectance);
        self.d_transmittance.push(d.d_transmittance);
        self.d_absorptance.push(d.d_absorptance);
    }
}
