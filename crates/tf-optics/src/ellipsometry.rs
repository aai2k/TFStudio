//! The ellipsometric angles Psi and Delta of one coating of a design, against wavelength
//! at one angle of incidence or against the angle at one wavelength.
//!
//! # Definition
//!
//! Reflection ellipsometry measures the ratio of the p and s amplitude reflection
//! coefficients, `rho = r_p / r_s = tan(Psi) exp(i Delta)` (Macleod, Thin-Film Optical
//! Filters 5th ed., Eq. 14.17, p. 554: `epsilon = tan(psi)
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
use crate::{COATING_BATCH_SAMPLES, with_coating_grid};
use num_complex::Complex64;
use std::collections::{HashMap, hash_map::Entry};
use tf_design::Design;
use tmmcore::{EllipsometryOptions, GridValues};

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

impl From<DeltaConvention> for tmmcore::DeltaConvention {
    fn from(convention: DeltaConvention) -> Self {
        match convention {
            DeltaConvention::Reversed => Self::Reversed,
            DeltaConvention::Azzam => Self::Azzam,
        }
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

fn sweep(
    design: &Design,
    side: EllipsometrySide,
    wavelengths_nm: &[f64],
    angle_deg: GridValues<'_, f64>,
    convention: DeltaConvention,
) -> Result<Ellipsometry, OpticsError> {
    let (listed, incident) = match side {
        EllipsometrySide::Front => (&design.front_layers, design.incident_medium()),
        EllipsometrySide::Back => (&design.back_layers, design.exit_medium()),
    };
    let substrate = design.substrate.material.as_str();
    let mut layers: Vec<_> = listed
        .iter()
        .filter(|layer| layer.is_present())
        .map(|layer| {
            (
                layer.material.as_deref().unwrap_or_default(),
                layer.thickness_nm(),
            )
        })
        .collect();
    if side == EllipsometrySide::Back {
        layers.reverse();
    }
    let mut materials = HashMap::new();
    for id in layers
        .iter()
        .map(|&(id, _)| id)
        .chain([incident, substrate])
    {
        if let Entry::Vacant(slot) = materials.entry(id) {
            slot.insert(design.material(id)?);
        }
    }
    let mut result = Ellipsometry {
        psi_deg: Vec::with_capacity(wavelengths_nm.len()),
        delta_deg: Vec::with_capacity(wavelengths_nm.len()),
    };
    let batch = (COATING_BATCH_SAMPLES / (layers.len() + 2)).max(1);
    for wavelengths in wavelengths_nm.chunks(batch) {
        let start = result.psi_deg.len();
        let options = EllipsometryOptions {
            angle_deg: match angle_deg {
                GridValues::Samples(angles) => {
                    GridValues::Samples(&angles[start..start + wavelengths.len()])
                }
                constant => constant,
            },
            delta_convention: convention.into(),
        };
        let band = with_coating_grid(
            &materials[incident],
            &materials[substrate],
            layers.iter().map(|&(id, d)| (materials[id].as_ref(), d)),
            wavelengths,
            |stack| tmmcore::ellipsometry_spectrum(stack, wavelengths, options),
        )?;
        result.psi_deg.extend(band.psi_deg);
        result.delta_deg.extend(band.delta_deg);
    }
    Ok(result)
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
    sweep(
        design,
        side,
        wavelengths_nm,
        GridValues::Constant(angle_deg),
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
    sweep(
        design,
        side,
        &vec![wavelength_nm; angles_deg.len()],
        GridValues::Samples(angles_deg),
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
    fn a_uniform_medium_has_no_ellipsometric_angles_at_oblique_incidence() {
        let mut design = bare();
        design.incident_medium = Some(design.substrate.material.clone());
        design.front_layers = vec![
            DesignLayer::new("builtin:BK7", 40.0),
            DesignLayer::new("user:Absent", 0.0),
        ];
        design.back_layers = vec![DesignLayer::new("user:Unused", 50.0)];
        let front = EllipsometrySide::Front;
        let convention = DeltaConvention::Reversed;
        let spectral =
            ellipsometry_spectrum(&design, front, &[500.0, 550.0, 600.0], 70.0, convention);
        let angular = ellipsometry_angles(&design, front, 550.0, &[45.0, 60.0, 70.0], convention);
        for sweep in [spectral.unwrap(), angular.unwrap()] {
            for channel in [sweep.psi_deg, sweep.delta_deg] {
                assert_eq!(channel.len(), 3);
                assert!(channel.iter().all(|value| value.is_nan()));
            }
        }
    }

    #[test]
    fn angular_batches_keep_their_own_angles_across_the_boundary() {
        let mut design = bare();
        design.front_layers = vec![DesignLayer::new("builtin:Ag", 2.0); 62];
        let mut angles = vec![50.0; COATING_BATCH_SAMPLES / 64];
        angles.extend([61.0, 73.0]);
        let run = |angles: &[f64]| {
            ellipsometry_angles(
                &design,
                EllipsometrySide::Front,
                550.0,
                angles,
                DeltaConvention::Azzam,
            )
            .unwrap()
        };
        let sweep = run(&angles);
        let tail = run(&[61.0, 73.0]);
        assert_eq!(&sweep.psi_deg[angles.len() - 2..], tail.psi_deg);
        assert_eq!(&sweep.delta_deg[angles.len() - 2..], tail.delta_deg);
    }

    #[test]
    fn a_bad_index_on_the_back_is_located_in_incident_order() {
        let file = serde_json::json!({
            "substrate": { "material": "builtin:BK7", "thickness": 1 },
            "materials": { "user:Odd": { "formulaNum": 2, "coefficients": [4.0, 1.0] } }
        });
        let mut design = Design::from_json(&file.to_string()).unwrap();
        design.back_layers = vec![
            DesignLayer::new("user:Odd", 90.0),
            DesignLayer::new("builtin:SiO2", 60.0),
        ];
        let result = ellipsometry_spectrum(
            &design,
            EllipsometrySide::Back,
            &[2000.0, 500.0],
            65.0,
            DeltaConvention::Azzam,
        );
        assert!(matches!(
            result,
            Err(OpticsError::Kernel(tmmcore::TmmError::InvalidIndex(
                tmmcore::Location::Layer(1)
            )))
        ));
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
