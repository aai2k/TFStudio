//! The analytic derivatives against finite differences of `coefficients`.
//!
//! The comparison with tmmcore holds this code to the JavaScript, so it cannot
//! catch a formula the two share. Here every derivative is held to finite
//! differences of the plain evaluator, which shares nothing with the derivative
//! kernels but the layer matrix:
//!
//! - the Jacobian, dR/dh, dT/dh and dA/dh of every layer;
//! - the Hessian, every d2R/dh_i dh_j, d2T/dh_i dh_j and d2A/dh_i dh_j;
//! - the needle scan at every gap and inside each layer;
//! - the equality of the needle scan and the Jacobian where the needle is the
//!   material of the layer beside or around it.
//!
//! The stacks are tmmcore's: they reach the two overflow guards (an opaque metal
//! and a lossless air gap past the critical angle have a phase thickness whose
//! imaginary part passes the bound; a deep Ge/ZnS stack seen where Ge absorbs has
//! products past 1e77), the exact critical angle, where a layer matrix is 0/0 as
//! written, and an absorbing incident medium, where A has a term dR and dT do not
//! carry. They are read from `derivatives.json`.

mod common;

use common::{Worst, complex, data, fraction_of_allowed};
use num_complex::Complex64;
use serde::Deserialize;
use tmmcore::{
    Layer, Polarization, Stack, coefficients, needle_scan, thickness_hessian, thickness_jacobian,
};

#[derive(Deserialize)]
struct File {
    points: Vec<Point>,
}

#[derive(Deserialize)]
struct Point {
    name: String,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: String,
    incident: [f64; 2],
    substrate: [f64; 2],
    layers: Vec<RecordedLayer>,
    candidates: Vec<[f64; 2]>,
    fractions: Vec<f64>,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: [f64; 2],
    thickness_nm: f64,
}

/// Thickness step for the differences, nm. The stencils leave truncation errors of
/// order h^4 times a fifth or sixth thickness derivative, below 1e-12 for these
/// stacks, and round-off of order eps / h^2 at worst, about 1e-12.
const STEP_NM: f64 = 0.01;

/// Allowed difference: absolute and relative to the finite difference. The first
/// derivatives and the second share them: the second differences carry
/// round-off of about 1e-12 over h^2 = 1e-4, so about 1e-8 relative to values near
/// 1e-4, which the relative part allows.
const ABSOLUTE: f64 = 1e-9;
const RELATIVE: f64 = 1e-6;

/// The two analytic routes to one derivative where a needle is a layer's own
/// material: the same arithmetic to a few ulp.
const IDENTITY_ABSOLUTE: f64 = 1e-12;
const IDENTITY_RELATIVE: f64 = 1e-9;

#[derive(Clone, Copy, PartialEq)]
enum Quantity {
    R,
    T,
    A,
}

const QUANTITIES: [Quantity; 3] = [Quantity::R, Quantity::T, Quantity::A];

struct Run<'a> {
    point: &'a Point,
    pol: Polarization,
    incident: Complex64,
    substrate: Complex64,
}

impl Run<'_> {
    fn new(point: &Point) -> Run<'_> {
        Run {
            point,
            pol: match point.polarization.as_str() {
                "s" => Polarization::S,
                _ => Polarization::P,
            },
            incident: complex(point.incident),
            substrate: complex(point.substrate),
        }
    }

    fn layers(&self) -> Vec<Layer> {
        self.point
            .layers
            .iter()
            .map(|l| Layer {
                index: complex(l.index),
                thickness_nm: l.thickness_nm,
            })
            .collect()
    }

    fn evaluate(&self, layers: &[Layer], q: Quantity) -> f64 {
        let stack = Stack {
            incident: self.incident,
            substrate: self.substrate,
            layers,
        };
        let rta = coefficients(
            self.point.wavelength_nm,
            self.point.angle_deg,
            self.pol,
            &stack,
        )
        .unwrap()
        .rta;
        match q {
            Quantity::R => rta.reflectance,
            Quantity::T => rta.transmittance,
            Quantity::A => rta.absorptance,
        }
    }

    fn stack<'a>(&self, layers: &'a [Layer]) -> Stack<'a> {
        Stack {
            incident: self.incident,
            substrate: self.substrate,
            layers,
        }
    }
}

/// The layers with `hi` added to layer `i` and `hj` to layer `j`.
fn shifted(layers: &[Layer], i: usize, j: usize, hi: f64, hj: f64) -> Vec<Layer> {
    layers
        .iter()
        .enumerate()
        .map(|(k, l)| Layer {
            index: l.index,
            thickness_nm: l.thickness_nm
                + if k == i { hi } else { 0.0 }
                + if k == j { hj } else { 0.0 },
        })
        .collect()
}

/// Fourth-order central difference.
fn central(f: impl Fn(f64) -> f64) -> f64 {
    let h = STEP_NM;
    (-f(2.0 * h) + 8.0 * f(h) - 8.0 * f(-h) + f(-2.0 * h)) / (12.0 * h)
}

/// One-sided, third order: a needle cannot have negative thickness.
fn forward(f: impl Fn(f64) -> f64) -> f64 {
    let h = STEP_NM;
    (-11.0 * f(0.0) + 18.0 * f(h) - 9.0 * f(2.0 * h) + 2.0 * f(3.0 * h)) / (6.0 * h)
}

/// Second partial by the four-point stencil, Richardson-extrapolated from steps h
/// and 2h to fourth order. With `i == j` it is the second difference at 2h.
fn second_partial(evaluate: impl Fn(&[Layer]) -> f64, layers: &[Layer], i: usize, j: usize) -> f64 {
    let at = |h: f64| {
        (evaluate(&shifted(layers, i, j, h, h))
            - evaluate(&shifted(layers, i, j, h, -h))
            - evaluate(&shifted(layers, i, j, -h, h))
            + evaluate(&shifted(layers, i, j, -h, -h)))
            / (4.0 * h * h)
    };
    (4.0 * at(STEP_NM) - at(2.0 * STEP_NM)) / 3.0
}

/// The layers with a needle of `index` and thickness `h` before layer `pos`.
fn with_needle(layers: &[Layer], pos: usize, index: Complex64, h: f64) -> Vec<Layer> {
    let mut out = layers[..pos].to_vec();
    out.push(Layer {
        index,
        thickness_nm: h,
    });
    out.extend_from_slice(&layers[pos..]);
    out
}

/// The layers with layer `k` split at `fraction` of its thickness from the
/// incident side.
fn split_at(layers: &[Layer], k: usize, fraction: f64) -> Vec<Layer> {
    let host = layers[k];
    let mut out = layers[..k].to_vec();
    out.push(Layer {
        index: host.index,
        thickness_nm: fraction * host.thickness_nm,
    });
    out.push(Layer {
        index: host.index,
        thickness_nm: (1.0 - fraction) * host.thickness_nm,
    });
    out.extend_from_slice(&layers[k + 1..]);
    out
}

fn derivative_of(d: &tmmcore::RtaDerivative, q: Quantity) -> f64 {
    match q {
        Quantity::R => d.d_reflectance,
        Quantity::T => d.d_transmittance,
        Quantity::A => d.d_absorptance,
    }
}

/// A derivative of T through a layer past the imaginary-phase bound is below
/// 1e-43, where the absolute part sees nothing at all, so every derivative of T is
/// held relative to T as well.
fn check(
    worst: &mut Worst,
    vs_t: &mut Worst,
    q: Quantity,
    t: f64,
    got: f64,
    want: f64,
    at: impl Fn() -> String,
) {
    worst.check(fraction_of_allowed(got, want, ABSOLUTE, RELATIVE), &at);
    if q == Quantity::T && t > 0.0 {
        vs_t.check(
            fraction_of_allowed(got / t, want / t, ABSOLUTE, RELATIVE),
            || format!("{} relative to T", at()),
        );
    }
}

#[test]
fn jacobian_and_hessian_match_finite_differences() {
    let file: File = data("derivatives.json");
    let mut first = Worst::new("Jacobian", 1.0);
    let mut first_t = Worst::new("Jacobian, dT over T", 1.0);
    let mut second = Worst::new("Hessian", 1.0);
    let mut second_t = Worst::new("Hessian, d2T over T", 1.0);
    for point in &file.points {
        let run = Run::new(point);
        let layers = run.layers();
        let stack = run.stack(&layers);
        let n = layers.len();
        let (lambda, angle) = (point.wavelength_nm, point.angle_deg);
        let jac = thickness_jacobian(lambda, angle, run.pol, &stack).unwrap();
        let t = jac.rta.transmittance;
        for k in 0..n {
            for (q, got) in QUANTITIES.into_iter().zip([
                jac.d_reflectance[k],
                jac.d_transmittance[k],
                jac.d_absorptance[k],
            ]) {
                let want = central(|h| run.evaluate(&shifted(&layers, k, usize::MAX, h, 0.0), q));
                check(&mut first, &mut first_t, q, t, got, want, || {
                    format!("{} d{}[{k}]", point.name, ["R", "T", "A"][q as usize])
                });
            }
        }
        let hess = thickness_hessian(lambda, angle, run.pol, &stack).unwrap();
        for i in 0..n {
            for j in i..n {
                for (q, got) in QUANTITIES.into_iter().zip([
                    hess.d2_reflectance[i * n + j],
                    hess.d2_transmittance[i * n + j],
                    hess.d2_absorptance[i * n + j],
                ]) {
                    let want = second_partial(|l| run.evaluate(l, q), &layers, i, j);
                    check(&mut second, &mut second_t, q, t, got, want, || {
                        format!("{} d2{}[{i}][{j}]", point.name, ["R", "T", "A"][q as usize])
                    });
                }
            }
        }
    }
    println!("{} stacks", file.points.len());
    for w in [&first, &first_t, &second, &second_t] {
        w.report();
    }
}

#[test]
fn needle_scan_matches_finite_differences_and_the_jacobian() {
    let file: File = data("derivatives.json");
    let mut gaps = Worst::new("needle at a gap", 1.0);
    let mut gaps_t = Worst::new("needle at a gap, dT over T", 1.0);
    let mut inside = Worst::new("needle inside a layer", 1.0);
    let mut inside_t = Worst::new("needle inside a layer, dT over T", 1.0);
    let mut identity = Worst::new("needle against Jacobian", 1.0);
    for point in &file.points {
        let run = Run::new(point);
        let layers = run.layers();
        let stack = run.stack(&layers);
        let n = layers.len();
        let candidates: Vec<Complex64> = point.candidates.iter().map(|&z| complex(z)).collect();
        let scan = needle_scan(
            point.wavelength_nm,
            point.angle_deg,
            run.pol,
            &stack,
            &candidates,
            &point.fractions,
        )
        .unwrap();
        let jac =
            thickness_jacobian(point.wavelength_nm, point.angle_deg, run.pol, &stack).unwrap();
        let t = jac.rta.transmittance;
        let name = ["R", "T", "A"];

        assert_eq!(scan.gaps.len(), n + 1, "{}: gaps", point.name);
        for (pos, row) in scan.gaps.iter().enumerate() {
            for ((ci, &index), derivative) in candidates.iter().enumerate().zip(row) {
                for q in QUANTITIES {
                    let want = forward(|h| run.evaluate(&with_needle(&layers, pos, index, h), q));
                    let got = derivative_of(derivative, q);
                    check(&mut gaps, &mut gaps_t, q, t, got, want, || {
                        format!("{} gap[{pos}][{ci}] d{}", point.name, name[q as usize])
                    });
                }
            }
        }
        assert_eq!(scan.intra.len(), n, "{}: intra", point.name);
        for (k, host) in scan.intra.iter().enumerate() {
            for ((fi, &fraction), row) in point.fractions.iter().enumerate().zip(host) {
                let split = split_at(&layers, k, fraction);
                for ((ci, &index), derivative) in candidates.iter().enumerate().zip(row) {
                    for q in QUANTITIES {
                        let want =
                            forward(|h| run.evaluate(&with_needle(&split, k + 1, index, h), q));
                        let got = derivative_of(derivative, q);
                        check(&mut inside, &mut inside_t, q, t, got, want, || {
                            format!(
                                "{} intra[{k}][{fi}][{ci}] d{}",
                                point.name, name[q as usize]
                            )
                        });
                    }
                }
            }
        }

        // A needle of a layer's own material at either face of it, or inside it, is
        // that layer made thicker: the scan and the Jacobian give the same numbers.
        let own = |layer: usize, ci: usize| layers[layer].index == candidates[ci];
        let jacobian_of = |layer: usize, q: Quantity| match q {
            Quantity::R => jac.d_reflectance[layer],
            Quantity::T => jac.d_transmittance[layer],
            Quantity::A => jac.d_absorptance[layer],
        };
        let mut same = |got: f64, want: f64, q: Quantity, at: String| {
            identity.check(
                fraction_of_allowed(got, want, IDENTITY_ABSOLUTE, IDENTITY_RELATIVE),
                || at.clone(),
            );
            if q == Quantity::T && t > 0.0 {
                identity.check(
                    fraction_of_allowed(got / t, want / t, IDENTITY_ABSOLUTE, IDENTITY_RELATIVE),
                    || format!("{at} over T"),
                );
            }
        };
        for (pos, row) in scan.gaps.iter().enumerate() {
            for (ci, derivative) in row.iter().enumerate() {
                for layer in [pos.checked_sub(1), Some(pos)].into_iter().flatten() {
                    if layer < n && own(layer, ci) {
                        for q in QUANTITIES {
                            same(
                                derivative_of(derivative, q),
                                jacobian_of(layer, q),
                                q,
                                format!(
                                    "{} gap[{pos}][{ci}] d{} = layer {layer}",
                                    point.name, name[q as usize]
                                ),
                            );
                        }
                    }
                }
            }
        }
        for (k, host) in scan.intra.iter().enumerate() {
            for (fi, row) in host.iter().enumerate() {
                for (ci, derivative) in row.iter().enumerate() {
                    if own(k, ci) {
                        for q in QUANTITIES {
                            same(
                                derivative_of(derivative, q),
                                jacobian_of(k, q),
                                q,
                                format!(
                                    "{} intra[{k}][{fi}][{ci}] d{} = layer {k}",
                                    point.name, name[q as usize]
                                ),
                            );
                        }
                    }
                }
            }
        }
    }
    println!("{} stacks", file.points.len());
    for w in [&gaps, &gaps_t, &inside, &inside_t, &identity] {
        w.report();
    }
}
