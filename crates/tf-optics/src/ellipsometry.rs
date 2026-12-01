//! The ellipsometric angles Psi and Delta of one coating of a design, against wavelength
//! at one angle of incidence or against the angle at one wavelength.
//!
//! # Definition
//!
//! Reflection ellipsometry measures the ratio of the p and s amplitude reflection
//! coefficients, `rho = r_p / r_s = tan(Psi) exp(i Delta)` (Macleod, Thin-Film Optical
//! Filters 5th ed., "Measurement of the Optical Properties": `epsilon = tan(psi)
//! exp[i(Delta +- pi)] = rho_p / rho_s`; Eq. 16.2, p. 609: `Delta = phi_p - phi_s +- 180
//! degrees`, "completely consistent with the definition used in ellipsometry").
//!
//! `r_p` and `r_s` here are those of `tmmcore`, whose p admittance is Macleod's, `n /
//! cos(theta)`, so its `r_p` differs from the Fresnel `r_p` by an overall sign: that is
//! the `+-180` degrees of Eq. 16.2. Delta is therefore `arg(r_p) - arg(r_s) + 180
//! degrees`, wrapped into `[0, 360)`. The inputs are in the time convention `exp(-i w t)`
//! with `n + ik`, so this Delta is the conjugate of what an instrument writes, which uses
//! `exp(+i w t)`: an instrument's file carries `360 - Delta`, the Azzam-Bashara sign.
//! [`DeltaConvention`] says which is wanted. Psi is a magnitude ratio and is the same in
//! both.
//!
//! A bare dielectric gives Delta of 180 degrees below Brewster's angle and 0 above it,
//! with Psi zero at Brewster's. Those two are fixed points of the conjugation and cannot
//! pin its sign; a bare absorbing surface can.

use crate::error::OpticsError;
use num_complex::Complex64;
use std::borrow::Cow;
use tf_design::Design;
use tf_materials::Material;
use tmmcore::{Layer, Polarization, Stack, coefficients};

/// Which coating.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EllipsometrySide {
    /// From the incident medium through the front layers onto the substrate.
    Front,
    /// From the exit medium through the back layers, taken in the reverse of the order the
    /// design lists them, onto the substrate.
    Back,
}

/// The sign of Delta.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeltaConvention {
    /// What an instrument writes, `360 - Delta`: the Azzam-Bashara sign.
    Azzam,
    /// Delta as `arg(r_p) - arg(r_s) + 180` degrees gives it from this workspace's
    /// reflection coefficients.
    Reversed,
}

/// Psi and Delta along a sweep, in degrees: Psi in `[0, 90]` and Delta in `[0, 360)`.
/// Delta is NaN where either reflection amplitude vanishes. Psi is NaN where both vanish.
#[derive(Clone, Debug, PartialEq)]
pub struct Ellipsometry {
    pub psi_deg: Vec<f64>,
    pub delta_deg: Vec<f64>,
}

/// Psi and Delta, in degrees, from the reflection coefficients of s and of p light, with
/// Delta as `Reversed` gives it. When one amplitude vanishes, Psi is 0 or 90 degrees
/// and Delta is undefined. When both vanish, both angles are undefined.
pub fn psi_delta(r_s: Complex64, r_p: Complex64) -> (f64, f64) {
    let (s, p) = (r_s.norm(), r_p.norm());
    if !s.is_finite() || !p.is_finite() || (s == 0.0 && p == 0.0) {
        return (f64::NAN, f64::NAN);
    }
    let psi = p.atan2(s).to_degrees();
    if s == 0.0 || p == 0.0 {
        return (psi, f64::NAN);
    }
    let delta = (r_p.im.atan2(r_p.re) - r_s.im.atan2(r_s.re)).to_degrees() + 180.0;
    (psi, wrap_degrees(delta))
}

/// Unwrap Delta in ordered, finite (wavelength, degrees) samples before resampling.
pub fn unwrap_delta_degrees(points: &mut [(f64, f64)]) {
    let Some(first) = points.first() else {
        return;
    };
    let mut previous = first.1;
    for (_, angle) in &mut points[1..] {
        let mut step = (*angle - previous) % 360.0;
        if step > 180.0 {
            step -= 360.0;
        }
        if step < -180.0 {
            step += 360.0;
        }
        *angle = previous + step;
        previous = *angle;
    }
}

/// An angle in degrees brought into `[0, 360)`.
fn wrap_degrees(angle: f64) -> f64 {
    ((angle % 360.0) + 360.0) % 360.0
}

impl DeltaConvention {
    /// `delta_deg`, as [`psi_delta`] gives it, in this convention.
    pub fn apply(self, delta_deg: f64) -> f64 {
        match self {
            DeltaConvention::Reversed => delta_deg,
            DeltaConvention::Azzam => wrap_degrees(360.0 - delta_deg),
        }
    }
}

/// The media and layers of one side of a design, each material resolved once.
struct Side {
    incident: Cow<'static, Material>,
    substrate: Cow<'static, Material>,
    layers: Vec<(Cow<'static, Material>, f64)>,
}

impl Side {
    /// A material of the design that does not resolve is an error.
    fn new(design: &Design, side: EllipsometrySide) -> Result<Side, OpticsError> {
        let (listed, incident_id) = match side {
            EllipsometrySide::Front => (
                design.front_layers.iter().collect::<Vec<_>>(),
                design.incident_medium(),
            ),
            EllipsometrySide::Back => (
                design.back_layers.iter().rev().collect::<Vec<_>>(),
                design.exit_medium(),
            ),
        };
        let mut layers = Vec::new();
        for layer in listed.into_iter().filter(|l| l.is_present()) {
            let id = layer.material.as_deref().unwrap_or_default();
            layers.push((design.material(id)?, layer.thickness_nm()));
        }
        Ok(Side {
            incident: design.material(incident_id)?,
            substrate: design.material(&design.substrate.material)?,
            layers,
        })
    }

    /// Psi and Delta at one wavelength and angle, with Delta as `Reversed` gives it.
    fn angles_at(&self, wavelength_nm: f64, angle_deg: f64) -> Result<(f64, f64), OpticsError> {
        let incident = self.incident.nk(wavelength_nm).complex();
        let substrate = self.substrate.nk(wavelength_nm).complex();
        let stack_layers: Vec<Layer> = self
            .layers
            .iter()
            .map(|(material, thickness_nm)| Layer {
                index: material.nk(wavelength_nm).complex(),
                thickness_nm: *thickness_nm,
            })
            .collect();
        let stack = Stack {
            incident,
            substrate,
            layers: &stack_layers,
        };
        let r_s = coefficients(wavelength_nm, angle_deg, Polarization::S, &stack)?.reflection;
        let r_p = coefficients(wavelength_nm, angle_deg, Polarization::P, &stack)?.reflection;
        Ok(psi_delta(r_s, r_p))
    }
}

/// The highest angle of incidence the angular sweep reaches, in degrees.
pub const MAX_SWEEP_ANGLE_DEG: f64 = 89.5;

/// The angles the angular sweep runs through for the range and step typed: from the lower
/// of `start_deg` and `end_deg` by `step_deg` up to the higher, which is held to 89.5
/// degrees, each rounded to a thousandth of a degree. The step is at least 0.05 degrees
/// and no more than the range, which is 1 degree where start and end are one.
pub fn angle_sweep(start_deg: f64, end_deg: f64, step_deg: f64) -> Vec<f64> {
    let span = (end_deg - start_deg).abs();
    let step = step_deg.min(if span == 0.0 { 1.0 } else { span }).max(0.05);
    let first = start_deg.min(end_deg);
    let last = start_deg.max(end_deg).min(MAX_SWEEP_ANGLE_DEG);
    let mut angles = Vec::new();
    let mut angle = first;
    while angle <= last + 1e-9 {
        angles.push((angle * 1000.0 + 0.5).floor() / 1000.0);
        angle += step;
    }
    angles
}

fn collect(
    points: impl Iterator<Item = Result<(f64, f64), OpticsError>>,
    convention: DeltaConvention,
) -> Result<Ellipsometry, OpticsError> {
    let (mut psi_deg, mut delta_deg) = (Vec::new(), Vec::new());
    for point in points {
        let (psi, delta) = point?;
        psi_deg.push(psi);
        delta_deg.push(convention.apply(delta));
    }
    Ok(Ellipsometry { psi_deg, delta_deg })
}

/// Psi and Delta of one coating of `design` at each wavelength of `wavelengths_nm` and at
/// the angle `angle_deg` (in the medium the light comes from). A coating with no layer is
/// the bare substrate.
///
/// A material of the design that does not resolve is an error, and so is one with no
/// real, positive index at a wavelength, as for a spectrum.
pub fn ellipsometry_spectrum(
    design: &Design,
    side: EllipsometrySide,
    wavelengths_nm: &[f64],
    angle_deg: f64,
    convention: DeltaConvention,
) -> Result<Ellipsometry, OpticsError> {
    let side = Side::new(design, side)?;
    collect(
        wavelengths_nm
            .iter()
            .map(|&wavelength| side.angles_at(wavelength, angle_deg)),
        convention,
    )
}

/// Psi and Delta of one coating of `design` at each angle of `angles_deg` and at the
/// wavelength `wavelength_nm`. Errors as [`ellipsometry_spectrum`].
pub fn ellipsometry_angles(
    design: &Design,
    side: EllipsometrySide,
    wavelength_nm: f64,
    angles_deg: &[f64],
    convention: DeltaConvention,
) -> Result<Ellipsometry, OpticsError> {
    let side = Side::new(design, side)?;
    collect(
        angles_deg
            .iter()
            .map(|&angle| side.angles_at(wavelength_nm, angle)),
        convention,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::Layer as DesignLayer;

    fn bare() -> Design {
        // A bare BK7 plate in air.
        Design::new("bare")
    }

    #[test]
    fn a_bare_dielectric_has_delta_180_below_brewster_and_0_above_it() {
        let design = bare();
        let brewster = design
            .material(&design.substrate.material)
            .unwrap()
            .nk(550.0)
            .n
            .atan()
            .to_degrees();
        let angles = [
            30.0,
            45.0,
            brewster - 5.0,
            brewster,
            brewster + 5.0,
            70.0,
            80.0,
        ];
        let result = ellipsometry_angles(
            &design,
            EllipsometrySide::Front,
            550.0,
            &angles,
            DeltaConvention::Reversed,
        )
        .unwrap();
        // The library's BK7 has an absorption index of about 1e-8, which moves Delta off the
        // fixed points by about a millionth of a degree.
        for (angle, delta) in angles[..3].iter().zip(&result.delta_deg) {
            assert!((delta - 180.0).abs() < 1e-5, "{angle}: {delta}");
        }
        for (angle, delta) in angles[4..].iter().zip(&result.delta_deg[4..]) {
            assert!(
                delta.abs() < 1e-5 || (delta - 360.0).abs() < 1e-5,
                "{angle}: {delta}"
            );
        }
        // Psi falls to zero at Brewster's angle and rises on either side.
        assert!(result.psi_deg[3] < 1e-3, "{}", result.psi_deg[3]);
        assert!(result.psi_deg[3] < result.psi_deg[2] && result.psi_deg[3] < result.psi_deg[4]);
    }

    /// Psi and Delta of a bare surface from the Fresnel coefficients with the time factor
    /// `exp(-i w t)`, `rho = r_p / r_s`, which share nothing with the kernel but the index.
    fn fresnel(n0: Complex64, n1: Complex64, angle_deg: f64) -> (f64, f64) {
        let theta0 = angle_deg.to_radians();
        let c0 = Complex64::new(theta0.cos(), 0.0);
        let sin1 = n0 * theta0.sin() / n1;
        let c1 = (Complex64::new(1.0, 0.0) - sin1 * sin1).sqrt();
        let r_s = (n0 * c0 - n1 * c1) / (n0 * c0 + n1 * c1);
        let r_p = (n1 * c0 - n0 * c1) / (n1 * c0 + n0 * c1);
        let rho = r_p / r_s;
        (
            rho.norm().atan().to_degrees(),
            wrap_degrees(rho.im.atan2(rho.re).to_degrees()),
        )
    }

    #[test]
    fn a_bare_surface_follows_the_fresnel_ratio_and_an_absorbing_one_pins_the_sign_of_delta() {
        let air = Complex64::new(1.0, 0.0);
        for (material, wavelength) in [
            ("builtin:BK7", 550.0),
            ("builtin:Si", 633.0),
            ("builtin:Au", 633.0),
        ] {
            let mut design = bare();
            design.substrate.material = material.to_string();
            let n1 = design.material(material).unwrap().nk(wavelength).complex();
            let angles = [20.0, 45.0, 65.0, 75.0, 85.0];
            let got = ellipsometry_angles(
                &design,
                EllipsometrySide::Front,
                wavelength,
                &angles,
                DeltaConvention::Reversed,
            )
            .unwrap();
            for (i, angle) in angles.iter().enumerate() {
                let (psi, delta) = fresnel(air, n1, *angle);
                assert!(
                    (got.psi_deg[i] - psi).abs() < 1e-9,
                    "{material} {angle}: Psi {} against {psi}",
                    got.psi_deg[i]
                );
                let turn = (got.delta_deg[i] - delta).abs() % 360.0;
                assert!(
                    turn.min(360.0 - turn) < 1e-9,
                    "{material} {angle}: Delta {} against {delta}",
                    got.delta_deg[i]
                );
            }
        }
        // Gold is absorbing: its Delta is not at a fixed point of the conjugation, so the
        // two conventions differ there.
        let mut gold = bare();
        gold.substrate.material = "builtin:Au".to_string();
        let a = ellipsometry_angles(
            &gold,
            EllipsometrySide::Front,
            633.0,
            &[70.0],
            DeltaConvention::Reversed,
        )
        .unwrap();
        let b = ellipsometry_angles(
            &gold,
            EllipsometrySide::Front,
            633.0,
            &[70.0],
            DeltaConvention::Azzam,
        )
        .unwrap();
        assert!((a.delta_deg[0] - b.delta_deg[0]).abs() > 1.0);
    }

    #[test]
    fn the_two_conventions_are_each_others_conjugates() {
        let design = bare();
        let angles = [20.0, 45.0, 70.0, 85.0];
        let reversed = ellipsometry_angles(
            &design,
            EllipsometrySide::Front,
            550.0,
            &angles,
            DeltaConvention::Reversed,
        )
        .unwrap();
        let azzam = ellipsometry_angles(
            &design,
            EllipsometrySide::Front,
            550.0,
            &angles,
            DeltaConvention::Azzam,
        )
        .unwrap();
        assert_eq!(reversed.psi_deg, azzam.psi_deg);
        for (r, a) in reversed.delta_deg.iter().zip(&azzam.delta_deg) {
            assert!(
                ((r + a) % 360.0).abs() < 1e-9 || ((r + a) % 360.0 - 360.0).abs() < 1e-9,
                "{r} {a}"
            );
        }
        assert_eq!(DeltaConvention::Azzam.apply(0.0), 0.0);
        assert_eq!(DeltaConvention::Azzam.apply(90.0), 270.0);
        assert_eq!(DeltaConvention::Reversed.apply(90.0), 90.0);
    }

    #[test]
    fn the_sweep_runs_up_the_range_whichever_way_it_is_given_and_stops_at_89_5() {
        assert_eq!(angle_sweep(40.0, 50.0, 5.0), vec![40.0, 45.0, 50.0]);
        assert_eq!(angle_sweep(50.0, 40.0, 5.0), vec![40.0, 45.0, 50.0]);
        // A step wider than the range is the range.
        assert_eq!(angle_sweep(40.0, 85.0, 100.0), vec![40.0, 85.0]);
        // No range is one angle.
        assert_eq!(angle_sweep(60.0, 60.0, 5.0), vec![60.0]);
        // The end is held to 89.5 degrees and the step to at least 0.05.
        let angles = angle_sweep(80.0, 120.0, 4.0);
        assert_eq!(angles, vec![80.0, 84.0, 88.0]);
        assert_eq!(angle_sweep(0.0, 1.0, 0.0).len(), 21);
        // Angles come out on the thousandth of a degree, free of the sum's residue.
        assert_eq!(angle_sweep(0.0, 0.3, 0.1), vec![0.0, 0.1, 0.2, 0.3]);
    }

    #[test]
    fn a_single_zero_amplitude_gives_psi_at_its_limit() {
        let zero = Complex64::new(0.0, 0.0);
        let reflected = Complex64::new(0.1, 0.0);
        let (psi, delta) = psi_delta(zero, reflected);
        assert_eq!(psi, 90.0);
        assert!(delta.is_nan());
        let (psi, delta) = psi_delta(reflected, zero);
        assert_eq!(psi, 0.0);
        assert!(delta.is_nan());
        let (psi, delta) = psi_delta(zero, zero);
        assert!(psi.is_nan() && delta.is_nan());
    }

    #[test]
    fn psi_is_the_arctangent_of_the_amplitude_ratio_and_delta_is_wrapped() {
        let (psi, delta) = psi_delta(Complex64::new(0.5, 0.0), Complex64::new(0.5, 0.0));
        assert!((psi - 45.0).abs() < 1e-12);
        // Equal phases give 180 degrees, as the +180 puts the Macleod p sign right.
        assert!((delta - 180.0).abs() < 1e-12);
        let (_, wrapped) = psi_delta(Complex64::new(-1.0, 0.0), Complex64::new(1.0, 0.0));
        assert!((0.0..360.0).contains(&wrapped));
    }

    #[test]
    fn a_coating_changes_the_angles_and_the_back_is_read_from_the_exit_medium() {
        let mut design = bare();
        design.front_layers = vec![DesignLayer::new("builtin:SiO2", 120.0)];
        design.back_layers = vec![DesignLayer::new("builtin:MgF2", 99.0)];
        let wavelengths = [450.0, 550.0, 650.0];
        let bare_result = ellipsometry_spectrum(
            &bare(),
            EllipsometrySide::Front,
            &wavelengths,
            65.0,
            DeltaConvention::Reversed,
        )
        .unwrap();
        let front = ellipsometry_spectrum(
            &design,
            EllipsometrySide::Front,
            &wavelengths,
            65.0,
            DeltaConvention::Reversed,
        )
        .unwrap();
        let back = ellipsometry_spectrum(
            &design,
            EllipsometrySide::Back,
            &wavelengths,
            65.0,
            DeltaConvention::Reversed,
        )
        .unwrap();
        assert_ne!(front.psi_deg, bare_result.psi_deg);
        assert_ne!(back.psi_deg, front.psi_deg);
        assert_eq!(front.psi_deg.len(), 3);
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_an_error() {
        let mut design = bare();
        design.front_layers = vec![DesignLayer::new("user:Gone", 50.0)];
        let error = ellipsometry_angles(
            &design,
            EllipsometrySide::Front,
            550.0,
            &[60.0],
            DeltaConvention::Reversed,
        )
        .unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }
}
