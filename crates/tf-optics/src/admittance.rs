//! The admittance loci of one coating of a design: the surface admittance of the
//! stack as it is built up layer by layer from the substrate, one arc per layer.
//! See Macleod, Thin-Film Optical Filters, 5th ed., chapter 3, Admittance Loci.
//!
//! # The layer locus
//!
//! A layer of tilted admittance `eta` and phase thickness `delta` turns the admittance
//! `Y_R` on its far side into `Y(phi) = eta (Y_R cos(phi) - i eta sin(phi)) / (eta
//! cos(phi) - i Y_R sin(phi))` at the phase `phi` into it. This is Macleod's
//! `Y = (Y_R cos(delta) + i eta sin(delta)) / (cos(delta) + i Y_R sin(delta) / eta)` with
//! `+i` replaced by `-i`, the conjugate that goes with this workspace's time factor.
//! The drawn admittance is conjugated back, so a locus runs as Macleod's diagrams show:
//! clockwise for a dielectric film on a lossless substrate. The values this module
//! returns are in that drawn convention.
//!
//! # The reflection plane
//!
//! The same loci can be drawn as `Gamma = (eta_0 - Y) / (eta_0 + Y)`, which stays inside
//! the unit circle whatever the admittances do, with `|Gamma|^2 = R` the squared radius.
//! The two planes are related by a Moebius map.
//!
//! # Sampling
//!
//! A layer entered from a much higher or lower admittance is traversed in a small part
//! of its phase, so points uniform in phase would step over it. With `rho = (Y_R - eta)
//! / (Y_R + eta)` and `Gamma_layer = rho exp(2 i phi)` the arc is sampled by the angle
//! `alpha = 2 phi + arg(rho)` through `tan(alpha / 2) = k tan(psi / 2)`, `k = (1 - |rho|)
//! / (1 + |rho|)`, which spreads the points evenly along the curve. The admittances are
//! still evaluated from the phase this gives, so no value is approximated. Between those
//! seeds a chord is split where the curve leaves it by more than 0.33 percent of its
//! length.

use crate::error::OpticsError;
use num_complex::Complex64;
use std::f64::consts::PI;
use tf_design::Design;
use tmmcore::{Layer, Polarization, Stack, interface_admittances};

/// Seed intervals per arc, and how far the curve may leave a chord before it is split,
/// as a fraction of the chord, and how many times a chord may be split.
const ARC_SEEDS: usize = 24;
const ARC_FLATNESS: f64 = 0.0033;
const ARC_MAX_DEPTH: usize = 10;

/// Which coating.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AdmittanceSide {
    /// From the incident medium through the front layers onto the substrate.
    Front,
    /// From the exit medium through the back layers, taken in the reverse of the order
    /// the design lists them, onto the substrate.
    Back,
}

/// What the loci are drawn as.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LocusPlane {
    /// The admittance `Y`.
    Admittance,
    /// The reflection coefficient `Gamma = (eta_0 - Y) / (eta_0 + Y)`.
    Reflection,
}

/// The polarizations of a request: natural light is the loci of s and of p.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LocusPolarization {
    S,
    P,
    Both,
}

/// The arc of one layer, from the admittance on its substrate side to the one on its
/// outer side, in the plane asked for.
#[derive(Clone, Debug, PartialEq)]
pub struct LocusArc {
    /// The layer among those of positive thickness, counted from the outer medium.
    pub position: usize,
    /// The number the Design Editor gives the layer: 1 is the layer on the substrate.
    pub layer_number: usize,
    pub material_id: String,
    pub re: Vec<f64>,
    pub im: Vec<f64>,
}

/// Where the three points the diagram marks fall in the plane drawn.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LocusMarks {
    /// The admittance of the whole coating, `Y_0`.
    pub front: Complex64,
    /// The incident medium's, `eta_0`.
    pub incident: Complex64,
    /// The substrate's, `eta_s`.
    pub substrate: Complex64,
}

/// The loci of one polarization.
#[derive(Clone, Debug, PartialEq)]
pub struct Locus {
    pub polarization: Polarization,
    pub side: AdmittanceSide,
    pub plane: LocusPlane,
    /// Layers of positive thickness.
    pub layer_count: usize,
    /// The admittance at each interface, `layer_count + 1` values counted from the outer
    /// medium: the whole coating's first, the substrate's last.
    pub interfaces: Vec<Complex64>,
    /// The incident medium's tilted admittance.
    pub incident: Complex64,
    /// The substrate's tilted admittance.
    pub substrate: Complex64,
    pub marks: LocusMarks,
    /// One arc per layer, from the one on the substrate outward.
    pub arcs: Vec<LocusArc>,
}

/// The sign of the imaginary part reversed: the convention the diagram draws in.
fn drawn(z: Complex64) -> Complex64 {
    Complex64::new(z.re, -z.im)
}

/// `a / b` with a zero or NaN denominator replaced by 1e-300, as the diagram's
/// sampler does, so a point on a pole is a very large number and not a NaN.
fn divide(a: Complex64, b: Complex64) -> Complex64 {
    let mut d = b.re * b.re + b.im * b.im;
    if d == 0.0 || d.is_nan() {
        d = 1e-300;
    }
    Complex64::new(
        (a.re * b.re + a.im * b.im) / d,
        (a.im * b.re - a.re * b.im) / d,
    )
}

/// The reflection coefficient `(eta_0 - Y) / (eta_0 + Y)` of the admittance `y` against
/// the incident medium's `incident`: with `y` the admittance of a coating up to some
/// interface, `|Gamma|^2` is the reflectance the coating would have if it stopped there.
pub fn reflection_coefficient(y: Complex64, incident: Complex64) -> Complex64 {
    divide(incident - y, incident + y)
}

fn cos(z: Complex64) -> Complex64 {
    Complex64::new(z.re.cos() * z.im.cosh(), -z.re.sin() * z.im.sinh())
}

fn sin(z: Complex64) -> Complex64 {
    Complex64::new(z.re.sin() * z.im.cosh(), z.re.cos() * z.im.sinh())
}

/// `Y` at the phase `phi` into a layer of admittance `eta` whose far side is at `Y_R`.
fn transfer(rear: Complex64, eta: Complex64, phi: Complex64) -> Complex64 {
    let (c, s) = (cos(phi), sin(phi));
    let minus_i = Complex64::new(0.0, -1.0);
    let numerator = rear * c + minus_i * (eta * s);
    let denominator = eta * c + minus_i * (rear * s);
    eta * divide(numerator, denominator)
}

/// The plane a locus is drawn in.
#[derive(Clone, Copy)]
struct View {
    plane: LocusPlane,
    incident: Complex64,
}

impl View {
    fn point(&self, y: Complex64) -> Complex64 {
        match self.plane {
            LocusPlane::Admittance => y,
            LocusPlane::Reflection => reflection_coefficient(y, self.incident),
        }
    }

    /// Where the plane's map blows up, in the layer's own Gamma plane. A layer matching
    /// the incident medium turns Gamma about the origin at a constant rate: the map has
    /// no finite pole and nothing to undo.
    fn pole(&self, eta: Complex64) -> (f64, f64) {
        match self.plane {
            LocusPlane::Admittance => (1.0, 0.0),
            LocusPlane::Reflection => {
                let denominator = self.incident - eta;
                if denominator.re.hypot(denominator.im) < 1e-12 {
                    return (f64::INFINITY, 0.0);
                }
                let pole = divide(self.incident + eta, denominator);
                (pole.re, pole.im)
            }
        }
    }
}

/// `Math.round` of JavaScript: halves round up.
fn round_half_up(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// The half-angle map applied on a branch-tracked interval, so a locus running past a
/// half turn keeps a single-valued parameter and does not fold back.
fn branch_map(x: f64, half_angle: impl Fn(f64) -> f64) -> f64 {
    let u = x / 2.0;
    let m = round_half_up(u / PI);
    2.0 * (half_angle(u - m * PI) + m * PI)
}

/// The reparametrization of one layer's locus by its image angle.
struct PhaseMap {
    psi0: f64,
    psi1: f64,
    /// `None` for a layer with no real phase thickness, which has no angle to traverse.
    mapped: Option<Mapped>,
}

struct Mapped {
    k: f64,
    alpha0: f64,
    theta: f64,
}

impl PhaseMap {
    fn new(rear: Complex64, eta: Complex64, delta: Complex64, pole: (f64, f64)) -> PhaseMap {
        let theta = 2.0 * delta.re;
        if theta.is_nan() || theta.abs() <= 1e-12 {
            return PhaseMap {
                psi0: 0.0,
                psi1: 1.0,
                mapped: None,
            };
        }
        let rho = divide(rear - eta, rear + eta);
        let pole_abs = pole.0.hypot(pole.1);
        let r = (rho.re.hypot(rho.im) / pole_abs).min(1.0 - 1e-12);
        let k = ((1.0 - r) / (1.0 + r)).max(1e-300);
        let alpha0 = rho.im.atan2(rho.re) - pole.1.atan2(pole.0);
        let psi_of = |alpha: f64| branch_map(alpha, |u| (u.tan() / k).atan());
        PhaseMap {
            psi0: psi_of(alpha0),
            psi1: psi_of(alpha0 + theta),
            mapped: Some(Mapped { k, alpha0, theta }),
        }
    }

    /// The fraction of the layer's phase at the parameter `psi`.
    fn fraction(&self, psi: f64) -> f64 {
        let Some(m) = &self.mapped else {
            return psi;
        };
        if psi == self.psi0 {
            return 0.0;
        }
        if psi == self.psi1 {
            return 1.0;
        }
        (branch_map(psi, |u| (m.k * u.tan()).atan()) - m.alpha0) / m.theta
    }
}

/// How far `p` is from the line through `a` and `b`.
fn deviation(p: Complex64, a: Complex64, b: Complex64) -> f64 {
    let (bx, by) = (b.re - a.re, b.im - a.im);
    let length = bx.hypot(by);
    if length < 1e-12 {
        return (p.re - a.re).hypot(p.im - a.im);
    }
    (bx * (a.im - p.im) - (a.re - p.re) * by).abs() / length
}

/// Splits the chord from `(p0, y0)` to `(p1, y1)` until the curve stays near it, and
/// pushes the end of each piece.
fn refine(
    at: &dyn Fn(f64) -> Complex64,
    (p0, y0): (f64, Complex64),
    (p1, y1): (f64, Complex64),
    depth: usize,
    out: &mut Vec<Complex64>,
) {
    if depth < ARC_MAX_DEPTH {
        let middle = (p0 + p1) / 2.0;
        let ym = at(middle);
        let chord = (y1.re - y0.re).hypot(y1.im - y0.im);
        let off = deviation(ym, y0, y1);
        if off > ARC_FLATNESS * chord && off > 1e-12 {
            refine(at, (p0, y0), (middle, ym), depth + 1, out);
            refine(at, (middle, ym), (p1, y1), depth + 1, out);
            return;
        }
    }
    out.push(y1);
}

/// The points of the locus of one layer of admittance `eta` and phase thickness `delta`
/// whose far side has the admittance `rear`, in the plane `plane` (where `incident` is
/// the incident medium's admittance), in the convention of this crate's kernel, before
/// the imaginary part is reversed for drawing.
pub fn sample_arc(
    rear: Complex64,
    eta: Complex64,
    delta: Complex64,
    plane: LocusPlane,
    incident: Complex64,
) -> Vec<Complex64> {
    let view = View { plane, incident };
    let map = PhaseMap::new(rear, eta, delta, view.pole(eta));
    let at = |psi: f64| {
        let f = map.fraction(psi);
        view.point(transfer(
            rear,
            eta,
            Complex64::new(delta.re * f, delta.im * f),
        ))
    };
    let mut points = Vec::new();
    let mut previous = (map.psi0, at(map.psi0));
    points.push(previous.1);
    for seed in 1..=ARC_SEEDS {
        let psi = if seed == ARC_SEEDS {
            map.psi1
        } else {
            map.psi0 + (map.psi1 - map.psi0) * seed as f64 / ARC_SEEDS as f64
        };
        let y = at(psi);
        refine(&at, previous, (psi, y), 0, &mut points);
        previous = (psi, y);
    }
    points
}

/// The loci of one coating of `design` at `wavelength_nm` and `angle_deg` (in the medium
/// the light comes from), one for each polarization asked for, s before p. `None` where
/// the side lists no layer at all; a side whose layers all have no thickness gives loci
/// with no arcs.
///
/// A material of the design that does not resolve is an error.
pub fn admittance_loci(
    design: &Design,
    side: AdmittanceSide,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: LocusPolarization,
    plane: LocusPlane,
) -> Result<Option<Vec<Locus>>, OpticsError> {
    let listed = match side {
        AdmittanceSide::Front => &design.front_layers,
        AdmittanceSide::Back => &design.back_layers,
    };
    if listed.is_empty() {
        return Ok(None);
    }
    let incident_id = match side {
        AdmittanceSide::Front => design.incident_medium(),
        AdmittanceSide::Back => design.exit_medium(),
    };
    let incident = design.material(incident_id)?.nk(wavelength_nm).complex();
    let substrate = design
        .material(&design.substrate.material)?
        .nk(wavelength_nm)
        .complex();

    // From the outer medium to the substrate; layer 1 is the one on the substrate on
    // both sides, counted before the layers of no thickness are dropped.
    let in_order: Vec<&tf_design::Layer> = match side {
        AdmittanceSide::Front => listed.iter().collect(),
        AdmittanceSide::Back => listed.iter().rev().collect(),
    };
    let count = in_order.len();
    let mut numbers = Vec::new();
    let mut materials = Vec::new();
    let mut stack_layers = Vec::new();
    for (index, layer) in in_order.into_iter().enumerate() {
        if !layer.is_present() {
            continue;
        }
        let id = layer.material.as_deref().unwrap_or("");
        let material = design.material(id)?;
        numbers.push(count - index);
        materials.push(id.to_string());
        stack_layers.push(Layer {
            index: material.nk(wavelength_nm).complex(),
            thickness_nm: layer.thickness_nm(),
        });
    }
    let stack = Stack {
        incident,
        substrate,
        layers: &stack_layers,
    };

    let polarizations = match polarization {
        LocusPolarization::S => vec![Polarization::S],
        LocusPolarization::P => vec![Polarization::P],
        LocusPolarization::Both => vec![Polarization::S, Polarization::P],
    };
    let mut loci = Vec::new();
    for pol in polarizations {
        let found = interface_admittances(wavelength_nm, angle_deg, pol, &stack)?;
        let view = View {
            plane,
            incident: found.incident,
        };
        let n = found.layers.len();
        let arcs = (0..n)
            .rev()
            .map(|k| {
                let layer = &found.layers[k];
                let points = sample_arc(
                    found.interfaces[k + 1],
                    layer.admittance,
                    layer.phase,
                    plane,
                    found.incident,
                );
                LocusArc {
                    position: k,
                    layer_number: numbers[k],
                    material_id: materials[k].clone(),
                    re: points.iter().map(|p| p.re).collect(),
                    im: points.iter().map(|p| -p.im).collect(),
                }
            })
            .collect();
        loci.push(Locus {
            polarization: pol,
            side,
            plane,
            layer_count: n,
            interfaces: found.interfaces.iter().map(|&y| drawn(y)).collect(),
            incident: drawn(found.incident),
            substrate: drawn(found.interfaces[n]),
            marks: LocusMarks {
                front: drawn(view.point(found.interfaces[0])),
                incident: drawn(view.point(found.incident)),
                substrate: drawn(view.point(found.interfaces[n])),
            },
            arcs,
        });
    }
    Ok(Some(loci))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::Layer as DesignLayer;

    const GLASS: Complex64 = Complex64::new(1.52, 0.0);
    const AIR: Complex64 = Complex64::new(1.0, 0.0);

    fn two_layers() -> Design {
        let mut design = Design::new("AR");
        design.front_layers = vec![
            DesignLayer::new("builtin:SiO2", 92.0),
            DesignLayer::new("builtin:TiO2", 55.0),
        ];
        design.back_layers = vec![
            DesignLayer::new("builtin:TiO2", 0.0),
            DesignLayer::new("builtin:MgF2", 99.0),
            DesignLayer::new("builtin:SiO2", 80.0),
        ];
        design
    }

    #[test]
    fn a_quarter_wave_film_on_glass_is_a_semicircle_on_the_real_axis() {
        // Macleod Eq. 3.3: the locus is a circle through the start with its centre on the
        // real axis at (alpha^2 + eta^2) / 2 alpha, here for a lossless substrate alpha.
        let eta = Complex64::new(1.38, 0.0);
        let delta = Complex64::new(PI / 2.0, 0.0);
        let points = sample_arc(GLASS, eta, delta, LocusPlane::Admittance, AIR);
        let centre = (GLASS.re * GLASS.re + eta.re * eta.re) / (2.0 * GLASS.re);
        let radius = (GLASS.re - centre).abs();
        for p in &points {
            let r = (p.re - centre).hypot(p.im);
            assert!(
                (r - radius).abs() < 1e-12,
                "{p}: radius {r} against {radius}"
            );
        }
        let (first, last) = (points[0], points[points.len() - 1]);
        assert!((first - GLASS).norm() < 1e-12);
        // A quarter wave ends at eta^2 / alpha on the real axis.
        assert!((last.re - eta.re * eta.re / GLASS.re).abs() < 1e-12 && last.im.abs() < 1e-12);
        // In this crate's convention the locus runs above the axis; the drawing flips it
        // below, clockwise from the start, as Macleod draws it (Figure 3.1a).
        assert!(points.iter().any(|p| p.im > 0.01));
        assert!(points.iter().all(|p| p.im >= -1e-12));
    }

    #[test]
    fn a_locus_ends_where_the_layers_matrix_says() {
        // The arc of the last layer ends at the whole coating's admittance.
        let design = two_layers();
        let loci = admittance_loci(
            &design,
            AdmittanceSide::Front,
            550.0,
            30.0,
            LocusPolarization::Both,
            LocusPlane::Admittance,
        )
        .unwrap()
        .unwrap();
        assert_eq!(loci.len(), 2);
        assert_eq!(loci[0].polarization, Polarization::S);
        for locus in &loci {
            assert_eq!(locus.layer_count, 2);
            let outer = &locus.arcs[1];
            assert_eq!(outer.position, 0);
            let end = Complex64::new(*outer.re.last().unwrap(), *outer.im.last().unwrap());
            assert!((end - locus.interfaces[0]).norm() < 1e-9 * end.norm().max(1.0));
            let inner = &locus.arcs[0];
            let start = Complex64::new(inner.re[0], inner.im[0]);
            assert!((start - locus.substrate).norm() < 1e-12);
            // Each arc starts where the one before it ended.
            let joined = Complex64::new(outer.re[0], outer.im[0]);
            assert!((joined - locus.interfaces[1]).norm() < 1e-9 * joined.norm().max(1.0));
        }
    }

    #[test]
    fn layers_are_numbered_from_the_substrate_on_both_sides() {
        let design = two_layers();
        let front = admittance_loci(
            &design,
            AdmittanceSide::Front,
            550.0,
            0.0,
            LocusPolarization::S,
            LocusPlane::Admittance,
        )
        .unwrap()
        .unwrap();
        // The listing is incident medium first: the last layer is the one on the substrate.
        assert_eq!(
            front[0]
                .arcs
                .iter()
                .map(|a| a.layer_number)
                .collect::<Vec<_>>(),
            vec![1, 2]
        );
        assert_eq!(front[0].arcs[0].material_id, "builtin:TiO2");
        let back = admittance_loci(
            &design,
            AdmittanceSide::Back,
            550.0,
            0.0,
            LocusPolarization::S,
            LocusPlane::Admittance,
        )
        .unwrap()
        .unwrap();
        // The back layers are listed substrate first, so the stack from the exit medium is
        // the reverse. The first listed has no thickness: it is layer 1, on the substrate,
        // and takes part in the numbering and not in the loci.
        assert_eq!(back[0].layer_count, 2);
        assert_eq!(
            back[0]
                .arcs
                .iter()
                .map(|a| a.layer_number)
                .collect::<Vec<_>>(),
            vec![2, 3]
        );
        assert_eq!(back[0].arcs[0].material_id, "builtin:MgF2");
        assert_eq!(back[0].arcs[1].material_id, "builtin:SiO2");
    }

    #[test]
    fn the_reflection_plane_stays_in_the_unit_circle_for_lossless_layers() {
        let design = two_layers();
        let loci = admittance_loci(
            &design,
            AdmittanceSide::Front,
            550.0,
            0.0,
            LocusPolarization::S,
            LocusPlane::Reflection,
        )
        .unwrap()
        .unwrap();
        for arc in &loci[0].arcs {
            for (re, im) in arc.re.iter().zip(&arc.im) {
                assert!(re.hypot(*im) <= 1.0 + 1e-12, "{re} {im}");
            }
        }
        // |Gamma|^2 at the front is the reflectance of the coating.
        let front = loci[0].marks.front;
        let reflectance = front.norm_sqr();
        let outer = &loci[0].arcs[1];
        let end = Complex64::new(*outer.re.last().unwrap(), *outer.im.last().unwrap());
        assert!((end.norm_sqr() - reflectance).abs() < 1e-12);
        // The incident medium is Gamma = 0.
        assert!(loci[0].marks.incident.norm() < 1e-15);
    }

    #[test]
    fn no_layers_listed_is_no_diagram_and_none_of_positive_thickness_is_no_arc() {
        let mut design = two_layers();
        design.front_layers.clear();
        assert!(
            admittance_loci(
                &design,
                AdmittanceSide::Front,
                550.0,
                0.0,
                LocusPolarization::S,
                LocusPlane::Admittance
            )
            .unwrap()
            .is_none()
        );
        design.front_layers = vec![DesignLayer::new("builtin:SiO2", 0.0)];
        let loci = admittance_loci(
            &design,
            AdmittanceSide::Front,
            550.0,
            0.0,
            LocusPolarization::S,
            LocusPlane::Admittance,
        )
        .unwrap()
        .unwrap();
        assert!(loci[0].arcs.is_empty());
        assert_eq!(loci[0].interfaces, vec![loci[0].substrate]);
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_an_error() {
        let mut design = two_layers();
        design
            .front_layers
            .push(DesignLayer::new("user:Gone", 40.0));
        let error = admittance_loci(
            &design,
            AdmittanceSide::Front,
            550.0,
            0.0,
            LocusPolarization::S,
            LocusPlane::Admittance,
        )
        .unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }

    #[test]
    fn a_layer_with_no_phase_thickness_is_one_point() {
        let points = sample_arc(
            GLASS,
            Complex64::new(2.0, 0.0),
            Complex64::new(0.0, 0.0),
            LocusPlane::Admittance,
            AIR,
        );
        assert!(points.iter().all(|p| (*p - GLASS).norm() < 1e-15));
    }

    #[test]
    fn the_reflection_coefficient_of_the_incident_admittance_is_zero_and_squares_to_the_fresnel_reflectance()
     {
        assert_eq!(reflection_coefficient(AIR, AIR), Complex64::new(0.0, 0.0));
        // A bare glass surface at normal incidence: R = ((1 - n) / (1 + n))^2.
        let r = reflection_coefficient(GLASS, AIR);
        assert!((r.norm_sqr() - (0.52_f64 / 2.52).powi(2)).abs() < 1e-15);
        assert!(r.re < 0.0 && r.im == 0.0);
    }

    #[test]
    fn javascript_rounding_goes_up_at_a_half() {
        assert_eq!(round_half_up(0.5), 1.0);
        assert_eq!(round_half_up(-0.5), 0.0);
        assert_eq!(round_half_up(-1.5), -1.0);
        assert_eq!(round_half_up(2.4), 2.0);
    }
}
