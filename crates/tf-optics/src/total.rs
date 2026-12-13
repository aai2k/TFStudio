//! Incoherent reflection and transmission of a finite coated plate.

use num_complex::Complex64;
use std::f64::consts::PI;
use tmmcore::{Rta, RtaDerivative};

/// Fraction of intensity surviving one trip through the substrate, at the
/// conserved transverse index q = Re(N0) sin(theta). Macleod, 5th ed.,
/// Eq. 2.86, p. 34, and Byrnes, Eq. 26 (arXiv:1603.02720).
#[derive(Clone, Copy)]
pub struct SubstratePass {
    pub(crate) incident: Complex64,
    pub(crate) angle_deg: f64,
    pub(crate) sine: f64,
    pub(crate) same_n: bool,
    pub bulk: f64,
}

impl SubstratePass {
    pub fn new(
        incident: Complex64,
        substrate: Complex64,
        angle_deg: f64,
        thickness_mm: f64,
        wavelength_nm: f64,
    ) -> Self {
        let incident_n = incident.re;
        let radians = angle_deg * PI / 180.0;
        let q = incident_n * radians.sin();
        let sine = q / substrate.re;
        let bulk = if substrate.im == 0.0 {
            // A lossless evanescent wave carries no normal power in an incoherent plate.
            if incident_n > substrate.re && sine.abs() >= 1.0 {
                0.0
            } else {
                1.0
            }
        } else {
            // For matched real indices, cos(theta) retains the normal component
            // even when the grazing angle's sine has rounded to one.
            let normal_squared = if substrate.re == incident_n {
                (substrate - incident_n) * (substrate + incident_n)
                    + (incident_n * radians.cos()).powi(2)
            } else {
                (substrate - q) * (substrate + q)
            };
            let normal = normal_squared.sqrt();
            (-4.0 * PI * thickness_mm * 1e6 * normal.im / wavelength_nm).exp()
        };
        Self {
            incident,
            angle_deg,
            sine,
            same_n: substrate.re == incident_n,
            bulk,
        }
    }

    /// Sum the two coated faces with this single-pass bulk attenuation.
    pub fn plate(self, forward: Rta, reverse: Rta, back: Rta) -> Plate {
        let round_trip = reverse.reflectance * back.reflectance * self.bulk.powi(2);
        Plate {
            forward,
            reverse,
            back,
            bulk: self.bulk,
            round_trip,
            denominator: 1.0 - round_trip,
            absorbing_entrance: self.incident.im != 0.0,
        }
    }
}

/// The incoherent series for two coated faces. See Macleod, 5th ed., Eqs. 2.165
/// and 2.169, pp. 61-63. For an absorbing entrance medium the net incident flux
/// is A_front + T_front. Light returning through the front has lost coherence
/// with the incident beam (Byrnes, Appendix B.1).
pub struct Plate {
    forward: Rta,
    reverse: Rta,
    back: Rta,
    bulk: f64,
    pub(crate) round_trip: f64,
    denominator: f64,
    absorbing_entrance: bool,
}

impl Plate {
    /// Leading rear-return and transmission terms in Macleod, 5th ed.,
    /// §2.14, pp. 60-61, preceding Eq. 2.165. The rear reflection crosses the substrate twice
    /// and the direct transmission crosses it once (Eq. 2.86, p. 34).
    pub(crate) fn first_paths(&self) -> (f64, f64) {
        if self.bulk == 0.0 || self.forward.transmittance == 0.0 {
            return (0.0, 0.0);
        }
        let rear = self.forward.transmittance
            * self.reverse.transmittance
            * self.bulk.powi(2)
            * self.back.reflectance;
        let direct = self.forward.transmittance * self.bulk * self.back.transmittance;
        (rear, direct)
    }

    pub fn powers(&self) -> Rta {
        let f = self.forward;
        if self.bulk == 0.0 || (self.forward.transmittance == 0.0 && self.denominator <= 0.0) {
            return Rta {
                reflectance: f.reflectance,
                transmittance: 0.0,
                absorptance: f.absorptance + f.transmittance,
            };
        }
        if self.denominator <= 0.0 {
            // A driven round trip with unit or greater gain has no finite intensity sum.
            return Rta {
                reflectance: f64::NAN,
                transmittance: f64::NAN,
                absorptance: f64::NAN,
            };
        }
        let (first_rear, first_direct) = self.first_paths();
        let transmitted = first_direct / self.denominator;
        let returned = first_rear / self.denominator;
        let reflectance = f.reflectance + returned;
        let absorbed = if self.absorbing_entrance {
            f.absorptance + (f.transmittance - transmitted) - returned
        } else {
            1.0 - reflectance - transmitted
        };
        Rta {
            reflectance,
            transmittance: transmitted,
            absorptance: absorbed.max(0.0),
        }
    }

    /// Differentiate the intensity series in a front or back coating thickness.
    pub(crate) fn derivative(
        &self,
        f: RtaDerivative,
        r: RtaDerivative,
        b: RtaDerivative,
    ) -> RtaDerivative {
        if self.bulk == 0.0 || (self.forward.transmittance == 0.0 && self.denominator <= 0.0) {
            return RtaDerivative {
                d_reflectance: f.d_reflectance,
                d_transmittance: 0.0,
                d_absorptance: f.d_absorptance + f.d_transmittance,
            };
        }
        if self.denominator <= 0.0 {
            return RtaDerivative {
                d_reflectance: f64::NAN,
                d_transmittance: f64::NAN,
                d_absorptance: f64::NAN,
            };
        }
        let p = self.bulk;
        let rear = self.back;
        let rev = self.reverse;
        let arriving = self.forward.transmittance * p / self.denominator;
        let d_loop =
            p * p * (r.d_reflectance * rear.reflectance + rev.reflectance * b.d_reflectance);
        let d_arriving = (f.d_transmittance * p + arriving * d_loop) / self.denominator;
        let d_t = d_arriving * rear.transmittance + arriving * b.d_transmittance;
        let d_returned = p
            * (d_arriving * rear.reflectance * rev.transmittance
                + arriving
                    * (b.d_reflectance * rev.transmittance + rear.reflectance * r.d_transmittance));
        let d_reflectance = f.d_reflectance + d_returned;
        let d_absorptance = if self.absorbing_entrance {
            f.d_absorptance + (f.d_transmittance - d_t) - d_returned
        } else {
            -d_reflectance - d_t
        };
        RtaDerivative {
            d_reflectance,
            d_transmittance: d_t,
            d_absorptance,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn glass() -> SubstratePass {
        SubstratePass::new(1.0.into(), 1.5.into(), 0.0, 1.0, 500.0)
    }

    fn face(reflectance: f64) -> Rta {
        Rta {
            reflectance,
            transmittance: 1.0 - reflectance,
            absorptance: 0.0,
        }
    }

    #[test]
    fn a_plate_of_two_uncoated_faces_sums_the_series() {
        let f = face(0.04);
        let t = glass().plate(f, f, f).powers();
        assert!((t.transmittance - 0.96 / 1.04).abs() < 1e-15);
        assert!((t.reflectance - 0.08 / 1.04).abs() < 1e-15);
        assert!(t.absorptance < 1e-15);
    }

    #[test]
    fn bulk_absorption_takes_light_from_both_beams() {
        let f = face(0.04);
        let slab = SubstratePass {
            bulk: 0.9,
            ..glass()
        };
        let t = slab.plate(f, f, f).powers();
        assert!(t.absorptance > 0.05);
        assert!((t.reflectance + t.transmittance + t.absorptance - 1.0).abs() < 1e-15);
    }

    #[test]
    fn a_closed_mirror_reflects_and_a_driven_divergent_series_has_no_sum() {
        let mirror = face(1.0);
        let t = glass().plate(mirror, mirror, mirror).powers();
        assert_eq!(
            (t.reflectance, t.transmittance, t.absorptance),
            (1.0, 0.0, 0.0)
        );
        let divergent = glass().plate(face(0.5), mirror, mirror).powers();
        assert!(
            divergent.reflectance.is_nan()
                && divergent.transmittance.is_nan()
                && divergent.absorptance.is_nan()
        );
    }

    #[test]
    fn a_propagating_internal_ray_preserves_the_exterior_transverse_index() {
        let slab = SubstratePass::new(1.0.into(), 1.5.into(), 30.0, 1.0, 500.0);
        assert!((slab.angle().unwrap() - 19.471_220_634_490_69).abs() < 1e-12);
        assert_eq!(slab.bulk, 1.0);
    }

    #[test]
    fn a_normal_bulk_pass_obeys_beer_lambert() {
        let slab = SubstratePass::new(1.0.into(), Complex64::new(1.5, 1e-6), 0.0, 1.0, 500.0);
        assert!((slab.bulk - (-4.0 * PI / 500.0).exp()).abs() < 1e-15);
    }
}
