//! The kernel against Essential Macleod, on the ten designs of tmmcore's
//! `tests/macleod`: constant-index materials of the test's own, so no material
//! data from either program enters. `tools/reference/tmm.mjs` copies the numbers.
//!
//! Per angle, polarization and wavelength:
//! 1. R, T and A, and for natural light (the mean of s and p).
//! 2. The phase of r and of t.
//! 3. The reflectance seen from the substrate side, which Essential Macleod
//!    defines at the angle taken in the substrate: R of the reversed stack.
//!
//! The index of the exports is `n - ik` with `k >= 0`; the same numbers read as
//! `n + ik` are this crate's input. Phases are in degrees with Macleod's sign,
//! the negative of `atan2(Im, Re)` here. Essential Macleod writes the phase of t
//! as 0 where T < 1e-28, so that phase is compared only above it.
//!
//! An absorbing incident medium is the one place the two programs differ in
//! definition. Essential Macleod takes the angles from the real index, as this
//! crate does, but it also takes the real part `a` of the incident tilted
//! admittance `eta0`, which leaves the incident medium's absorption out of R and
//! T. This crate keeps the complex `eta0` of Macleod's Eq. 2.83, so the two differ
//! by a term linear in the incident k. The coating is the same in both: its
//! surface admittance `Y = eta0 (1 - r) / (1 + r)` gives Essential Macleod's
//! reflection coefficient as `(a - Y) / (a + Y)`, and its t in the ratio
//! `2a / (a (1 + r) + eta0 (1 - r))`. Those are what is compared there.

mod common;

use common::{Worst, complex, data};
use num_complex::Complex64;
use serde::Deserialize;
use std::f64::consts::PI;
use tmmcore::{GridLayer, GridStack, Layer, Polarization, Stack, coefficients, spectrum};

#[derive(Deserialize)]
struct File {
    designs: Vec<Design>,
}

#[derive(Deserialize)]
struct Design {
    case: String,
    program: String,
    incident: [f64; 2],
    substrate: [f64; 2],
    layers: Vec<RecordedLayer>,
    scans: Vec<Scan>,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: [f64; 2],
    thickness_nm: f64,
}

#[derive(Deserialize)]
struct Scan {
    angle_deg: f64,
    wavelengths_nm: Vec<f64>,
    s: Side,
    p: Side,
}

#[derive(Deserialize)]
struct Side {
    reflectance: Vec<f64>,
    transmittance: Vec<f64>,
    absorptance: Vec<f64>,
    reflectance_from_substrate: Vec<f64>,
    r_phase_deg: Vec<f64>,
    t_phase_deg: Vec<f64>,
}

/// Essential Macleod writes t's phase as 0 below this T.
const T_PHASE_FLOOR: f64 = 1e-28;

/// What Essential Macleod reports for a stack.
struct View {
    reflectance: f64,
    transmittance: f64,
    absorptance: f64,
    r_phase_deg: f64,
    t_phase_deg: f64,
}

fn degrees(radians: f64) -> f64 {
    radians * (180.0 / PI)
}

/// `d` wrapped to [-180, 180).
fn wrap_degrees(d: f64) -> f64 {
    (d + 180.0).rem_euclid(360.0) - 180.0
}

fn view(stack: &Stack<'_>, wavelength_nm: f64, angle_deg: f64, pol: Polarization) -> View {
    let c = coefficients(wavelength_nm, angle_deg, pol, stack).expect("valid stack");
    let (mut r, mut t, mut reflectance, mut transmittance) = (
        c.reflection,
        c.transmission,
        c.rta.reflectance,
        c.rta.transmittance,
    );
    if stack.incident.im != 0.0 {
        let one = Complex64::new(1.0, 0.0);
        let eta0 = c.incident_admittance;
        let a = Complex64::new(eta0.re, 0.0);
        let denominator = a * (one + c.reflection) + eta0 * (one - c.reflection);
        r = (a * (one + c.reflection) - eta0 * (one - c.reflection)) / denominator;
        let t_ratio = Complex64::new(2.0 * a.re, 0.0) / denominator;
        t = c.transmission * t_ratio;
        reflectance = r.norm_sqr();
        transmittance = c.rta.transmittance * t_ratio.norm_sqr();
    }
    View {
        reflectance,
        transmittance,
        absorptance: c.rta.absorptance,
        r_phase_deg: -degrees(r.im.atan2(r.re)),
        t_phase_deg: -degrees(t.im.atan2(t.re)),
    }
}

#[test]
fn matches_essential_macleod() {
    // Each tolerance is the worst difference over the ten designs, rounded up to
    // a power of ten, times ten: tmmcore holds Essential Macleod to the same
    // bounds (1e-12 for R, T and A, 1e-10 degrees for phase).
    let mut powers = Worst::new("R, T, A", 1e-12);
    let mut natural = Worst::new("R, T, A, natural light", 1e-12);
    let mut back = Worst::new("substrate-side R", 1e-12);
    let mut phase = Worst::new("phase of r and t, degrees", 1e-10);

    let file: File = data("macleod.json");
    let mut program = String::new();
    for design in &file.designs {
        program = design.program.clone();
        let incident = complex(design.incident);
        let substrate = complex(design.substrate);
        let layers: Vec<Layer> = design
            .layers
            .iter()
            .map(|l| Layer {
                index: complex(l.index),
                thickness_nm: l.thickness_nm,
            })
            .collect();
        let forward = Stack {
            incident,
            substrate,
            layers: &layers,
        };
        let reversed_layers: Vec<Layer> = layers.iter().rev().copied().collect();
        let reversed = Stack {
            incident: substrate,
            substrate: incident,
            layers: &reversed_layers,
        };

        for scan in &design.scans {
            for (pol, side, name) in [
                (Polarization::S, &scan.s, "s"),
                (Polarization::P, &scan.p, "p"),
            ] {
                for (i, &lambda) in scan.wavelengths_nm.iter().enumerate() {
                    let at =
                        || format!("{} {} deg {name} {lambda} nm", design.case, scan.angle_deg);
                    let v = view(&forward, lambda, scan.angle_deg, pol);
                    powers.check((v.reflectance - side.reflectance[i]).abs(), || at() + " R");
                    powers.check((v.transmittance - side.transmittance[i]).abs(), || {
                        at() + " T"
                    });
                    powers.check((v.absorptance - side.absorptance[i]).abs(), || at() + " A");
                    phase.check(
                        wrap_degrees(v.r_phase_deg - side.r_phase_deg[i]).abs(),
                        || at() + " phase of r",
                    );
                    if side.transmittance[i] > T_PHASE_FLOOR {
                        phase.check(
                            wrap_degrees(v.t_phase_deg - side.t_phase_deg[i]).abs(),
                            || at() + " phase of t",
                        );
                    }
                    let b = view(&reversed, lambda, scan.angle_deg, pol);
                    back.check(
                        (b.reflectance - side.reflectance_from_substrate[i]).abs(),
                        || at() + " reflectance from the substrate",
                    );
                }
            }

            // The spectrum call, and the mean of its s and p results, against the
            // mean of Essential Macleod's.
            if incident.im == 0.0 {
                let n = scan.wavelengths_nm.len();
                let grid = GridStack {
                    incident: vec![incident; n],
                    substrate: vec![substrate; n],
                    layers: layers
                        .iter()
                        .map(|l| GridLayer {
                            index: vec![l.index; n],
                            thickness_nm: l.thickness_nm,
                        })
                        .collect(),
                };
                let result = spectrum(&scan.wavelengths_nm, &[scan.angle_deg], &grid)
                    .expect("valid grid")
                    .average();
                for i in 0..n {
                    let at = || {
                        format!(
                            "{} {} deg {} nm natural light",
                            design.case, scan.angle_deg, scan.wavelengths_nm[i]
                        )
                    };
                    let mean = |s: &[f64], p: &[f64]| (s[i] + p[i]) / 2.0;
                    natural.check(
                        (result.reflectance[i] - mean(&scan.s.reflectance, &scan.p.reflectance))
                            .abs(),
                        || at() + " R",
                    );
                    natural.check(
                        (result.transmittance[i]
                            - mean(&scan.s.transmittance, &scan.p.transmittance))
                        .abs(),
                        || at() + " T",
                    );
                    natural.check(
                        (result.absorptance[i] - mean(&scan.s.absorptance, &scan.p.absorptance))
                            .abs(),
                        || at() + " A",
                    );
                }
            }
        }
    }

    println!("{program}: {} designs", file.designs.len());
    for w in [&powers, &natural, &back, &phase] {
        w.report();
    }
}
