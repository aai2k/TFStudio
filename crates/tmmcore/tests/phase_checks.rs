//! The phase kernel against checks that share nothing with its own derivation.
//!
//! The comparisons with tmmcore and Essential Macleod hold it to programs that
//! solve the same equations. Here:
//!
//! - the value of every jet, the order the derivatives hang on, against the plain
//!   kernel `coefficients`, which does the same physics in complex arithmetic and
//!   not in jets;
//! - the thickness derivatives of the phase, GD, GDD, TOD and `ln |c|^2` against
//!   central differences of `phase_dispersion` (the checks of tmmcore's
//!   `tests/derivatives_fd.mjs`, on its stacks);
//! - GD, GDD and TOD against differences in angular frequency: with the index of
//!   every medium a Cauchy jet built at each frequency, GD is minus the derivative
//!   of the phase, and GDD and TOD are the derivatives of GD and GDD;
//! - what the call refuses.

mod common;

use common::{Worst, complex, data};
use num_complex::Complex64;
use serde::Deserialize;
use std::f64::consts::PI;
use tmmcore::{
    Jet, JetLayer, JetStack, Layer, Phase, Polarization, Stack, TmmError, coefficient_jets,
    coefficients, omega_from_wavelength_nm, phase_dispersion, phase_thickness_jacobian,
};

const fn c(re: f64, im: f64) -> Complex64 {
    Complex64::new(re, im)
}

fn constant(re: f64, im: f64) -> Jet {
    Jet::constant(c(re, im))
}

fn layer(index: Jet, thickness_nm: f64) -> JetLayer {
    JetLayer {
        index,
        thickness_nm,
    }
}

fn stack(incident: Jet, substrate: Jet, layers: Vec<JetLayer>) -> JetStack {
    JetStack {
        incident,
        substrate,
        layers,
        incident_sine: None,
    }
}

fn wrap(angle: f64) -> f64 {
    angle - 2.0 * PI * (angle / (2.0 * PI)).round()
}

// ── The jets' value against the plain kernel ─────────────────────────────────

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: String,
    incident: [[f64; 2]; 4],
    substrate: [[f64; 2]; 4],
    layers: Vec<RecordedLayer>,
    incident_sine: Option<[[f64; 2]; 4]>,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: [[f64; 2]; 4],
    thickness_nm: Option<f64>,
}

#[test]
fn the_value_of_the_jets_is_the_plain_kernel() {
    // Two arrangements of the same arithmetic, a few ulp apart; the bound is the
    // worst difference seen (about 1e-14), rounded up to a power of ten and
    // multiplied by ten.
    let mut worst_r = Worst::new("r, absolute", 1e-13);
    let mut worst_t = Worst::new("t where it is not held, absolute", 1e-13);
    let mut worst_eta = Worst::new("incident admittance, relative", 1e-13);
    let file: File = data("phase.json");
    let mut checked = 0;
    for case in file.cases.iter().filter(|c| c.incident_sine.is_none()) {
        let pol = if case.polarization == "s" {
            Polarization::S
        } else {
            Polarization::P
        };
        let index = |j: [[f64; 2]; 4]| complex(j[0]);
        let plain_layers: Vec<Layer> = case
            .layers
            .iter()
            .map(|l| Layer {
                index: index(l.index),
                thickness_nm: l.thickness_nm.unwrap_or(f64::NAN),
            })
            .collect();
        let plain = coefficients(
            case.wavelength_nm,
            case.angle_deg,
            pol,
            &Stack {
                incident: index(case.incident),
                substrate: index(case.substrate),
                layers: &plain_layers,
            },
        )
        .expect("valid stack");
        let jets = coefficient_jets(
            case.wavelength_nm,
            case.angle_deg,
            pol,
            None,
            &JetStack {
                incident: Jet(case.incident.map(complex)),
                substrate: Jet(case.substrate.map(complex)),
                layers: case
                    .layers
                    .iter()
                    .map(|l| JetLayer {
                        index: Jet(l.index.map(complex)),
                        thickness_nm: l.thickness_nm.unwrap_or(f64::NAN),
                    })
                    .collect(),
                incident_sine: None,
            },
        )
        .expect("valid stack");
        let at = |what: &str| format!("{} {what}", case.name);
        worst_r.check((jets.reflection.value() - plain.reflection).norm(), || {
            at("r")
        });
        if jets.transmission_log_scale == 0.0 && plain.transmission_log_scale == 0.0 {
            worst_t.check(
                (jets.transmission.value() - plain.transmission).norm(),
                || at("t"),
            );
        }
        worst_eta.check(
            (jets.incident_eta.value() - plain.incident_admittance).norm()
                / plain.incident_admittance.norm(),
            || at("incident admittance"),
        );
        checked += 1;
    }
    println!("{checked} cases");
    worst_r.report();
    worst_t.report();
    worst_eta.report();
}

// ── Thickness derivatives against differences of the phase ───────────────────

/// The stencil of tmmcore's `derivatives_fd.mjs`: fourth order, step `h` in nm.
fn central(f: impl Fn(f64) -> f64, h: f64) -> f64 {
    (-f(2.0 * h) + 8.0 * f(h) - 8.0 * f(-h) + f(-2.0 * h)) / (12.0 * h)
}

#[derive(Clone, Copy)]
enum Side {
    R,
    T,
}

fn side(p: &tmmcore::PhaseDispersion, which: Side) -> Option<Phase> {
    match which {
        Side::R => p.r,
        Side::T => p.t,
    }
}

struct FdRun {
    name: &'static str,
    incident: Jet,
    layers: Vec<(Jet, f64)>,
    angle_deg: f64,
    /// Step of the differences, nm.
    step_nm: f64,
    /// Whether dTOD is held to differences. The stacks with a layer held at the
    /// phase bound carry TOD noise up to 1.2e-6 fs^3 (tmmcore's measure), more than
    /// a difference at any step resolves.
    tod: bool,
}

#[test]
fn thickness_derivatives_match_differences_of_the_phase() {
    // tmmcore's allowance: 1e-8 of max(1, |quantity|) absolute, 1e-6 relative.
    let mut worst = Worst::new("derivative against difference, fraction", 1.0);
    let k = constant(2.0, 0.6);
    let nine = |i: usize| {
        if i % 2 == 1 {
            (constant(1.4375, 0.0), 97.5)
        } else {
            (constant(2.25, 0.0), 62.25)
        }
    };
    let clamped = |copies: usize| {
        let mut rows = vec![(constant(2.35, 0.0005), 110.0)];
        rows.extend(std::iter::repeat_n((k, 20_000.0), copies));
        rows.push((constant(1.46, 0.0), 90.0));
        rows
    };
    let runs = [
        FdRun {
            name: "one clamped layer",
            incident: constant(1.0, 0.0),
            layers: clamped(1),
            angle_deg: 30.0,
            step_nm: 0.25,
            tod: false,
        },
        FdRun {
            name: "six clamped layers",
            incident: constant(1.0, 0.0),
            layers: clamped(6),
            angle_deg: 30.0,
            step_nm: 0.25,
            tod: false,
        },
        FdRun {
            name: "nine dielectric layers at 0 degrees",
            incident: constant(1.0, 0.0),
            layers: (0..9).map(nine).collect(),
            angle_deg: 0.0,
            step_nm: 0.01,
            tod: true,
        },
        FdRun {
            name: "nine dielectric layers at 60 degrees",
            incident: constant(1.0, 0.0),
            layers: (0..9).map(nine).collect(),
            angle_deg: 60.0,
            step_nm: 0.01,
            tod: true,
        },
        FdRun {
            name: "nine dielectric layers, absorbing incident medium",
            incident: constant(1.5, 0.015625),
            layers: (0..9).map(nine).collect(),
            angle_deg: 60.0,
            step_nm: 0.01,
            tod: true,
        },
    ];
    let substrate = constant(1.52, 0.0);
    for run in &runs {
        for wavelength in [550.0, 1064.0] {
            for pol in [Polarization::S, Polarization::P] {
                let with = |bump: Option<(usize, f64)>| {
                    stack(
                        run.incident,
                        substrate,
                        run.layers
                            .iter()
                            .enumerate()
                            .map(|(j, (index, d))| {
                                let extra = bump.map_or(0.0, |(k, h)| if k == j { h } else { 0.0 });
                                layer(*index, d + extra)
                            })
                            .collect(),
                    )
                };
                let base_stack = with(None);
                let jacobian =
                    phase_thickness_jacobian(wavelength, run.angle_deg, pol, None, &base_stack)
                        .expect("valid");
                let plain = phase_dispersion(wavelength, run.angle_deg, pol, None, &base_stack)
                    .expect("valid");
                for which in [Side::R, Side::T] {
                    // t is held where |t|^2 is inside the double range: through six
                    // clamped layers it is 1e-736 at 550 nm.
                    let Some(base) = side(&plain, which).filter(|b| b.magnitude_squared > 0.0)
                    else {
                        continue;
                    };
                    let analytic = match which {
                        Side::R => jacobian.r.as_ref(),
                        Side::T => jacobian.t.as_ref(),
                    }
                    .expect("defined where the plain value is")
                    .derivatives
                    .clone();
                    let at = |layer: usize, what: &str| {
                        format!(
                            "{} {wavelength} nm {pol:?} {} {what}[{layer}]",
                            run.name,
                            if matches!(which, Side::R) { "r" } else { "t" }
                        )
                    };
                    let quantity = |bump: (usize, f64)| {
                        let d = phase_dispersion(
                            wavelength,
                            run.angle_deg,
                            pol,
                            None,
                            &with(Some(bump)),
                        )
                        .expect("valid");
                        side(&d, which).expect("defined")
                    };
                    for j in 0..run.layers.len() {
                        // tmmcore's allowance: 1e-8 of max(1, |quantity|) plus 1e-6 of
                        // the difference quotient.
                        let mut check = |got: f64, want: f64, quantity_value: f64, what: &str| {
                            let allowed = 1e-8 * quantity_value.abs().max(1.0) + 1e-6 * want.abs();
                            worst.check((got - want).abs() / allowed, || at(j, what));
                        };
                        let fd = |read: &dyn Fn(Phase) -> f64| {
                            central(|h| read(quantity((j, h))), run.step_nm)
                        };
                        check(
                            analytic.phase_deg[j],
                            central(
                                |h| wrap(quantity((j, h)).phase_rad - base.phase_rad) * 180.0 / PI,
                                run.step_nm,
                            ),
                            base.phase_deg,
                            "d phase",
                        );
                        check(analytic.gd[j], fd(&|p| p.gd), base.gd, "d GD");
                        check(analytic.gdd[j], fd(&|p| p.gdd), base.gdd, "d GDD");
                        if run.tod {
                            check(analytic.tod[j], fd(&|p| p.tod), base.tod, "d TOD");
                        }
                        check(
                            analytic.log_magnitude_squared[j],
                            fd(&|p| p.magnitude_squared.ln()),
                            base.magnitude_squared.ln(),
                            "d ln|c|^2",
                        );
                    }
                }
            }
        }
    }
    worst.report();
}

// ── The delays against differences in angular frequency ──────────────────────

/// `A + B / lambda^2 + C / lambda^4 + i k` as a jet in angular frequency, built
/// by the jet arithmetic at the wavelength `2 pi c / omega`.
fn cauchy(omega: f64, lambda_nm: f64, [a, b, c4, k]: [f64; 4]) -> Jet {
    let wavelength = Jet::wavelength_of_omega(lambda_nm, omega);
    let inverse_square = (wavelength * wavelength).reciprocal();
    constant(a, k) + inverse_square.scale(b) + (inverse_square * inverse_square).scale(c4)
}

/// The two-material stack of the checks: air over a lossy five-layer stack on a
/// Cauchy glass, every index rebuilt at the frequency asked for.
fn dispersive_stack(omega: f64) -> (f64, JetStack) {
    let lambda_nm = 2.0 * PI * tmmcore::C_NM_PER_FS / omega;
    let high = [2.25, 2.4e4, 1.1e9, 0.0005];
    let low = [1.44, 3.6e3, 2.0e8, 0.0];
    let lossy = [1.85, 1.2e4, 0.0, 0.02];
    let glass = [1.5, 4.2e3, 0.0, 0.0];
    let rows = [
        (high, 120.0),
        (lossy, 45.0),
        (low, 180.0),
        (lossy, 30.0),
        (high, 95.0),
    ];
    let jets = rows
        .iter()
        .map(|(material, d)| layer(cauchy(omega, lambda_nm, *material), *d))
        .collect();
    (
        lambda_nm,
        stack(constant(1.0, 0.0), cauchy(omega, lambda_nm, glass), jets),
    )
}

#[test]
fn delays_match_differences_in_angular_frequency() {
    // The stack varies on a scale of a few hundredths of a rad/fs (a resonance in
    // p at 800 nm has TOD of 1e5 fs^3), so a fourth-order stencil of step 2e-4
    // rad/fs truncates near (2e-4 / 0.03)^4 = 2e-9 relative, and the phase carries
    // round-off of 1e-16 over the step, 5e-13. Each order is held to 1e-6 of
    // max(1, its size) in fs^q.
    let mut worst = Worst::new("delay against difference, fraction", 1.0);
    let step = 2e-4;
    for wavelength in [500.0, 800.0] {
        let omega0 = omega_from_wavelength_nm(wavelength);
        for angle in [0.0, 40.0] {
            for pol in [Polarization::S, Polarization::P] {
                let at_omega = |omega: f64| {
                    let (lambda, s) = dispersive_stack(omega);
                    phase_dispersion(lambda, angle, pol, Some(omega), &s).expect("valid")
                };
                let base = at_omega(omega0);
                for which in [Side::R, Side::T] {
                    let value = |omega: f64| side(&at_omega(omega), which).expect("defined");
                    let b = side(&base, which).expect("defined");
                    let slope = |read: &dyn Fn(Phase) -> f64| {
                        (-read(value(omega0 + 2.0 * step)) + 8.0 * read(value(omega0 + step))
                            - 8.0 * read(value(omega0 - step))
                            + read(value(omega0 - 2.0 * step)))
                            / (12.0 * step)
                    };
                    let phase_slope = (-wrap(value(omega0 + 2.0 * step).phase_rad - b.phase_rad)
                        + 8.0 * wrap(value(omega0 + step).phase_rad - b.phase_rad)
                        - 8.0 * wrap(value(omega0 - step).phase_rad - b.phase_rad)
                        + wrap(value(omega0 - 2.0 * step).phase_rad - b.phase_rad))
                        / (12.0 * step);
                    let at = |what: &str| format!("{wavelength} nm {angle} deg {pol:?} {what}");
                    let mut check = |got: f64, want: f64, what: &str| {
                        worst.check((got - want).abs() / (1e-6 * got.abs().max(1.0)), || {
                            at(what)
                        });
                    };
                    // phase_rad is Macleod's phase, so GD = -d(phase)/d(omega).
                    check(b.gd, -phase_slope, "GD from the phase");
                    check(b.gdd, slope(&|p| p.gd), "GDD from GD");
                    check(b.tod, slope(&|p| p.gdd), "TOD from GDD");
                }
            }
        }
    }
    worst.report();
}

// ── What the call refuses, and the coefficient that is exactly zero ──────────

#[test]
fn refuses_what_has_no_phase() {
    let glass = constant(1.52, 0.0);
    let film = vec![layer(constant(2.3, 0.0), 80.0)];
    let ok = stack(constant(1.0, 0.0), glass, film.clone());
    let call = |wavelength: f64, angle: f64, omega: Option<f64>, s: &JetStack| {
        phase_dispersion(wavelength, angle, Polarization::S, omega, s)
    };
    assert!(call(550.0, 0.0, None, &ok).is_ok());
    assert_eq!(
        call(0.0, 0.0, None, &ok),
        Err(TmmError::InvalidWavelength(0.0))
    );
    assert!(matches!(
        call(f64::NAN, 0.0, None, &ok),
        Err(TmmError::InvalidWavelength(_))
    ));
    assert_eq!(
        call(550.0, f64::INFINITY, None, &ok),
        Err(TmmError::InvalidAngle(f64::INFINITY))
    );
    assert_eq!(
        call(550.0, 0.0, Some(-1.0), &ok),
        Err(TmmError::InvalidFrequency(-1.0))
    );
    let mut bad = ok.clone();
    bad.substrate = constant(f64::NAN, 0.0);
    assert!(matches!(
        call(550.0, 0.0, None, &bad),
        Err(TmmError::InvalidIndex(_))
    ));
    let mut infinite = ok.clone();
    infinite.layers[0].thickness_nm = f64::INFINITY;
    assert_eq!(
        call(550.0, 0.0, None, &infinite),
        Err(TmmError::InvalidThickness(0))
    );
}

#[test]
fn a_coefficient_that_is_exactly_zero_has_no_phase() {
    // Nothing between two equal media: no reflection at all, and t is 1.
    let medium = constant(1.5, 0.0);
    let p = phase_dispersion(
        550.0,
        0.0,
        Polarization::S,
        None,
        &stack(medium, medium, vec![]),
    )
    .expect("valid");
    assert!(p.r.is_none());
    let t = p.t.expect("t is 1");
    assert_eq!(
        (t.phase_rad, t.gd, t.gdd, t.tod, t.magnitude_squared),
        (0.0, 0.0, 0.0, 0.0, 1.0)
    );
}

#[test]
fn a_layer_of_no_thickness_is_absent_from_the_values_and_present_in_the_jacobian() {
    let air = constant(1.0, 0.0);
    let glass = constant(1.52, 0.0);
    let with = stack(
        air,
        glass,
        vec![
            layer(constant(2.3, 0.0), 80.0),
            layer(constant(1.4, 0.0), 0.0),
        ],
    );
    let without = stack(air, glass, vec![layer(constant(2.3, 0.0), 80.0)]);
    let a = phase_dispersion(600.0, 20.0, Polarization::P, None, &with).expect("valid");
    let b = phase_dispersion(600.0, 20.0, Polarization::P, None, &without).expect("valid");
    assert_eq!(a, b);
    let jacobian =
        phase_thickness_jacobian(600.0, 20.0, Polarization::P, None, &with).expect("valid");
    let derivatives = jacobian.r.expect("r").derivatives;
    // A layer grown from nothing changes the phase: its derivative is not zero.
    assert!(derivatives.phase_deg[1].abs() > 1e-6);
}
