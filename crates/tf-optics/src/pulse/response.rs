//! Complex transfer functions of a coating, for pulse propagation.
//!
//! One function per polarization channel. Each takes a vacuum wavelength in nm and returns
//! the complex coefficient of one pass together with its analytic group delay, GDD and TOD,
//! all from the same Taylor-jet evaluation the Group Delay window uses ([`PhaseEvaluator`]).
//! The coefficient is that jet's value, so its phase and the derivatives reported beside it
//! cannot disagree, and no derivative here is taken by stepping in frequency.
//!
//! The coefficient is in the transfer matrix's own `exp(-iwt)` convention. The jet reports
//! Macleod's phase `phi = -arg c`, so `c = |c| exp(-i phi)`, and its group delay is
//! `d(arg c)/dw`: the delay a pulse sees in this convention.
//!
//! Sides:
//!
//! - front: the front layers seen from the incident medium.
//! - back: the back layers seen from the exit medium.
//! - whole: transmission only, the front coating, one transit of the substrate at the
//!   design's thickness and the back coating, as the first pulse to come out of the part.
//!   Light reflected back and forth inside the substrate leaves later, by the substrate's
//!   round trip, and is not part of this pulse.
//!
//! Reflection is r itself, so `|r|^2 = R`. Transmission is t scaled so that the square of its
//! magnitude is the transmittance a spectrum shows: by `sqrt(Re eta_s / Re eta_0)` for one
//! coating, `T = (Re eta_s / Re eta_0) |t|^2` (Macleod, Thin-Film Optical Filters, 5th ed.,
//! Eq. 2.125); and through the whole part by `sqrt(Re eta_e / Re eta_0 P)`, the substrate's
//! admittance cancelling between the two coatings and `P = exp(-4 pi k d / (lambda cos
//! theta_s))` its bulk transmittance per pass. The scaling is real and changes no phase.

use super::band::{Channel, ResponsePoint};
use crate::phase::{Coefficient, PhaseEvaluator, PhaseSide, PolarizationChoice};
use crate::total::{substrate_pass, substrate_ray};
use std::borrow::Cow;
use std::f64::consts::PI;
use tf_design::Design;
use tf_materials::Material;
use tmmcore::{Polarization, Stack, interface_admittances};

/// How the squared magnitude of the coating's own coefficient is scaled to the transmittance a
/// spectrum shows.
enum Scale {
    One,
    /// One coating: the incident medium and the substrate it is on.
    Side {
        incident: Box<Cow<'static, Material>>,
        medium: Box<Cow<'static, Material>>,
    },
    /// The whole part.
    Whole {
        incident: Box<Cow<'static, Material>>,
        substrate: Box<Cow<'static, Material>>,
        exit: Box<Cow<'static, Material>>,
        thickness_mm: f64,
    },
}

fn at_least_zero(value: f64) -> f64 {
    if value > 0.0 || value.is_nan() {
        value
    } else {
        0.0
    }
}

/// Re of the admittance of `medium` over Re of the admittance of `incident` at one
/// wavelength, the same invariant `n0 sin(theta0)` in both.
fn admittance_ratio(
    incident: &Material,
    medium: &Material,
    polarization: Polarization,
    theta_deg: f64,
    wavelength_nm: f64,
) -> f64 {
    let (n0, nm) = (incident.nk(wavelength_nm), medium.nk(wavelength_nm));
    let sin_theta0 = (theta_deg * PI / 180.0).sin();
    // Past the critical angle into a lossless medium the transmitted wave is evanescent and
    // carries no power: Re eta is zero, and only rounding in the complex cosine would make it
    // otherwise.
    if n0.k == 0.0 && nm.k == 0.0 && n0.n * sin_theta0 >= nm.n {
        return 0.0;
    }
    let stack = Stack {
        incident: n0.complex(),
        substrate: nm.complex(),
        layers: &[],
    };
    match interface_admittances(wavelength_nm, theta_deg, polarization, &stack) {
        Ok(admittances) => at_least_zero(admittances.substrate.re) / admittances.incident.re,
        Err(_) => f64::NAN,
    }
}

/// One polarization channel of a design's side, or of the whole part.
pub struct CoatingResponse {
    evaluator: PhaseEvaluator,
    choice: PolarizationChoice,
    polarization: Polarization,
    theta_deg: f64,
    scale: Scale,
}

impl CoatingResponse {
    fn scale_at(&self, wavelength_nm: f64) -> f64 {
        match &self.scale {
            Scale::One => 1.0,
            Scale::Side { incident, medium } => admittance_ratio(
                incident,
                medium,
                self.polarization,
                self.theta_deg,
                wavelength_nm,
            ),
            Scale::Whole {
                incident,
                substrate,
                exit,
                thickness_mm,
            } => {
                let (n0, ns) = (incident.nk(wavelength_nm), substrate.nk(wavelength_nm));
                let sin_theta0 = (self.theta_deg * PI / 180.0).sin();
                // Past the critical angle into the substrate, or out of it into the exit
                // medium, the light is totally reflected; across a substrate millimetres
                // thick nothing tunnels through.
                let invariant = n0.n * sin_theta0;
                if invariant >= ns.n || invariant >= exit.nk(wavelength_nm).n {
                    return 0.0;
                }
                let ray = substrate_ray(n0.n, ns.n, sin_theta0);
                admittance_ratio(
                    incident,
                    exit,
                    self.polarization,
                    self.theta_deg,
                    wavelength_nm,
                ) * substrate_pass(ns.k, *thickness_mm, wavelength_nm, ray.cos_theta)
            }
        }
    }
}

impl Channel for CoatingResponse {
    fn at(&self, wavelength_nm: f64) -> ResponsePoint {
        let point = self.evaluator.evaluate(wavelength_nm, self.choice);
        let values = match point.values {
            Ok(values) => values,
            Err(reason) => return ResponsePoint::none(Some(reason)),
        };
        let magnitude = (values.magnitude_squared * self.scale_at(wavelength_nm)).sqrt();
        ResponsePoint {
            valid: true,
            re: magnitude * values.phase_rad.cos(),
            im: -magnitude * values.phase_rad.sin(),
            gd_fs: values.gd_fs,
            gdd_fs2: values.gdd_fs2,
            tod_fs3: values.tod_fs3,
            reason: None,
        }
    }
}

/// The polarization of a response: one channel for s or p, two for the average.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ResponsePolarization {
    S,
    P,
    Average,
}

impl ResponsePolarization {
    /// `s`, `p` or `avg`.
    pub fn from_name(name: &str) -> Option<ResponsePolarization> {
        match name {
            "s" => Some(ResponsePolarization::S),
            "p" => Some(ResponsePolarization::P),
            "avg" => Some(ResponsePolarization::Average),
            _ => None,
        }
    }
}

/// What a response is asked for.
#[derive(Clone, Copy, Debug)]
pub struct ResponseOptions {
    pub side: PhaseSide,
    /// The coefficient of a front or back side; the whole part is transmission.
    pub target: Coefficient,
    pub polarization: ResponsePolarization,
    /// The angle of incidence in the incident medium, degrees.
    pub theta_deg: f64,
}

/// The channels of the side `options` name: one for s or p, two for the average.
pub fn coating_responses(
    design: &Design,
    options: ResponseOptions,
) -> Result<Vec<CoatingResponse>, String> {
    let target = if options.side == PhaseSide::Whole {
        Coefficient::Transmission
    } else {
        options.target
    };
    let channels: &[(PolarizationChoice, Polarization)] = match options.polarization {
        ResponsePolarization::Average => &[
            (PolarizationChoice::S, Polarization::S),
            (PolarizationChoice::P, Polarization::P),
        ],
        ResponsePolarization::P => &[(PolarizationChoice::P, Polarization::P)],
        ResponsePolarization::S => &[(PolarizationChoice::S, Polarization::S)],
    };
    let resolve = |id: &str| design.material(id).map_err(|error| error.to_string());
    channels
        .iter()
        .map(|&(choice, polarization)| {
            let evaluator = PhaseEvaluator::new(design, options.side, target, options.theta_deg)
                .map_err(|error| error.to_string())?;
            let scale = match (options.side, target) {
                (PhaseSide::Whole, _) => Scale::Whole {
                    incident: Box::new(resolve(design.incident_medium())?),
                    substrate: Box::new(resolve(&design.substrate.material)?),
                    exit: Box::new(resolve(design.exit_medium())?),
                    thickness_mm: design.substrate_thickness_mm(),
                },
                (side, Coefficient::Transmission) => Scale::Side {
                    incident: Box::new(resolve(if side == PhaseSide::Back {
                        design.exit_medium()
                    } else {
                        design.incident_medium()
                    })?),
                    medium: Box::new(resolve(&design.substrate.material)?),
                },
                _ => Scale::One,
            };
            Ok(CoatingResponse {
                evaluator,
                choice,
                polarization,
                theta_deg: options.theta_deg,
                scale,
            })
        })
        .collect()
}
