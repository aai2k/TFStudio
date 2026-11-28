//! Step 6: the coat that matches the embedded filter to its real incident medium.
//!
//! Steps 1 to 5 design the filter with the incident index equal to the substrate's. In air the
//! front surface reflects and the passband drops. At lambda0 the finished filter presents one
//! admittance to the incident medium, so the coat is the two-layer match from the medium to that
//! admittance, solved in closed form with no search over thicknesses, the classic two-root "V coat"
//! (Macleod, Thin-Film Optical Filters, 5th ed., section 4.3). The match is made at the angle the
//! filter is used at, where the admittances split between the two planes (section 9.1) and a layer
//! needs more physical thickness for the same phase.

use crate::error::FilterError;
use crate::materials::{Materials, Tag};
use crate::prototype::{Layer, Role, above};
use crate::target::Pol;
use crate::tilt::{cos_inside, invariant_of};
use num_complex::Complex64;
use std::f64::consts::PI;
use tmmcore::{Polarization, Stack, coefficients};

/// How the incident side is matched.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ArMode {
    None,
    OneLayer,
    VCoat,
}

impl ArMode {
    /// `none`, `1layer`, or anything else for the two-layer coat.
    pub fn parse(name: &str) -> ArMode {
        match name {
            "none" => ArMode::None,
            "1layer" => ArMode::OneLayer,
            _ => ArMode::VCoat,
        }
    }
}

/// A filter with its coat.
#[derive(Clone, Debug, PartialEq)]
pub struct Adjusted {
    /// The filter's layers with the coat, incident side first.
    pub layers: Vec<Layer>,
    /// The coat's own layers.
    pub ar_layers: Vec<Layer>,
    /// The reflectance the coat leaves at lambda0 and the working angle, averaged over both planes
    /// when the polarization is natural light.
    pub residual_r: f64,
}

/// Fold a phase thickness into (0, pi]: delta and delta + pi describe the same layer.
fn wrap_phase(delta: f64) -> f64 {
    let v = delta % PI;
    if v > 1e-12 { v } else { v + PI }
}

/// The tilted admittance of a lossless medium of index `n`, in units of the free-space admittance,
/// for a wave of invariant `kappa` (Macleod section 9.2: `n cos(theta)` for s, `n / cos(theta)` for
/// p). Past critical the p admittance is floored to a finite number so the match reports the
/// reflectance it cannot remove.
fn tilted_eta(n: f64, kappa: f64, p_plane: bool) -> f64 {
    let c = cos_inside(kappa, n);
    if p_plane { n / c.max(1e-12) } else { n * c }
}

/// The input admittance of the embedded filter at lambda0, in units of the free-space admittance,
/// at the angle the invariant gives inside the substrate, in Macleod's convention `n - ik`, the
/// conjugate of the one tmmcore carries: `Y = eta0 (1 - r) / (1 + r)`.
fn filter_admittance(
    layers: &[Layer],
    materials: &Materials,
    lambda0_nm: f64,
    kappa: f64,
    p_plane: bool,
) -> Result<Complex64, FilterError> {
    let ns = materials.substrate(lambda0_nm);
    let angle = (kappa / ns.re.max(1e-12)).min(1.0).asin() * 180.0 / PI;
    let (n_h, n_l) = (materials.h(lambda0_nm), materials.l(lambda0_nm));
    let stack_layers: Vec<tmmcore::Layer> = layers
        .iter()
        .filter(|l| l.d > 0.0)
        .map(|l| tmmcore::Layer {
            index: if l.tag == Tag::H { n_h } else { n_l },
            thickness_nm: l.d,
        })
        .collect();
    let plane = if p_plane {
        Polarization::P
    } else {
        Polarization::S
    };
    let c = coefficients(
        lambda0_nm,
        angle,
        plane,
        &Stack {
            incident: ns,
            substrate: ns,
            layers: &stack_layers,
        },
    )?;
    let y = c.incident_admittance * (Complex64::new(1.0, 0.0) - c.reflection)
        / (Complex64::new(1.0, 0.0) + c.reflection);
    Ok(Complex64::new(y.re, -y.im))
}

/// The admittance seen through a lossless layer of admittance `eta` and phase thickness `delta` on
/// top of `y`.
fn through_layer(eta: f64, delta: f64, y: Complex64) -> Complex64 {
    let (c, s) = (delta.cos(), delta.sin());
    (y * c + Complex64::new(0.0, eta * s))
        / (Complex64::new(c, 0.0) + Complex64::new(0.0, s / eta) * y)
}

/// The reflectance of an assembly of admittance `y` in a medium of admittance `eta0`.
fn reflectance_of(eta0: f64, y: Complex64) -> f64 {
    ((eta0 - y) / (eta0 + y)).norm_sqr()
}

/// The phase thicknesses of the two-layer coating that nulls the reflectance of
/// `inc | eta1 | eta2 | Y` at one wavelength. With `r1, r2, r3` the three interface amplitude
/// coefficients and `x = exp(-2i d1)`, `y = exp(-2i d2)`, the numerator of the multiple-beam
/// reflectance is `r1 + r2 x + r3 x y + r1 r2 r3 y`, so `x = -r1 (1 + r2 r3 y) / (r2 + r3 y)`;
/// `|x| = 1` leaves one real equation in d2 with one solution on each side of `arg r3`. Phase
/// thicknesses come back in (0, pi].
fn solve_two_layer_match(eta0: f64, eta1: f64, eta2: f64, y: Complex64) -> Vec<(f64, f64)> {
    let r1 = (eta0 - eta1) / (eta0 + eta1);
    let r2 = (eta1 - eta2) / (eta1 + eta2);
    let r3 = (Complex64::new(eta2, 0.0) - y) / (Complex64::new(eta2, 0.0) + y);
    let big_r3 = r3.norm();
    if !(r2.abs() > 1e-12 && big_r3 > 1e-12) {
        return Vec::new();
    }
    let (r1sq, r3sq) = (r1 * r1, big_r3 * big_r3);
    let target = (r2 * r2 + r3sq - r1sq - r1sq * r2 * r2 * r3sq) / (2.0 * r2 * (r1sq - 1.0));
    if above(target.abs(), big_r3) || target.is_nan() {
        return Vec::new();
    }
    let phi3 = r3.im.atan2(r3.re);
    let spread = (target / big_r3).acos();
    [phi3 - spread, phi3 + spread]
        .into_iter()
        .map(|theta| {
            let yy = Complex64::new(theta.cos(), -theta.sin());
            let r3y = r3 * yy;
            let x = Complex64::new(-r1 * (1.0 + r2 * r3y.re), -r1 * r2 * r3y.im)
                / Complex64::new(r2 + r3y.re, r3y.im);
            (wrap_phase(-x.im.atan2(x.re) / 2.0), wrap_phase(theta / 2.0))
        })
        .collect()
}

/// The phase thickness of the single layer of admittance `eta` that leaves the least reflectance:
/// R(delta) is a Moebius image of a circle in the admittance plane, so a coarse sweep over the
/// period followed by a local ternary search lands on the global minimum.
fn solve_one_layer_match(eta0: f64, eta: f64, y: Complex64) -> f64 {
    const SWEEP: usize = 360;
    let r_of = |delta: f64| reflectance_of(eta0, through_layer(eta, delta, y));
    let (mut best, mut best_r) = (PI, f64::INFINITY);
    for i in 1..=SWEEP {
        let delta = i as f64 / SWEEP as f64 * PI;
        let r = r_of(delta);
        if r < best_r {
            best_r = r;
            best = delta;
        }
    }
    // delta and delta + pi are the same layer, so the bracket stays inside one period: a minimum at
    // the boundary is the half-wave absentee, the honest answer when neither material can help.
    let eps = PI / (SWEEP as f64 * 1e3);
    let mut lo = eps.max(best - PI / SWEEP as f64);
    let mut hi = PI.min(best + PI / SWEEP as f64);
    for _ in 0..60 {
        let a = lo + (hi - lo) / 3.0;
        let b = hi - (hi - lo) / 3.0;
        if r_of(a) < r_of(b) {
            hi = b;
        } else {
            lo = a;
        }
    }
    (lo + hi) / 2.0
}

/// The physical thickness, nm, of a layer of index `n` whose phase thickness is `delta` at
/// lambda0 and invariant `kappa`; a tilted layer needs more for the same phase
/// (`delta = 2 pi n d cos(theta) / l`, Macleod section 9.2).
fn physical_thickness(delta: f64, n: f64, lambda0_nm: f64, kappa: f64) -> f64 {
    delta * lambda0_nm / (2.0 * PI * n * cos_inside(kappa, n))
}

/// The admittances one plane presents at lambda0: the incident medium, the two coating materials,
/// and the filter underneath.
struct AdmittanceSet {
    eta0: f64,
    eta_h: f64,
    eta_l: f64,
    y: Complex64,
}

impl AdmittanceSet {
    fn eta_of(&self, tag: Tag) -> f64 {
        if tag == Tag::H {
            self.eta_h
        } else {
            self.eta_l
        }
    }
}

/// A coat layer: its material and phase thickness.
#[derive(Clone, Copy)]
struct CoatLayer {
    tag: Tag,
    delta: f64,
}

/// The reflectance a set of coat layers leaves, averaged over the planes being scored.
fn mean_reflectance(sets: &[AdmittanceSet], coat: &[CoatLayer]) -> f64 {
    let mut total = 0.0;
    for set in sets {
        let mut y = set.y;
        for layer in coat.iter().rev() {
            y = through_layer(set.eta_of(layer.tag), layer.delta, y);
        }
        total += reflectance_of(set.eta0, y);
    }
    total / sets.len() as f64
}

/// The coat candidates for a mode, the roots solved once per plane being scored, since a coat that
/// nulls s-reflectance is not the one that nulls p. Layers run incident to substrate.
fn coat_roots(mode: ArMode, sets: &[AdmittanceSet]) -> Vec<Vec<CoatLayer>> {
    let mut out = Vec::new();
    for set in sets {
        if mode == ArMode::OneLayer {
            for tag in [Tag::L, Tag::H] {
                out.push(vec![CoatLayer {
                    tag,
                    delta: solve_one_layer_match(set.eta0, set.eta_of(tag), set.y),
                }]);
            }
            continue;
        }
        for tags in [[Tag::L, Tag::H], [Tag::H, Tag::L]] {
            for (d1, d2) in
                solve_two_layer_match(set.eta0, set.eta_of(tags[0]), set.eta_of(tags[1]), set.y)
            {
                out.push(vec![
                    CoatLayer {
                        tag: tags[0],
                        delta: d1,
                    },
                    CoatLayer {
                        tag: tags[1],
                        delta: d2,
                    },
                ]);
            }
        }
    }
    out
}

/// A coat's layers with the reflectance it leaves.
struct Candidate {
    layers: Vec<Layer>,
    reflectance: f64,
}

/// The coat to deposit: the thinnest that reaches a clean match, else the one that leaves the
/// least reflectance.
fn pick_coat(candidates: Vec<Candidate>) -> Option<Candidate> {
    let total = |c: &Candidate| c.layers.iter().map(|l| l.d).sum::<f64>();
    if candidates.is_empty() {
        return None;
    }
    let matched: Vec<usize> = candidates
        .iter()
        .enumerate()
        .filter(|(_, c)| c.reflectance < 1e-6)
        .map(|(i, _)| i)
        .collect();
    let pick = if matched.is_empty() {
        let mut best = 0;
        for i in 1..candidates.len() {
            if candidates[i].reflectance < candidates[best].reflectance {
                best = i;
            }
        }
        best
    } else {
        let mut best = matched[0];
        for &i in &matched[1..] {
            if total(&candidates[i]) < total(&candidates[best]) {
                best = i;
            }
        }
        best
    };
    candidates.into_iter().nth(pick)
}

/// The coat prepended to the filter. Its inner layer and the outermost filter layer merge into one
/// when they are the same material, which is why the coat adds one layer to an H-terminated filter
/// and two to an L-terminated one.
fn attach_coat(filter_layers: &[Layer], coat: &[Layer]) -> Vec<Layer> {
    let Some(inner) = coat.last() else {
        return filter_layers.to_vec();
    };
    if let Some(outermost) = filter_layers.first().filter(|o| o.tag == inner.tag) {
        let mut layers: Vec<Layer> = coat[..coat.len() - 1].to_vec();
        layers.push(Layer {
            d: outermost.d + inner.d,
            ..*outermost
        });
        layers.extend_from_slice(&filter_layers[1..]);
        return layers;
    }
    let mut layers = coat.to_vec();
    layers.extend_from_slice(filter_layers);
    layers
}

/// What the match is asked for.
pub struct AdjustRequest<'a> {
    /// The embedded filter, incident side first.
    pub filter_layers: &'a [Layer],
    pub materials: &'a Materials,
    /// The wavelength the match is made at.
    pub lambda0_nm: f64,
    pub mode: ArMode,
    /// The working angle in the incident medium, degrees.
    pub aoi_deg: f64,
    pub pol: Pol,
}

/// The embedded filter with the coat that matches it to the real incident medium at lambda0 and
/// the working angle. With `ArMode::None` the filter comes back bare with the reflectance it has.
///
/// # Errors
/// A stack the kernel refuses.
pub fn adjust_to_incident_medium(r: &AdjustRequest<'_>) -> Result<Adjusted, FilterError> {
    let m = r.materials;
    let lambda0 = r.lambda0_nm;
    let kappa = invariant_of(r.aoi_deg, m.incident(lambda0).re);
    let (n_h, n_l) = (m.h(lambda0).re, m.l(lambda0).re);
    let planes: &[bool] = match r.pol {
        Pol::Avg => &[false, true],
        Pol::S => &[false],
        Pol::P => &[true],
    };
    let mut sets = Vec::new();
    for &p_plane in planes {
        sets.push(AdmittanceSet {
            eta0: tilted_eta(m.incident(lambda0).re, kappa, p_plane),
            eta_h: tilted_eta(n_h, kappa, p_plane),
            eta_l: tilted_eta(n_l, kappa, p_plane),
            y: filter_admittance(r.filter_layers, m, lambda0, kappa, p_plane)?,
        });
    }
    let bare = Adjusted {
        layers: r.filter_layers.to_vec(),
        ar_layers: Vec::new(),
        residual_r: mean_reflectance(&sets, &[]),
    };
    if r.mode == ArMode::None {
        return Ok(bare);
    }
    let make = |tag: Tag, d: f64| Layer {
        tag,
        role: Role::Ar,
        order: 0,
        n0: if tag == Tag::H { n_h } else { n_l },
        d,
    };
    let candidates: Vec<Candidate> = coat_roots(r.mode, &sets)
        .into_iter()
        .map(|coat| Candidate {
            layers: coat
                .iter()
                .map(|c| {
                    make(
                        c.tag,
                        physical_thickness(
                            c.delta,
                            if c.tag == Tag::H { n_h } else { n_l },
                            lambda0,
                            kappa,
                        ),
                    )
                })
                .collect(),
            reflectance: mean_reflectance(&sets, &coat),
        })
        .collect();
    match pick_coat(candidates) {
        None => Ok(bare),
        Some(best) => Ok(Adjusted {
            layers: attach_coat(r.filter_layers, &best.layers),
            ar_layers: best.layers,
            residual_r: best.reflectance,
        }),
    }
}
