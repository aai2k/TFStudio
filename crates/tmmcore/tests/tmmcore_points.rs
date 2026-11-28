//! R, T, A, r and t at one wavelength against tmmcore's JavaScript, on the cases
//! of tmmcore's own tests: absorbing, dispersive-free stacks at oblique
//! incidence, an absorbing incident medium, layers past the opaque bound,
//! grazing incidence, the exact critical angle and layers of invalid thickness.

mod common;

use common::{Worst, complex, data, relative, relative_complex};
use serde::Deserialize;
use tmmcore::{Layer, Polarization, Stack, coefficients};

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
    reflectance: f64,
    transmittance: f64,
    absorptance: f64,
    r: Option<[f64; 2]>,
    t: Option<[f64; 2]>,
    t_log_scale: f64,
    incident_admittance: Option<[f64; 2]>,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: [f64; 2],
    thickness_nm: Option<f64>,
}

#[test]
fn points_match_tmmcore() {
    // Both sides are the same arithmetic on different libm functions, so they
    // differ by round-off. Each tolerance is the worst difference over these
    // cases, rounded up to a power of ten, times ten (the rule tmmcore's own
    // validation uses), except T and t, which take tmmcore's 1e-12 relative: the
    // worst of them sits in the 10 um evanescent air gap, where cosh and sinh of
    // an imaginary phase near 50 multiply the round-off of the phase.
    let mut power_r = Worst::new("R, absolute", 1e-13);
    let mut power_a = Worst::new("A, absolute", 1e-13);
    // T goes down to 1e-166 through opaque metal, so it is held relative to itself.
    let mut power_t = Worst::new("T, relative", 1e-12);
    // |r| <= 1 for the passive stacks here, so r is held absolutely.
    let mut r_err = Worst::new("r, absolute", 1e-13);
    let mut t_err = Worst::new("t, relative", 1e-12);
    let mut eta_err = Worst::new("incident admittance, relative", 1e-14);
    // The log scale is |Im delta| - 50 summed over held layers, of order 100, so
    // it carries about 100 times the relative error of one phase.
    let mut scale_err = Worst::new("log scale, absolute", 1e-12);

    let file: File = data("tmmcore.json");
    for case in &file.cases {
        let layers: Vec<Layer> = case
            .layers
            .iter()
            .map(|l| Layer {
                index: complex(l.index),
                thickness_nm: l.thickness_nm.unwrap_or(f64::NAN),
            })
            .collect();
        let stack = Stack {
            incident: complex(case.incident),
            substrate: complex(case.substrate),
            layers: &layers,
        };
        let pol = match case.polarization.as_str() {
            "s" => Polarization::S,
            "p" => Polarization::P,
            other => panic!("{}: polarization {other}", case.name),
        };
        let got = coefficients(case.wavelength_nm, case.angle_deg, pol, &stack)
            .unwrap_or_else(|e| panic!("{}: {e}", case.name));
        let at = || case.name.clone();

        power_r.check((got.rta.reflectance - case.reflectance).abs(), at);
        power_a.check((got.rta.absorptance - case.absorptance).abs(), at);
        power_t.check(relative(got.rta.transmittance, case.transmittance), at);
        scale_err.check((got.transmission_log_scale - case.t_log_scale).abs(), at);
        if let Some(r) = case.r {
            r_err.check((got.reflection - complex(r)).norm(), at);
        }
        if let Some(t) = case.t {
            t_err.check(relative_complex(got.transmission, complex(t)), at);
        }
        if let Some(eta) = case.incident_admittance {
            eta_err.check(relative_complex(got.incident_admittance, complex(eta)), at);
        }
    }

    println!("{} points against tmmcore.json", file.cases.len());
    for w in [
        &power_r, &power_a, &power_t, &r_err, &t_err, &eta_err, &scale_err,
    ] {
        w.report();
    }
}
