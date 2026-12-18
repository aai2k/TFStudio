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

use num_complex::Complex64;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use tf_optics::total::SubstratePass;
use tmmcore::{
    DeltaConvention, EllipsometryOptions, GridValues, Layer, Polarization as Pol, Rta, Stack,
    coefficients, ellipsometry, ellipsometry_spectrum,
};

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

const UNDEFINED: Rta = Rta {
    reflectance: f64::NAN,
    transmittance: f64::NAN,
    absorptance: f64::NAN,
};

fn internal(slab: SubstratePass, lambda: f64, stack: &Stack<'_>) -> [Rta; 2] {
    [Pol::S, Pol::P].map(|pol| slab.surface(lambda, pol, stack).unwrap_or(UNDEFINED))
}

/// Both polarizations of one coherent pass; NaN where the stack cannot be evaluated.
fn pass(lambda: f64, angle_deg: f64, stack: &Stack<'_>) -> [Rta; 2] {
    [Pol::S, Pol::P].map(|pol| {
        coefficients(lambda, angle_deg, pol, stack)
            .map(|c| c.rta)
            .unwrap_or(UNDEFINED)
    })
}

fn polarized(pol: Polarization, s: Rta, p: Rta) -> Rta {
    match pol {
        Polarization::S => s,
        Polarization::P => p,
        Polarization::Avg => Rta {
            reflectance: (s.reflectance + p.reflectance) / 2.0,
            transmittance: (s.transmittance + p.transmittance) / 2.0,
            absorptance: (s.absorptance + p.absorptance) / 2.0,
        },
    }
}

/// What one group of channels sharing their conditions needs computed once.
struct Group {
    conditions: Conditions,
    members: Vec<(usize, Quantity)>,
    photometric: bool,
    angular: bool,
    /// For a slab: the substrate's ray and the bare back face at each wavelength.
    rays: Vec<SubstratePass>,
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
                    (Quantity::T, Some(rta), _) => rta.iter().map(|v| v.transmittance).collect(),
                    (Quantity::R, Some(rta), _) => rta.iter().map(|v| v.reflectance).collect(),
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
            for (i, &lambda) in conditions.lambdas.iter().enumerate() {
                let ray = SubstratePass::new(
                    conditions.incident[i],
                    conditions.substrate[i],
                    conditions.aoi,
                    conditions.substrate_thickness_mm,
                    lambda,
                );
                let [s, p] = internal(
                    ray,
                    lambda,
                    &Stack {
                        incident: conditions.substrate[i],
                        substrate: conditions.exit[i],
                        layers: &[],
                    },
                );
                rays.push(ray);
                back.push([s, p]);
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
                let front = Stack {
                    incident: c.incident[i],
                    substrate: c.substrate[i],
                    layers: &layer,
                };
                let [s, p] = pass(lambda, c.aoi, &front);
                if c.geometry == Geometry::Coating {
                    return polarized(c.pol, s, p);
                }
                let [rs, rp] = internal(
                    self.rays[i],
                    lambda,
                    &Stack {
                        incident: c.substrate[i],
                        substrate: c.incident[i],
                        layers: &layer,
                    },
                );
                let [bs, bp] = self.back[i];
                let slab = self.rays[i];
                polarized(
                    c.pol,
                    slab.plate(s, rs, bs).powers(),
                    slab.plate(p, rp, bp).powers(),
                )
            })
            .collect()
    }

    /// Psi and Delta of the coated surface, Delta in the convention the measurement is in.
    fn film_ellipsometry(&self, film: &[Complex64], thickness_nm: f64) -> (Vec<f64>, Vec<f64>) {
        let c = &self.conditions;
        let delta_convention = if c.azzam {
            DeltaConvention::Azzam
        } else {
            DeltaConvention::Reversed
        };
        // For one film, a full four-wavelength SIMD group pays for the grid allocation.
        if c.lambdas.len() >= 4 {
            let stack = Stack {
                incident: GridValues::Samples(&c.incident),
                substrate: GridValues::Samples(&c.substrate),
                layers: &[Layer {
                    index: GridValues::Samples(film),
                    thickness_nm,
                }],
            };
            let options = EllipsometryOptions {
                angle_deg: GridValues::Constant(c.aoi),
                delta_convention,
            };
            if let Ok(angles) = ellipsometry_spectrum(&stack, &c.lambdas, options) {
                return (angles.psi_deg, angles.delta_deg);
            }
        }
        // A bad index rejects the whole grid. Keep valid neighbours for pointwise inversion.
        let options = EllipsometryOptions {
            angle_deg: c.aoi,
            delta_convention,
        };
        c.lambdas
            .iter()
            .enumerate()
            .map(|(i, &lambda)| {
                let stack = Stack {
                    incident: c.incident[i],
                    substrate: c.substrate[i],
                    layers: &[Layer {
                        index: film[i],
                        thickness_nm,
                    }],
                };
                ellipsometry(&stack, lambda, options)
                    .map(|angles| (angles.psi_deg, angles.delta_deg))
                    .unwrap_or((f64::NAN, f64::NAN))
            })
            .unzip()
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
    fn slab_characterization_uses_the_transmitted_power_above_cutoff() {
        // inc_tmm 0.2.0, 100 nm of film on a 230 nm phase-averaged slab.
        for (pol, expected) in [
            (Polarization::S, 0.009010093863758185),
            (Polarization::P, 0.006627504527852971),
        ] {
            let conditions = Conditions {
                lambdas: vec![550.0],
                incident: vec![Complex64::new(1.65, 0.08)],
                substrate: vec![Complex64::new(1.2, 0.35)],
                exit: vec![Complex64::new(1.55, 0.03)],
                substrate_thickness_mm: 0.00023,
                geometry: Geometry::Slab,
                aoi: 58.0,
                pol,
                azzam: true,
            };
            let channel = SolveChannel {
                quantity: Quantity::T,
                values: vec![expected],
                conditions,
            };
            let evaluator = SampleEvaluator::new(&[channel], None);
            let got = evaluator.evaluate(&[Complex64::new(2.1, 0.02)], 100.0)[0][0];
            assert!((got - expected).abs() < 2e-13, "{got} vs {expected}");
        }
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
    fn a_measured_pair_uses_only_the_coated_face_and_keeps_good_samples() {
        let mut c = conditions(Geometry::Slab, 70.0);
        c.lambdas = vec![410.0, 530.0, 619.0, 680.0, 760.0];
        c.incident = vec![Complex64::new(1.0, 0.0); 5];
        c.substrate = (0..5)
            .map(|i| Complex64::new(1.55 - 0.01 * i as f64, 0.0))
            .collect();
        c.exit = vec![Complex64::new(1.2, 0.0); 5];
        let film = gridded_film(&[2.3, 2.2, 2.15, 2.1, 2.05], &[0.1, 0.02, 0.0, 0.0, 0.0]);
        let pair = |c: &Conditions, film: &[Complex64]| {
            let channels = [Quantity::Psi, Quantity::Del].map(|quantity| SolveChannel {
                quantity,
                conditions: c.clone(),
                values: vec![0.0; c.lambdas.len()],
            });
            SampleEvaluator::new(&channels, None).evaluate(film, 100.0)
        };
        let azzam = pair(&c, &film);
        c.azzam = false;
        let reversed = pair(&c, &film);
        let mut invalid = film.clone();
        invalid[2].re = f64::NAN;
        let partial = pair(&c, &invalid);
        for i in 0..film.len() {
            let mut point = c.subset(&[i]);
            point.geometry = Geometry::Coating;
            let one = pair(&point, &film[i..=i]);
            assert!((azzam[0][i] - reversed[0][i]).abs() < 1e-11);
            assert!(
                channel_difference(Quantity::Del, azzam[1][i], 360.0 - reversed[1][i]).abs()
                    < 1e-11
            );
            for q in 0..2 {
                assert!((one[q][0] - reversed[q][i]).abs() < 1e-11);
                if i == 2 {
                    assert!(partial[q][i].is_nan());
                } else {
                    assert_eq!(partial[q][i], one[q][0]);
                }
            }
        }
    }

    #[test]
    fn delta_differences_wrap() {
        assert_eq!(channel_difference(Quantity::Del, 359.0, 1.0), -2.0);
        assert_eq!(channel_difference(Quantity::T, 0.5, 0.25), 0.25);
    }
}
