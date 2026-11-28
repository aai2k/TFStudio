//! Transmittance through layers past the opaque bound, against the Airy
//! recursion.
//!
//! The recursion builds r and t layer by layer from interface coefficients and
//! propagation factors `e^(i delta)`, never forms cosh or sinh, and shares no
//! code with the characteristic matrix. From tmmcore's `tests/opaque_transmittance.mjs`.
//!
//! With tilted admittances `eta = q` (s) or `n^2 / q` (p), where
//! `q = n cos(theta) = sqrt(n^2 - a^2)` on the root with non-negative imaginary
//! part so that `e^(i delta)` decays, `a = n0 sin(theta0)` real, and at each
//! interface `rho = (eta_a - eta_b) / (eta_a + eta_b)`,
//! `tau = 2 eta_a / (eta_a + eta_b)`, working from the substrate outward:
//!
//! `r <- (rho + r e^(2 i delta)) / (1 + rho r e^(2 i delta))`,
//! `t <- tau t e^(i delta) / (1 + rho r e^(2 i delta))`,
//!
//! and `T = Re(eta_s) / Re(eta_0) |t|^2`.

mod common;

use common::{Worst, relative};
use num_complex::Complex64;
use std::f64::consts::PI;
use tmmcore::{Layer, Polarization, Stack, coefficients};

fn c(re: f64, im: f64) -> Complex64 {
    Complex64::new(re, im)
}

/// `sqrt(n^2 - a^2)` on the root with `Im >= 0`. The larger part comes from the
/// modulus and the smaller one from `y` divided by it, so a small imaginary part
/// keeps its digits.
fn normal_component(n: Complex64, a: f64) -> Complex64 {
    let z = n * n - c(a * a, 0.0);
    let m = z.re.hypot(z.im);
    let mut root = if z.re >= 0.0 {
        let re = ((m + z.re) / 2.0).sqrt();
        c(re, z.im / (2.0 * re))
    } else {
        let im = ((m - z.re) / 2.0).sqrt();
        c(z.im / (2.0 * im), im)
    };
    if root.im < 0.0 || (root.im == 0.0 && root.re < 0.0) {
        root = -root;
    }
    root
}

struct Airy {
    reflectance: f64,
    transmittance: f64,
}

/// The incident medium is transparent here and keeps its own cosine.
fn airy(
    lambda: f64,
    theta_deg: f64,
    pol: Polarization,
    n0: f64,
    ns: f64,
    layers: &[(f64, f64, f64)],
) -> Airy {
    let rad = theta_deg * PI / 180.0;
    let a = n0 * rad.sin();
    let media: Vec<Complex64> = std::iter::once(c(n0, 0.0))
        .chain(layers.iter().map(|&(re, im, _)| c(re, im)))
        .chain(std::iter::once(c(ns, 0.0)))
        .collect();
    let eta = |n: Complex64, i: usize| {
        let q = if i == 0 {
            c(n0 * rad.cos(), 0.0)
        } else {
            normal_component(n, a)
        };
        match pol {
            Polarization::S => q,
            Polarization::P => n * n / q,
        }
    };
    let etas: Vec<Complex64> = media.iter().enumerate().map(|(i, &n)| eta(n, i)).collect();
    let k0 = 2.0 * PI / lambda;
    let last = media.len() - 2;
    let mut r = (etas[last] - etas[last + 1]) / (etas[last] + etas[last + 1]);
    let mut t = c(2.0, 0.0) * etas[last] / (etas[last] + etas[last + 1]);
    for j in (0..last).rev() {
        let (re, im, d) = layers[j];
        let delta = normal_component(c(re, im), a) * (k0 * d);
        // e^(i delta) = e^(-Im delta) (cos Re delta + i sin Re delta)
        let phase = Complex64::from_polar((-delta.im).exp(), delta.re);
        let rho = (etas[j] - etas[j + 1]) / (etas[j] + etas[j + 1]);
        let tau = c(2.0, 0.0) * etas[j] / (etas[j] + etas[j + 1]);
        let round = r * phase * phase;
        let den = c(1.0, 0.0) + rho * round;
        r = (rho + round) / den;
        t = tau * t * phase / den;
    }
    Airy {
        reflectance: r.norm_sqr(),
        transmittance: etas[media.len() - 1].re / etas[0].re * t.norm_sqr(),
    }
}

struct Run {
    name: &'static str,
    wavelengths: &'static [f64],
    angles: &'static [f64],
    n0: f64,
    ns: f64,
    /// `(n, k, d)` from the incident side.
    layers: &'static [(f64, f64, f64)],
    /// Whether a layer is past the opaque bound.
    held: bool,
}

// Al at 550 nm (Rakic): Im delta grows by 0.0764 per nm at normal incidence.
const AL: (f64, f64) = (0.96, 6.69);
const SIO2: f64 = 1.46;
const MGF2: f64 = 1.38;
const TIO2: (f64, f64) = (2.35, 0.0005);

const RUNS: [Run; 4] = [
    // Im delta of the Al is 76 at normal incidence: 26 past the bound.
    Run {
        name: "SiO2 90 nm over Al 1000 nm",
        wavelengths: &[550.0],
        angles: &[0.0, 30.0, 60.0],
        n0: 1.0,
        ns: 1.52,
        layers: &[(SIO2, 0.0, 90.0), (AL.0, AL.1, 1000.0)],
        held: true,
    },
    // Im delta 191: T near 1e-166.
    Run {
        name: "Al 2500 nm",
        wavelengths: &[550.0],
        angles: &[0.0, 45.0],
        n0: 1.0,
        ns: 1.52,
        layers: &[(AL.0, AL.1, 2500.0)],
        held: true,
    },
    // Evanescent past 41.1 degrees: Im delta 55 at 45 degrees and 450 nm, 127 at
    // 80 degrees and 550 nm.
    Run {
        name: "air gap 10 um in glass",
        wavelengths: &[450.0, 550.0],
        angles: &[45.0, 80.0],
        n0: 1.52,
        ns: 1.52,
        layers: &[
            (TIO2.0, TIO2.1, 80.0),
            (1.0, 0.0, 10000.0),
            (MGF2, 0.0, 100.0),
        ],
        held: true,
    },
    Run {
        name: "dielectric AR",
        wavelengths: &[450.0, 550.0, 700.0],
        angles: &[0.0, 45.0],
        n0: 1.0,
        ns: 1.52,
        layers: &[
            (TIO2.0, TIO2.1, 110.0),
            (SIO2, 0.0, 95.0),
            (TIO2.0, TIO2.1, 60.0),
            (MGF2, 0.0, 130.0),
        ],
        held: false,
    },
];

#[test]
fn transmittance_past_the_opaque_bound_matches_the_airy_recursion() {
    // R is out of the held factor's reach and agrees to rounding. T past the
    // bound is what is under test and is held relative, to tmmcore's 1e-12; the
    // worst difference sits in the 10 um evanescent gap, where cosh and sinh of
    // an imaginary phase near 50 multiply the round-off of the phase.
    let mut r_err = Worst::new("R, absolute", 1e-14);
    let mut t_err = Worst::new("T, relative", 1e-12);
    let mut checks = 0;

    for run in &RUNS {
        let layers: Vec<Layer> = run
            .layers
            .iter()
            .map(|&(n, k, d)| Layer {
                index: c(n, k),
                thickness_nm: d,
            })
            .collect();
        let mut held = false;
        for &lambda in run.wavelengths {
            for &angle in run.angles {
                for pol in [Polarization::S, Polarization::P] {
                    let at = || format!("{} {lambda} nm {angle} deg {pol:?}", run.name);
                    let stack = Stack {
                        incident: c(run.n0, 0.0),
                        substrate: c(run.ns, 0.0),
                        layers: &layers,
                    };
                    let got = coefficients(lambda, angle, pol, &stack).unwrap();
                    let want = airy(lambda, angle, pol, run.n0, run.ns, run.layers);
                    r_err.check((got.rta.reflectance - want.reflectance).abs(), at);
                    t_err.check(relative(got.rta.transmittance, want.transmittance), at);
                    held |= got.transmission_log_scale > 0.0;
                    checks += 1;
                }
            }
        }
        assert_eq!(held, run.held, "{}: a layer past the bound", run.name);
    }

    println!("{checks} points against the Airy recursion");
    r_err.report();
    t_err.report();
}
