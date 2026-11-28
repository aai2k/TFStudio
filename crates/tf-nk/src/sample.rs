//! The optical model a characterized film is measured through.
//!
//! A witness is one film on one face of a substrate thick enough to be incoherent, and a
//! spectrophotometer sees the substrate's back face as well; fitting against a coating on a
//! semi-infinite substrate instead moves the transmittance by several percent and puts that
//! error into k. So photometry is evaluated through the whole slab (Macleod, Thin-Film Optical
//! Filters, 5th ed., the incoherent combination of two surfaces, Eq. 2.165 and the flows of
//! Eq. 2.168), and ellipsometry through the coated surface alone, rear-face light excluded.
//!
//! A value that cannot be computed (an index that is not finite) is NaN, and NaN is carried
//! through every sum, so the step that asked for it rejects it.

use crate::numeric::{max, min};
use num_complex::Complex64;
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;
use std::sync::atomic::{AtomicBool, Ordering};
use tmmcore::{Layer, Polarization as Pol, Stack, coefficients};

/// What a measured curve holds: T and R as fractions, Psi and Delta in degrees.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Quantity {
    T,
    R,
    #[serde(rename = "PSI")]
    Psi,
    #[serde(rename = "DEL")]
    Del,
}

impl Quantity {
    pub fn name(self) -> &'static str {
        match self {
            Quantity::T => "T",
            Quantity::R => "R",
            Quantity::Psi => "PSI",
            Quantity::Del => "DEL",
        }
    }

    pub(crate) fn is_angular(self) -> bool {
        matches!(self, Quantity::Psi | Quantity::Del)
    }

    pub(crate) fn is_photometric(self) -> bool {
        !self.is_angular()
    }
}

/// The polarization a curve was measured in; anything but s or p is the mean of the two.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Polarization {
    S,
    P,
    #[default]
    #[serde(other)]
    Avg,
}

/// How much of the sample a measurement saw: the film, the substrate and its own back face
/// (`slab`), or the film on a semi-infinite substrate (`coating`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Geometry {
    Coating,
    #[default]
    #[serde(other)]
    Slab,
}

/// The conditions one channel was measured under, with the media's indices at its wavelengths.
#[derive(Clone, Debug)]
pub(crate) struct Conditions {
    pub lambdas: Vec<f64>,
    pub incident: Vec<Complex64>,
    pub substrate: Vec<Complex64>,
    pub exit: Vec<Complex64>,
    pub substrate_thickness_mm: f64,
    pub geometry: Geometry,
    /// Angle of incidence, degrees.
    pub aoi: f64,
    pub pol: Polarization,
    /// Delta in the sign an instrument writes, `360 - Delta`.
    pub azzam: bool,
}

impl Conditions {
    /// The same conditions at the wavelengths of `positions`.
    pub fn subset(&self, positions: &[usize]) -> Conditions {
        let pick = |values: &[Complex64]| positions.iter().map(|&p| values[p]).collect();
        Conditions {
            lambdas: positions.iter().map(|&p| self.lambdas[p]).collect(),
            incident: pick(&self.incident),
            substrate: pick(&self.substrate),
            exit: pick(&self.exit),
            ..self.clone()
        }
    }

    fn same_group(&self, other: &Conditions) -> bool {
        self.geometry == other.geometry
            && self.aoi.to_bits() == other.aoi.to_bits()
            && self.pol == other.pol
            && self.azzam == other.azzam
    }
}

/// A measured channel on the grid every channel shares.
#[derive(Clone, Debug)]
pub(crate) struct SolveChannel {
    pub quantity: Quantity,
    pub values: Vec<f64>,
    pub conditions: Conditions,
}

/// The signed angular difference for Delta, wrapped into `[-180, 180)`, and the ordinary
/// difference for everything else.
pub fn channel_difference(quantity: Quantity, left: f64, right: f64) -> f64 {
    if quantity != Quantity::Del {
        return left - right;
    }
    ((left - right + 540.0) % 360.0) - 180.0
}

/// The substrate's ray at its one wavelength: the angle the passes from inside it start at,
/// its cosine, and the bulk transmittance of one pass.
#[derive(Clone, Copy, Debug)]
struct Ray {
    angle_deg: f64,
    bulk: f64,
}

/// The ray is held just below grazing, `sin(89.92 degrees)`, so that `cos(theta)` stays
/// positive past the critical angle and the passes saturate at total reflection.
const SIN_SUB_MAX: f64 = 0.999_999;

fn substrate_ray(
    n0: Complex64,
    ns: Complex64,
    sin_theta0: f64,
    thickness_mm: f64,
    lambda: f64,
) -> Ray {
    let sin_sub = if ns.re > 0.0 {
        min(SIN_SUB_MAX, n0.re * sin_theta0 / ns.re)
    } else {
        0.0
    };
    let cos_sub = (1.0 - sin_sub * sin_sub).sqrt();
    // Bulk transmittance of one pass, exp(-4 pi k d / (lambda cos theta)), d in mm.
    let bulk = if ns.im > 0.0 && cos_sub > 0.0 {
        (-4.0 * PI * ns.im * thickness_mm * 1e6 / (lambda * cos_sub)).exp()
    } else {
        1.0
    };
    Ray {
        angle_deg: sin_sub.asin() * 180.0 / PI,
        bulk,
    }
}

/// R, T and A of one pass.
#[derive(Clone, Copy, Debug)]
struct Rta {
    r: f64,
    t: f64,
    a: f64,
}

const UNDEFINED: Rta = Rta {
    r: f64::NAN,
    t: f64::NAN,
    a: f64::NAN,
};

/// The whole plate from its three passes and the bulk transmittance P, beams adding in
/// irradiance: `T = T_f P T_b / (1 - R_f' R_b P^2)`, `R = R_f + T_f T_f' P^2 R_b / (1 - R_f'
/// R_b P^2)`, `A = 1 - R - T`.
fn combine(forward: Rta, reverse: Rta, back: Rta, bulk: f64) -> Rta {
    let p2 = bulk * bulk;
    let denominator = 1.0 - reverse.r * back.r * p2;
    if denominator <= 1e-15 {
        return Rta {
            r: 1.0,
            t: 0.0,
            a: 0.0,
        };
    }
    let t = max(0.0, forward.t * bulk * back.t / denominator);
    let r = max(
        0.0,
        forward.r + forward.t * reverse.t * p2 * back.r / denominator,
    );
    Rta {
        r,
        t,
        a: max(0.0, 1.0 - r - t),
    }
}

/// Both polarizations of one coherent pass; NaN where the stack cannot be evaluated.
fn pass(
    lambda: f64,
    angle_deg: f64,
    incident: Complex64,
    substrate: Complex64,
    layers: &[Layer],
) -> [(Rta, Complex64); 2] {
    let stack = Stack {
        incident,
        substrate,
        layers,
    };
    [Pol::S, Pol::P].map(|pol| match coefficients(lambda, angle_deg, pol, &stack) {
        Ok(c) => (
            Rta {
                r: c.rta.reflectance,
                t: c.rta.transmittance,
                a: c.rta.absorptance,
            },
            c.reflection,
        ),
        Err(_) => (UNDEFINED, Complex64::new(f64::NAN, f64::NAN)),
    })
}

fn polarized(pol: Polarization, s: Rta, p: Rta) -> Rta {
    match pol {
        Polarization::S => s,
        Polarization::P => p,
        Polarization::Avg => Rta {
            r: (s.r + p.r) / 2.0,
            t: (s.t + p.t) / 2.0,
            a: (s.a + p.a) / 2.0,
        },
    }
}

/// Psi and Delta, degrees, of the reflection amplitudes `r_s` and `r_p`, with Delta as `arg r_p
/// - arg r_s + 180` (Macleod 5th ed., Eq. 16.2, the p admittance `n / cos(theta)`), wrapped into
/// `[0, 360)`.
fn ellipsometric_angles(r_s: Complex64, r_p: Complex64) -> (f64, f64) {
    let (abs_s, abs_p) = (r_s.norm_sqr().sqrt(), r_p.norm_sqr().sqrt());
    if !abs_s.is_finite() || !abs_p.is_finite() {
        return (f64::NAN, f64::NAN);
    }
    let psi = abs_p.atan2(abs_s);
    let delta = (r_p.im.atan2(r_p.re) - r_s.im.atan2(r_s.re)) * 180.0 / PI + 180.0;
    (psi * 180.0 / PI, ((delta % 360.0) + 360.0) % 360.0)
}

/// What one group of channels sharing their conditions needs computed once.
struct Group {
    conditions: Conditions,
    members: Vec<(usize, Quantity)>,
    photometric: bool,
    angular: bool,
    /// For a slab: the substrate's ray and the bare back face at each wavelength.
    rays: Vec<Ray>,
    back: Vec<[Rta; 2]>,
}

/// Evaluates every measured channel of a sample for a film. A reflectance and a transmittance
/// taken under the same conditions come out of one spectrum, so channels are grouped by their
/// conditions.
///
/// Once `stop` is set every value is NaN, which no step accepts: a run that is stopped falls
/// through to its end without more transfer-matrix work.
pub(crate) struct SampleEvaluator<'a> {
    groups: Vec<Group>,
    count: usize,
    points: usize,
    stop: Option<&'a AtomicBool>,
}

impl<'a> SampleEvaluator<'a> {
    pub fn new(channels: &[SolveChannel], stop: Option<&'a AtomicBool>) -> SampleEvaluator<'a> {
        let mut groups: Vec<Group> = Vec::new();
        for (index, channel) in channels.iter().enumerate() {
            let at = groups
                .iter()
                .position(|group| group.conditions.same_group(&channel.conditions));
            let group = match at {
                Some(at) => &mut groups[at],
                None => {
                    groups.push(Group::new(channel.conditions.clone()));
                    groups.last_mut().expect("just pushed")
                }
            };
            group.members.push((index, channel.quantity));
            group.photometric |= channel.quantity.is_photometric();
            group.angular |= channel.quantity.is_angular();
        }
        SampleEvaluator {
            groups,
            count: channels.len(),
            points: channels.first().map_or(0, |c| c.conditions.lambdas.len()),
            stop,
        }
    }

    pub fn stopped(&self) -> bool {
        self.stop.is_some_and(|flag| flag.load(Ordering::Relaxed))
    }

    /// Every channel's values for a film of index `film` (aligned to the channels' wavelengths)
    /// and thickness `thickness_nm`, in the order of the channels.
    pub fn evaluate(&self, film: &[Complex64], thickness_nm: f64) -> Vec<Vec<f64>> {
        let mut output = vec![Vec::new(); self.count];
        if self.stopped() {
            return vec![vec![f64::NAN; self.points]; self.count];
        }
        for group in &self.groups {
            let spectrum = group
                .photometric
                .then(|| group.film_spectrum(film, thickness_nm));
            let ellipsometry = group
                .angular
                .then(|| group.film_ellipsometry(film, thickness_nm));
            for &(index, quantity) in &group.members {
                output[index] = match (quantity, &spectrum, &ellipsometry) {
                    (Quantity::Psi, _, Some((psi, _))) => psi.clone(),
                    (Quantity::Del, _, Some((_, delta))) => delta.clone(),
                    (Quantity::T, Some(rta), _) => rta.iter().map(|v| v.t).collect(),
                    (Quantity::R, Some(rta), _) => rta.iter().map(|v| v.r).collect(),
                    _ => Vec::new(),
                };
            }
        }
        output
    }
}

impl Group {
    fn new(conditions: Conditions) -> Group {
        let (mut rays, mut back) = (Vec::new(), Vec::new());
        if conditions.geometry == Geometry::Slab {
            let sin_theta0 = (conditions.aoi * PI / 180.0).sin();
            for (i, &lambda) in conditions.lambdas.iter().enumerate() {
                let ray = substrate_ray(
                    conditions.incident[i],
                    conditions.substrate[i],
                    sin_theta0,
                    conditions.substrate_thickness_mm,
                    lambda,
                );
                let [s, p] = pass(
                    lambda,
                    ray.angle_deg,
                    conditions.substrate[i],
                    conditions.exit[i],
                    &[],
                );
                rays.push(ray);
                back.push([s.0, p.0]);
            }
        }
        Group {
            conditions,
            members: Vec::new(),
            photometric: false,
            angular: false,
            rays,
            back,
        }
    }

    /// R, T and A of the sample in the group's polarization, the coated face toward the beam.
    fn film_spectrum(&self, film: &[Complex64], thickness_nm: f64) -> Vec<Rta> {
        let c = &self.conditions;
        c.lambdas
            .iter()
            .enumerate()
            .map(|(i, &lambda)| {
                let layer = [Layer {
                    index: film[i],
                    thickness_nm,
                }];
                let [s, p] = pass(lambda, c.aoi, c.incident[i], c.substrate[i], &layer);
                if c.geometry == Geometry::Coating {
                    return polarized(c.pol, s.0, p.0);
                }
                let [rs, rp] = pass(
                    lambda,
                    self.rays[i].angle_deg,
                    c.substrate[i],
                    c.incident[i],
                    &layer,
                );
                let [bs, bp] = self.back[i];
                let bulk = self.rays[i].bulk;
                polarized(
                    c.pol,
                    combine(s.0, rs.0, bs, bulk),
                    combine(p.0, rp.0, bp, bulk),
                )
            })
            .collect()
    }

    /// Psi and Delta of the coated surface, Delta in the convention the measurement is in.
    fn film_ellipsometry(&self, film: &[Complex64], thickness_nm: f64) -> (Vec<f64>, Vec<f64>) {
        let c = &self.conditions;
        let mut psi = Vec::with_capacity(c.lambdas.len());
        let mut delta = Vec::with_capacity(c.lambdas.len());
        for (i, &lambda) in c.lambdas.iter().enumerate() {
            let layer = [Layer {
                index: film[i],
                thickness_nm,
            }];
            let [s, p] = pass(lambda, c.aoi, c.incident[i], c.substrate[i], &layer);
            let (angle, phase) = ellipsometric_angles(s.1, p.1);
            psi.push(angle);
            delta.push(if c.azzam {
                (((360.0 - phase) % 360.0) + 360.0) % 360.0
            } else {
                phase
            });
        }
        (psi, delta)
    }
}

/// A film with one n and one k at every wavelength.
pub(crate) fn constant_film(points: usize, n: f64, k: f64) -> Vec<Complex64> {
    vec![Complex64::new(n, k); points]
}

/// A film whose n and k are given at each wavelength of the grid.
pub(crate) fn gridded_film(n: &[f64], k: &[f64]) -> Vec<Complex64> {
    n.iter()
        .zip(k)
        .map(|(n, k)| Complex64::new(*n, *k))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conditions(geometry: Geometry, aoi: f64) -> Conditions {
        let lambdas = vec![500.0, 600.0];
        Conditions {
            incident: vec![Complex64::new(1.0, 0.0); 2],
            substrate: vec![Complex64::new(1.5, 0.0); 2],
            exit: vec![Complex64::new(1.0, 0.0); 2],
            lambdas,
            substrate_thickness_mm: 1.0,
            geometry,
            aoi,
            pol: Polarization::Avg,
            azzam: true,
        }
    }

    #[test]
    fn a_bare_plate_sums_its_two_faces() {
        let channel = |quantity| SolveChannel {
            quantity,
            values: vec![0.0; 2],
            conditions: conditions(Geometry::Slab, 0.0),
        };
        let evaluator = SampleEvaluator::new(&[channel(Quantity::T), channel(Quantity::R)], None);
        let out = evaluator.evaluate(&constant_film(2, 1.0, 0.0), 0.0);
        // Glass of index 1.5 in air: R = 0.04 a face, the plate T = 0.96 / 1.04.
        assert!((out[0][0] - 0.96 / 1.04).abs() < 1e-15, "{out:?}");
        assert!((out[1][1] - 0.08 / 1.04).abs() < 1e-15);
    }

    #[test]
    fn a_film_index_that_is_not_a_number_gives_nan_and_a_stop_gives_nan_everywhere() {
        let channel = SolveChannel {
            quantity: Quantity::T,
            values: vec![0.0; 2],
            conditions: conditions(Geometry::Coating, 0.0),
        };
        let evaluator = SampleEvaluator::new(std::slice::from_ref(&channel), None);
        let film = vec![Complex64::new(f64::NAN, 0.0), Complex64::new(2.0, 0.0)];
        let out = evaluator.evaluate(&film, 100.0);
        assert!(out[0][0].is_nan() && out[0][1].is_finite());
        let stop = AtomicBool::new(true);
        let stopped = SampleEvaluator::new(&[channel], Some(&stop));
        assert!(stopped.evaluate(&film, 100.0)[0].iter().all(|v| v.is_nan()));
    }

    #[test]
    fn delta_differences_wrap_and_conventions_conjugate() {
        assert_eq!(channel_difference(Quantity::Del, 359.0, 1.0), -2.0);
        assert_eq!(channel_difference(Quantity::T, 0.5, 0.25), 0.25);
        let (psi, delta) = ellipsometric_angles(Complex64::new(0.5, 0.0), Complex64::new(0.5, 0.0));
        assert!((psi - 45.0).abs() < 1e-12 && (delta - 180.0).abs() < 1e-12);
    }
}
