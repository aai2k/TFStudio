//! The admittance at every interface of a stack against what the JavaScript TFStudio's
//! `tmmWithAdmittances` gives (`tools/reference/admittance.mjs` records it on the stacks
//! of `field.json`: absorbing and lossless layers, opaque ones, an evanescent gap, layers
//! of no thickness, a bare substrate), and against checks that share nothing with it.

mod common;

use common::{Worst, complex, data, relative_complex};
use num_complex::Complex64;
use serde::Deserialize;
use tmmcore::{Layer, Polarization, Stack, coefficients, interface_admittances};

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
    incident: [f64; 2],
    substrate: [f64; 2],
    layers: Vec<RecordedLayer>,
    eta0: [Option<f64>; 2],
    eta_s: [Option<f64>; 2],
    y: Vec<[Option<f64>; 2]>,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: [f64; 2],
    thickness_nm: Option<f64>,
}

fn pol_of(name: &str) -> Polarization {
    if name == "s" {
        Polarization::S
    } else {
        Polarization::P
    }
}

fn layers_of(case: &Case) -> Vec<Layer> {
    case.layers
        .iter()
        .map(|l| Layer {
            index: complex(l.index),
            thickness_nm: l.thickness_nm.unwrap_or(f64::NAN),
        })
        .collect()
}

/// A recorded value, where null is a value that was not finite.
fn value(pair: [Option<f64>; 2]) -> Complex64 {
    Complex64::new(pair[0].unwrap_or(f64::NAN), pair[1].unwrap_or(f64::NAN))
}

/// The difference of two values that may be NaN, as a fraction of the reference.
fn difference(got: Complex64, want: Complex64) -> f64 {
    if got == want || (got.re.is_nan() && want.re.is_nan()) {
        0.0
    } else {
        relative_complex(got, want)
    }
}

#[test]
fn matches_the_javascript() {
    // The admittances are the same arithmetic as the JavaScript's on the same stacks, so
    // what differs is the platform's libm and the order of two divisions. The worst
    // difference seen is about 2e-14, at a resonant interface where Y is a small
    // difference of large terms; the allowance leaves room for another libm.
    let mut worst = Worst::new("admittance, relative", 1e-12);
    let file: File = data("admittance.json");
    let mut values = 0;
    for case in &file.cases {
        let layers = layers_of(case);
        let got = interface_admittances(
            case.wavelength_nm,
            case.angle_deg,
            pol_of(&case.polarization),
            &Stack {
                incident: complex(case.incident),
                substrate: complex(case.substrate),
                layers: &layers,
            },
        )
        .expect("valid stack");
        assert_eq!(got.interfaces.len(), case.y.len(), "{}", case.name);
        let named = [
            ("incident", got.incident, value(case.eta0)),
            ("substrate", got.substrate, value(case.eta_s)),
        ];
        for (what, g, w) in named {
            values += 1;
            worst.check(difference(g, w), || format!("{} {what}", case.name));
        }
        for (i, (g, w)) in got.interfaces.iter().zip(&case.y).enumerate() {
            values += 1;
            worst.check(difference(*g, value(*w)), || {
                format!("{} Y[{i}]", case.name)
            });
        }
    }
    worst.report();
    println!("  {values} admittances in {} stacks", file.cases.len());
}

#[test]
fn the_front_admittance_gives_the_reflectance_of_the_plain_kernel() {
    // R = |(eta_0 - Y_0) / (eta_0 + Y_0)|^2 is what `coefficients` computes from the whole
    // product, so this ties the interface values to the kernel without the JavaScript.
    let file: File = data("admittance.json");
    let mut worst = Worst::new("R from Y[0], absolute", 1e-13);
    for case in &file.cases {
        let layers = layers_of(case);
        let stack = Stack {
            incident: complex(case.incident),
            substrate: complex(case.substrate),
            layers: &layers,
        };
        let pol = pol_of(&case.polarization);
        let y = interface_admittances(case.wavelength_nm, case.angle_deg, pol, &stack).unwrap();
        let front = y.interfaces[0];
        let r = (y.incident - front) / (y.incident + front);
        let want = coefficients(case.wavelength_nm, case.angle_deg, pol, &stack)
            .unwrap()
            .rta
            .reflectance;
        if r.norm_sqr().is_nan() && want.is_nan() {
            continue;
        }
        worst.check((r.norm_sqr() - want).abs(), || case.name.clone());
    }
    worst.report();
}
