//! The incoherent pieces of the whole part: how a coated front face, the bulk of the
//! substrate and the coated back face combine into what a detector reads.

use std::f64::consts::PI;

/// The substrate's ray is kept just below grazing so that `cos(theta_sub)` stays
/// positive. At or past the critical angle (an incident medium denser than the
/// substrate, as in an immersed or cemented part) the real-angle model would give
/// `theta_sub = 90` degrees, and the p-polarized passes would divide by zero. The
/// passes then saturate at approximately total reflection, the physical limit,
/// instead of giving NaN. `sin(89.92 degrees)`.
const SIN_SUB_MAX: f64 = 0.999999;

/// The ray inside the substrate by Snell's law on the real parts of the indices
/// (the invariant `Re(n0) sin(theta0)` of `tmmcore`'s conventions).
#[derive(Clone, Copy, Debug)]
pub(crate) struct SubstrateRay {
    /// Angle from the normal inside the substrate, in degrees: where the two passes
    /// that start inside the substrate begin.
    pub angle_deg: f64,
    pub cos_theta: f64,
}

/// The ray in a substrate of real index `substrate_n` for light arriving from a
/// medium of real index `incident_n` at `sin_theta0`.
pub(crate) fn substrate_ray(incident_n: f64, substrate_n: f64, sin_theta0: f64) -> SubstrateRay {
    let sin_sub = if substrate_n > 0.0 {
        SIN_SUB_MAX.min(incident_n * sin_theta0 / substrate_n)
    } else {
        0.0
    };
    SubstrateRay {
        angle_deg: sin_sub.asin() * 180.0 / PI,
        cos_theta: (1.0 - sin_sub * sin_sub).sqrt(),
    }
}

/// Transmittance of the substrate's bulk for one pass, `exp(-4 pi k d / (lambda cos
/// theta))`: irradiance falls as `exp(-4 pi k z / lambda)` along the ray (Macleod,
/// Thin-Film Optical Filters 5th ed., Section 2.1.1, Poynting Vector), and the ray
/// crosses a plate of thickness `d` over `d / cos(theta)`. The substrate thickness is
/// in mm and the wavelength in nm. 1 for a substrate with no absorption.
pub(crate) fn substrate_pass(
    k_substrate: f64,
    thickness_mm: f64,
    wavelength_nm: f64,
    cos_theta: f64,
) -> f64 {
    if k_substrate > 0.0 && cos_theta > 0.0 {
        (-4.0 * PI * k_substrate * thickness_mm * 1e6 / (wavelength_nm * cos_theta)).exp()
    } else {
        1.0
    }
}

/// R and T of one pass of one polarization at one wavelength.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Pass {
    pub reflectance: f64,
    pub transmittance: f64,
}

/// R, T and A of the whole part in one polarization.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Total {
    pub reflectance: f64,
    pub transmittance: f64,
    pub absorptance: f64,
}

/// The geometric series of internal reflections in the substrate, summed. The
/// substrate is thick, so the beams add in irradiance and not in amplitude (Macleod
/// 5th ed., incoherent reflection at two or more surfaces, Eq. 2.165 for the
/// transmittance of a transparent plate, with the single-pass transmittance `P` of
/// the plate in each pass as in the flows of Eq. 2.168):
///
/// `T = T_f P T_b / (1 - R_f' R_b P^2)`
/// `R = R_f + T_f T_f' P^2 R_b / (1 - R_f' R_b P^2)`
///
/// with `forward` the front coating light arrives at, `reverse` the same coating seen
/// from inside the substrate, `back` the back coating seen from the substrate and
/// `bulk` the substrate's single-pass transmittance `P`. `A = 1 - R - T`: what the
/// front coating, the substrate and the back coating absorb together, by energy
/// balance over a transparent incident medium. It is not the absorptance of any one
/// coherent pass, which counts the layers of that pass alone, so the passes' own
/// absorptances are not used.
///
/// A denominator that has fallen to nothing (no light leaves the plate) is total
/// reflection.
pub(crate) fn total(forward: Pass, reverse: Pass, back: Pass, bulk: f64) -> Total {
    let p2 = bulk * bulk;
    let denominator = 1.0 - reverse.reflectance * back.reflectance * p2;
    if denominator <= 1e-15 {
        return Total {
            reflectance: 1.0,
            transmittance: 0.0,
            absorptance: 0.0,
        };
    }
    let transmittance = (forward.transmittance * bulk * back.transmittance / denominator).max(0.0);
    let reflectance = (forward.reflectance
        + forward.transmittance * reverse.transmittance * p2 * back.reflectance / denominator)
        .max(0.0);
    Total {
        reflectance,
        transmittance,
        absorptance: (1.0 - reflectance - transmittance).max(0.0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pass(reflectance: f64) -> Pass {
        Pass {
            reflectance,
            transmittance: 1.0 - reflectance,
        }
    }

    #[test]
    fn a_plate_of_two_uncoated_faces_sums_the_series() {
        // Glass of index 1.5 in air at normal incidence: R = 0.04 per face, and the
        // plate has T = (1 - R) / (1 + R) = 0.923077 and R = 2 R / (1 + R) = 0.076923
        // (Macleod Eq. 2.165 with equal faces, and R = 1 - T without absorption).
        let face = pass(0.04);
        let t = total(face, face, face, 1.0);
        assert!((t.transmittance - 0.96 / 1.04).abs() < 1e-15);
        assert!((t.reflectance - 0.08 / 1.04).abs() < 1e-15);
        assert!(t.absorptance < 1e-15);
    }

    #[test]
    fn bulk_absorption_takes_light_from_both_beams() {
        let face = pass(0.04);
        let t = total(face, face, face, 0.9);
        assert!(t.absorptance > 0.05);
        assert!((t.reflectance + t.transmittance + t.absorptance - 1.0).abs() < 1e-15);
    }

    #[test]
    fn no_light_leaving_the_plate_is_total_reflection() {
        let mirror = Pass {
            reflectance: 1.0,
            transmittance: 0.0,
        };
        let t = total(mirror, mirror, mirror, 1.0);
        assert_eq!(
            (t.reflectance, t.transmittance, t.absorptance),
            (1.0, 0.0, 0.0)
        );
    }

    #[test]
    fn the_ray_in_the_substrate_follows_snell_s_law_and_stays_below_grazing() {
        let r = substrate_ray(1.0, 1.5, (30.0_f64).to_radians().sin());
        assert!((r.angle_deg - 19.471_220_634_490_69).abs() < 1e-12);
        assert!((r.cos_theta - (1.0 - (1.0_f64 / 3.0).powi(2)).sqrt()).abs() < 1e-15);
        // Past the critical angle: capped.
        let r = substrate_ray(2.0, 1.0, 1.0);
        assert!((r.angle_deg - SIN_SUB_MAX.asin().to_degrees()).abs() < 1e-12);
        assert!(r.cos_theta > 0.0);
        // No index to refract by.
        assert_eq!(substrate_ray(1.0, f64::NAN, 0.5).angle_deg, 0.0);
    }

    #[test]
    fn the_bulk_pass_is_beer_lambert_along_the_ray() {
        // k = 1e-6, 1 mm at 500 nm, normal: exp(-4 pi 1e-6 1e6 / 500).
        let p = substrate_pass(1e-6, 1.0, 500.0, 1.0);
        assert!((p - (-4.0 * PI * 1e-6 * 1e6 / 500.0).exp()).abs() < 1e-15);
        assert_eq!(substrate_pass(0.0, 1.0, 500.0, 1.0), 1.0);
        assert_eq!(substrate_pass(1e-6, 1.0, 500.0, 0.0), 1.0);
    }
}
