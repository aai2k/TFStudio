//! The jet arithmetic against closed-form derivatives (the checks of tmmcore's
//! `tests/jets.mjs`, written here with complex arithmetic of this test's own) and
//! against what tmmcore's JavaScript computes for every operation.

mod common;

use common::{Worst, complex, data};
use num_complex::Complex64;
use serde::Deserialize;
use std::collections::BTreeMap;
use tmmcore::{JET_ORDER, Jet};

const fn c(re: f64, im: f64) -> Complex64 {
    Complex64::new(re, im)
}

fn real(re: f64) -> Complex64 {
    c(re, 0.0)
}

/// The jet of the variable itself at `z0`: value `z0`, first derivative 1.
fn variable(z0: Complex64) -> Jet {
    Jet::from_derivatives(z0, real(1.0), c(0.0, 0.0), c(0.0, 0.0))
}

/// Derivatives of the function each operation stands for, from `f(z0)` and the
/// analytic derivatives, compared as in tmmcore: relative to `max(1, |want|)`.
fn derivatives_are(jet: &Jet, expected: [Complex64; 4], label: &str, worst: &mut Worst) {
    for (order, (got, want)) in jet.derivatives().into_iter().zip(expected).enumerate() {
        let size = want.norm().max(1.0);
        worst.check((got - want).norm() / size, || {
            format!("{label}, derivative {order}")
        });
    }
}

fn exp(z: Complex64) -> Complex64 {
    z.exp()
}

fn ln(z: Complex64) -> Complex64 {
    z.ln()
}

fn pow(z: Complex64, p: f64) -> Complex64 {
    exp(ln(z) * p)
}

#[test]
fn every_operation_gives_the_closed_form_derivatives() {
    // tmmcore's tolerance: the jets and the closed forms are different
    // arrangements of the same arithmetic, so they differ by round-off.
    let mut worst = Worst::new("derivative, relative to max(1, |f|)", 1e-13);
    for z0 in [c(1.3, 0.4), c(2.1, -0.7)] {
        let x = variable(z0);
        let at = |what: &str| format!("{what} at {z0}");
        let z2 = z0 * z0;
        let z3 = z2 * z0;
        let z4 = z3 * z0;
        let one = real(1.0);

        derivatives_are(
            &(x.scale(3.0) + Jet::constant(real(1.0)) - Jet::constant(c(0.5, 2.0))),
            [z0 * 3.0 + c(0.5, -2.0), real(3.0), real(0.0), real(0.0)],
            &at("3z + 1 - (0.5 + 2i)"),
            &mut worst,
        );
        derivatives_are(
            &(x * (x * x)),
            [z3, z2 * 3.0, z0 * 6.0, real(6.0)],
            &at("z^3"),
            &mut worst,
        );
        derivatives_are(
            &x.reciprocal(),
            [one / z0, -(one / z2), real(2.0) / z3, real(-6.0) / z4],
            &at("1/z"),
            &mut worst,
        );
        {
            // (z + 2) / (z - 0.5) = 1 + 2.5 / (z - 0.5)
            let w = z0 - real(0.5);
            let (w2, w3) = (w * w, w * w * w);
            let w4 = w3 * w;
            derivatives_are(
                &((x + Jet::constant(real(2.0))) / (x - Jet::constant(real(0.5)))),
                [
                    one + real(2.5) / w,
                    real(-2.5) / w2,
                    real(5.0) / w3,
                    real(-15.0) / w4,
                ],
                &at("(z + 2)/(z - 0.5)"),
                &mut worst,
            );
        }
        derivatives_are(
            &x.sqrt(),
            [
                pow(z0, 0.5),
                pow(z0, -0.5) * 0.5,
                pow(z0, -1.5) * -0.25,
                pow(z0, -2.5) * 0.375,
            ],
            &at("sqrt z"),
            &mut worst,
        );
        derivatives_are(&x.exp(), [exp(z0); 4], &at("exp z"), &mut worst);
        derivatives_are(
            &x.ln(),
            [ln(z0), one / z0, -(one / z2), real(2.0) / z3],
            &at("log z"),
            &mut worst,
        );
        {
            let p = 2.5;
            derivatives_are(
                &x.powf(p),
                [
                    pow(z0, p),
                    pow(z0, p - 1.0) * p,
                    pow(z0, p - 2.0) * (p * (p - 1.0)),
                    pow(z0, p - 3.0) * (p * (p - 1.0) * (p - 2.0)),
                ],
                &at("z^2.5"),
                &mut worst,
            );
        }
        let (sin_jet, cos_jet) = x.sin_cos();
        let (s, co) = (z0.sin(), z0.cos());
        derivatives_are(&sin_jet, [s, co, -s, -co], &at("sin z"), &mut worst);
        derivatives_are(&cos_jet, [co, -s, -co, s], &at("cos z"), &mut worst);
        derivatives_are(&x.sin(), [s, co, -s, -co], &at("Jet::sin"), &mut worst);
        derivatives_are(&x.cos(), [co, -s, -co, s], &at("Jet::cos"), &mut worst);
    }

    // The chain rule, real: f(y) = y^3 given by its derivatives at y0 = e^x0, so
    // f(e^x) = e^(3x), whose n-th derivative is 3^n e^(3x).
    let x0 = 0.7_f64;
    let y0 = x0.exp();
    let inner = Jet::from_derivatives(real(x0), real(1.0), real(0.0), real(0.0)).exp();
    let e3 = (3.0 * x0).exp();
    derivatives_are(
        &Jet::compose(real(y0.powi(3)), [3.0 * y0 * y0, 6.0 * y0, 6.0], &inner),
        [real(e3), real(3.0 * e3), real(9.0 * e3), real(27.0 * e3)],
        "y^3 of e^x",
        &mut worst,
    );

    // lambda(w) = 2 pi c / w: lambda' = -lambda / w, lambda'' = 2 lambda / w^2,
    // lambda''' = -6 lambda / w^3.
    let (lambda, omega) = (632.8_f64, 2.9766_f64);
    derivatives_are(
        &Jet::wavelength_of_omega(lambda, omega),
        [
            real(lambda),
            real(-lambda / omega),
            real(2.0 * lambda / omega.powi(2)),
            real(-6.0 * lambda / omega.powi(3)),
        ],
        "lambda(w)",
        &mut worst,
    );
    worst.report();
}

#[test]
fn helpers_move_parts_between_jets_and_guard_the_range() {
    let real_jet = Jet::from_derivatives(real(1.5), real(2.0), real(3.0), real(4.0));
    let imaginary = Jet::from_derivatives(real(0.25), real(-1.0), real(0.5), real(6.0));
    let both = Jet::with_imaginary_part(&real_jet, &imaginary);
    assert_eq!(
        both.derivatives(),
        [c(1.5, 0.25), c(2.0, -1.0), c(3.0, 0.5), c(4.0, 6.0)]
    );
    assert_eq!(
        both.real_part().derivatives(),
        [real(1.5), real(2.0), real(3.0), real(4.0)]
    );
    assert_eq!(real_jet.clamp_real_minimum(2.0), Jet::constant(real(2.0)));
    assert_eq!(real_jet.clamp_real_minimum(1.0), real_jet);

    let lossy = Jet::from_derivatives(c(1.0, 80.0), c(2.0, 3.0), c(0.0, 0.0), c(0.0, 0.0));
    assert_eq!(
        lossy.clamp_imaginary(50.0).0,
        [c(1.0, 50.0), c(2.0, 0.0), c(0.0, 0.0), c(0.0, 0.0)]
    );
    let gain = Jet::from_derivatives(c(1.0, -80.0), c(2.0, 3.0), c(0.0, 0.0), c(0.0, 0.0));
    assert_eq!(gain.clamp_imaginary(50.0).0[0], c(1.0, -50.0));
    assert_eq!(both.clamp_imaginary(50.0), both);

    assert!(both.is_finite());
    assert!(!Jet::from_derivatives(real(1.0), real(f64::NAN), real(0.0), real(0.0)).is_finite());
    assert_eq!(JET_ORDER, 3);
}

#[derive(Deserialize)]
struct File {
    inputs: BTreeMap<String, [[f64; 2]; 4]>,
    results: BTreeMap<String, [[f64; 2]; 4]>,
}

fn jet_of(coefficients: &[[f64; 2]; 4]) -> Jet {
    Jet(coefficients.map(complex))
}

#[test]
fn operations_match_tmmcore() {
    let file: File = data("jets.json");
    let jet = |name: &str| jet_of(&file.inputs[name]);
    let (a, b, x, lossy) = (jet("a"), jet("b"), jet("x"), jet("lossy"));
    let e07 = 0.7_f64.exp();
    let got: BTreeMap<&str, Jet> = BTreeMap::from([
        ("add", a + b),
        ("subtract", a - b),
        ("scale", a.scale(-2.5)),
        ("multiply", a * b),
        ("reciprocal", a.reciprocal()),
        ("divide", a / b),
        ("sqrt", a.sqrt()),
        ("sqrt_b", b.sqrt()),
        ("exp", a.exp()),
        ("log", a.ln()),
        ("power", a.powf(2.5)),
        ("power_negative", b.powf(-0.75)),
        ("sin", a.sin()),
        ("cos", a.cos()),
        ("sin_lossy", lossy.sin()),
        ("cos_lossy", lossy.cos()),
        (
            "compose",
            Jet::compose(
                real(e07.powi(3)),
                [3.0 * e07.powi(2), 6.0 * e07, 6.0],
                &Jet::from_derivatives(real(0.7), real(1.0), real(0.0), real(0.0)).exp(),
            ),
        ),
        (
            "wavelength_of_omega",
            Jet::wavelength_of_omega(632.8, 2.9766),
        ),
        (
            "with_imaginary_part",
            Jet::with_imaginary_part(
                &x,
                &Jet::from_derivatives(real(0.25), real(-1.0), real(0.5), real(6.0)),
            ),
        ),
        ("real_part", a.real_part()),
        ("clamp_imaginary", lossy.clamp_imaginary(50.0)),
        ("clamp_real_minimum_bites", x.clamp_real_minimum(2.0)),
        ("clamp_real_minimum_kept", x.clamp_real_minimum(0.5)),
    ]);
    assert_eq!(
        got.len(),
        file.results.len(),
        "an operation is not compared"
    );

    // The same arithmetic on different libm functions (`hypot`, `atan2`, `exp`,
    // `sin`, `cosh`), so round-off apart; relative to the larger of the value and 1
    // because a coefficient can sit near zero beside large ones. The limit is about
    // twenty times the worst difference seen.
    let mut worst = Worst::new("coefficient, relative to max(1, |value|)", 1e-14);
    for (name, want) in &file.results {
        let have = got
            .get(name.as_str())
            .unwrap_or_else(|| panic!("{name}: not compared"));
        for (order, (g, w)) in have.0.iter().zip(want).enumerate() {
            let w = complex(*w);
            worst.check((g - w).norm() / w.norm().max(1.0), || {
                format!("{name} coefficient {order}")
            });
        }
    }
    worst.report();
}
