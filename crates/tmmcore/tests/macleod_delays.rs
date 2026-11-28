//! GD, GDD and TOD of r and t against Essential Macleod, on the ten designs of
//! tmmcore's `tests/macleod`: constant-index materials of the test's own, so no
//! material data from either program enters. `tools/reference/tmm.mjs` copies the
//! numbers; the designs, the sign conventions and the treatment of an absorbing
//! incident medium are those of `macleod.rs`.
//!
//! Essential Macleod's delays are in fs, fs^2 and fs^3. Each agrees to `DELAY`
//! times the largest value of the scan, or of 1 fs, 1 fs^2 or 1 fs^3 where that is
//! larger: a delay that is zero in exact arithmetic, such as the reflection GDD of
//! an opaque metal of constant index, comes out as round-off of about 1e-11 in
//! both programs.
//!
//! Two places take another reference:
//!
//! - Essential Macleod's reflection GDD and TOD lose accuracy where r nears zero.
//!   The air gap below its critical angle (`frustrated-tir` at 30 degrees) passes
//!   through r = 0 at 529 nm: at 530 nm `|r|^2 = 4.7e-7` in p, and its TOD is off
//!   the closed form below by 1.9e-6 fs^3. That scan's reflection delays are held
//!   to the closed form.
//! - An absorbing incident medium: Essential Macleod takes the real part `a` of the
//!   incident admittance `eta0`, so its r and t are `(a - Y) / (a + Y)` and
//!   `2 a t / (a (1 + r) + eta0 (1 - r))` of this crate's, `Y = eta0 (1 - r) / (1 +
//!   r)`. The conversion is carried through the frequency jets, which gives the
//!   delays of Essential Macleod's coefficients.
//!
//! Closed form of one film between identical media (Macleod 5th ed., Eq. 2.113
//! for the matrix): `r = i (eta^2 - eta1^2) sin d / (2 eta eta1 cos d + i (eta^2 +
//! eta1^2) sin d)`, which is `r01 (1 - e^{-2id}) / (1 - r01^2 e^{-2id})` with
//! `r01 = (eta - eta1) / (eta + eta1)`. With `x = 2d = a w`, `a = 2 n1 h cos(theta1)
//! / c`, the phase of `1 - e^{-ix}` is `-x/2` plus a constant, so with
//! `u = r01^2 e^{-ix}` and `h_n` the n-th x-derivative of `ln(1 - u)`,
//! `h1 = i u / (1 - u)`, `h2 = u / (1 - u)^2`, `h3 = -i u (1 + u) / (1 - u)^3`, one
//! gets GD = a/2 + a Im h1, GDD = a^2 Im h2, TOD = a^3 Im h3.

mod common;

use common::{Worst, complex, data};
use num_complex::Complex64;
use serde::Deserialize;
use std::f64::consts::PI;
use tmmcore::{
    C_NM_PER_FS, Jet, JetLayer, JetStack, Polarization, coefficient_jets, coefficient_phase,
    phase_dispersion,
};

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
    r_gd_fs: Vec<f64>,
    r_gdd_fs2: Vec<f64>,
    r_tod_fs3: Vec<f64>,
    t_gd_fs: Vec<f64>,
    t_gdd_fs2: Vec<f64>,
    t_tod_fs3: Vec<f64>,
}

/// Each tolerance is the worst difference over the ten designs, rounded up to a
/// power of ten, times ten: the rule tmmcore's own Essential Macleod test uses,
/// and the same bound.
const DELAY: f64 = 1e-9;

fn constant(index: [f64; 2]) -> Jet {
    Jet::constant(complex(index))
}

/// GD, GDD and TOD of r and t of Essential Macleod's coefficients, from the jets.
type Delays = ([f64; 3], [f64; 3]);

fn delays_of(r: Option<tmmcore::Phase>, t: Option<tmmcore::Phase>) -> Delays {
    let take = |p: Option<tmmcore::Phase>| {
        let p = p.expect("the coefficient is not zero");
        [p.gd, p.gdd, p.tod]
    };
    (take(r), take(t))
}

fn stack_of(design: &Design) -> JetStack {
    JetStack {
        incident: constant(design.incident),
        substrate: constant(design.substrate),
        layers: design
            .layers
            .iter()
            .map(|l| JetLayer {
                index: constant(l.index),
                thickness_nm: l.thickness_nm,
            })
            .collect(),
        incident_sine: None,
    }
}

fn delays_at(stack: &JetStack, lambda: f64, angle: f64, pol: Polarization) -> Delays {
    if stack.incident.0[0].im == 0.0 {
        let p = phase_dispersion(lambda, angle, pol, None, stack).expect("valid stack");
        return delays_of(p.r, p.t);
    }
    // Essential Macleod's view of an absorbing incident medium.
    let c = coefficient_jets(lambda, angle, pol, None, stack).expect("valid stack");
    let eta0 = c.incident_eta;
    let a = eta0.real_part();
    let one = Jet::constant(Complex64::new(1.0, 0.0));
    let a_one_plus = a * (one + c.reflection);
    let eta_one_minus = eta0 * (one - c.reflection);
    let denominator = a_one_plus + eta_one_minus;
    let r = (a_one_plus - eta_one_minus) / denominator;
    let t = (a * c.transmission).scale(2.0) / denominator;
    delays_of(
        coefficient_phase(&r, 0.0),
        coefficient_phase(&t, c.transmission_log_scale),
    )
}

/// Reflection delays of one film between identical media, from the closed form.
fn film_delays(design: &Design, angle_deg: f64, pol: Polarization, lambda: f64) -> [f64; 3] {
    let n_outer = design.incident[0];
    let film = &design.layers[0];
    let n_film = film.index[0];
    let rad = angle_deg * PI / 180.0;
    let cos_outer = rad.cos();
    let sine_film = n_outer * rad.sin() / n_film;
    let cos_film = (1.0 - sine_film * sine_film).sqrt();
    let tilted = |n: f64, cos: f64| match pol {
        Polarization::S => n * cos,
        Polarization::P => n / cos,
    };
    let eta_outer = tilted(n_outer, cos_outer);
    let eta_film = tilted(n_film, cos_film);
    let r01 = (eta_outer - eta_film) / (eta_outer + eta_film);
    let a = 2.0 * n_film * film.thickness_nm * cos_film / C_NM_PER_FS;
    let x = a * 2.0 * PI * C_NM_PER_FS / lambda;
    let u = Complex64::new(r01 * r01 * x.cos(), -r01 * r01 * x.sin());
    let w = Complex64::new(1.0, 0.0) - u;
    let i = Complex64::new(0.0, 1.0);
    let h1 = i * (u / w);
    let h2 = u / (w * w);
    let h3 = -i * (u * (Complex64::new(1.0, 0.0) + u)) / (w * w * w);
    [a / 2.0 + a * h1.im, a * a * h2.im, a * a * a * h3.im]
}

#[test]
fn delays_match_essential_macleod() {
    let mut worst = Worst::new("GD, GDD, TOD, fraction of scan scale", DELAY);
    let mut closed = Worst::new("reflection delays of a film, closed form", DELAY);
    let file: File = data("macleod.json");
    let mut program = String::new();
    for design in &file.designs {
        program = design.program.clone();
        let stack = stack_of(design);
        for scan in &design.scans {
            for (pol, side, name) in [
                (Polarization::S, &scan.s, "s"),
                (Polarization::P, &scan.p, "p"),
            ] {
                let film = design.case == "frustrated-tir" && scan.angle_deg == 30.0;
                let references = [
                    [&side.r_gd_fs, &side.r_gdd_fs2, &side.r_tod_fs3],
                    [&side.t_gd_fs, &side.t_gdd_fs2, &side.t_tod_fs3],
                ];
                let points: Vec<_> = scan
                    .wavelengths_nm
                    .iter()
                    .map(|&lambda| (lambda, delays_at(&stack, lambda, scan.angle_deg, pol)))
                    .collect();
                for (index, kind) in ["r", "t"].into_iter().enumerate() {
                    for order in 0..3 {
                        let exact = film && index == 0;
                        let reference: Vec<f64> = if exact {
                            scan.wavelengths_nm
                                .iter()
                                .map(|&l| film_delays(design, scan.angle_deg, pol, l)[order])
                                .collect()
                        } else {
                            references[index][order].clone()
                        };
                        let scale = reference.iter().fold(1.0_f64, |m, v| m.max(v.abs()));
                        for (i, (lambda, delays)) in points.iter().enumerate() {
                            let got = if index == 0 { delays.0 } else { delays.1 };
                            let meter = if exact { &mut closed } else { &mut worst };
                            meter.check((got[order] - reference[i]).abs() / scale, || {
                                format!(
                                    "{} {} deg {name} {lambda} nm {kind} order {} (scale {scale})",
                                    design.case,
                                    scan.angle_deg,
                                    order + 1
                                )
                            });
                        }
                    }
                }
            }
        }
    }
    println!("{program}: {} designs", file.designs.len());
    worst.report();
    closed.report();
}
