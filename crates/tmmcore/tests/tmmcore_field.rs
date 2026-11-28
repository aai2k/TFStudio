//! The electric field through a stack against what the JavaScript TFStudio's
//! `computeEFieldProfile` gives, and against checks that share nothing with it.
//! `tools/reference/field.mjs` records the profiles.
//!
//! Independent of the recorded numbers:
//!
//! - the field at the substrate end of the stack is the transmitted one, so its
//!   tangential `|E|^2` is `|t|^2 |cos theta_0|^2` (p) or `|t|^2` (s), with `t` from the
//!   plain kernel, which does not sample the field at all;
//! - a bare substrate at normal incidence has `|E|^2 = 4 n_0^2 / (n_0 + n_s)^2`
//!   (Macleod Eq. 2.84 for `t`: `t = 2 n_0 / (n_0 + n_s)`);
//! - s-polarized light has no component normal to the layers, nor has p at normal
//!   incidence, and the resultant is never smaller than the tangential part nor
//!   larger than the sum of the two;
//! - a sample count of `points` per layer gives `points + 1` samples in the first
//!   layer and `points` in each after it, and the depths rise.

mod common;

use common::{Worst, complex, data, fraction_of_allowed};
use num_complex::Complex64;
use serde::Deserialize;
use tmmcore::{FieldProfile, Layer, Polarization, Stack, coefficients, field_profile};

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
    points_per_layer: usize,
    z_nm: Vec<Option<f64>>,
    e2: Vec<Option<f64>>,
    e2_tangential: Vec<Option<f64>>,
    e2_normal: Vec<Option<f64>>,
    layer_bounds_nm: Vec<Option<f64>>,
    layer_count: usize,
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

fn profile(case: &Case) -> FieldProfile {
    let layers = layers_of(case);
    field_profile(
        case.wavelength_nm,
        case.angle_deg,
        pol_of(&case.polarization),
        &Stack {
            incident: complex(case.incident),
            substrate: complex(case.substrate),
            layers: &layers,
        },
        case.points_per_layer,
    )
    .expect("valid stack")
}

#[test]
fn matches_the_javascript() {
    // The profile and the JavaScript repeat the same arithmetic, so what differs is the
    // platform's libm: the worst difference seen is about 2e-13 relative, and the
    // allowance is that rounded up to a power of ten, times ten. Fields run down to
    // 1e-300 behind an opaque layer, so the floor is far below anything a value reads.
    let mut worst = Worst::new("|E|^2, fraction of the allowance", 1.0);
    let file: File = data("field.json");
    let mut samples = 0;
    for case in &file.cases {
        let got = profile(case);
        assert_eq!(got.layer_count, case.layer_count, "{}", case.name);
        assert_eq!(got.z_nm.len(), case.z_nm.len(), "{}: samples", case.name);
        let columns = [
            ("z", &got.z_nm, &case.z_nm),
            ("|E|^2", &got.e2, &case.e2),
            ("|E_t|^2", &got.e2_tangential, &case.e2_tangential),
            ("|E_n|^2", &got.e2_normal, &case.e2_normal),
            ("bounds", &got.layer_bounds_nm, &case.layer_bounds_nm),
        ];
        for (what, g, w) in columns {
            assert_eq!(g.len(), w.len(), "{}: {what}", case.name);
            for (i, (&g, w)) in g.iter().zip(w).enumerate() {
                let want = w.unwrap_or(f64::NAN);
                samples += 1;
                let fraction = if g.is_nan() && want.is_nan() || g == want {
                    0.0
                } else {
                    fraction_of_allowed(g, want, 1e-300, 1e-11)
                };
                worst.check(fraction, || format!("{} {what}[{i}]", case.name));
            }
        }
    }
    println!("{} profiles, {samples} values", file.cases.len());
    worst.report();
}

/// `|t|^2` from the plain kernel: the transmission coefficient as held, scaled back.
fn transmitted_amplitude_squared(case: &Case) -> f64 {
    let layers = layers_of(case);
    let c = coefficients(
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
    c.transmission.norm_sqr() * (-2.0 * c.transmission_log_scale).exp()
}

#[test]
fn the_field_at_the_substrate_is_the_transmitted_one() {
    let file: File = data("field.json");
    let mut worst = Worst::new(
        "tangential |E|^2 at the substrate against |t|^2, relative",
        1e-11,
    );
    let mut checked = 0;
    for case in &file.cases {
        let got = profile(case);
        // A stack with a layer past the opaque bound has |t|^2 below anything the held
        // coefficient carries; and a medium with no cos(theta_0) at all has no profile.
        let t2 = transmitted_amplitude_squared(case);
        if t2 < 1e-200 || !t2.is_finite() {
            continue;
        }
        let a = case.angle_deg.to_radians();
        let incident = complex(case.incident);
        // The field is on the tangential part of the incident beam: for p that is
        // |cos theta_0| of the whole of it, and for a medium that absorbs the cosine
        // is the complex one, which the profile takes from the real invariant; leave
        // that case to the JavaScript comparison.
        if incident.im != 0.0 {
            continue;
        }
        let cos0 = match pol_of(&case.polarization) {
            Polarization::P => a.cos() * a.cos(),
            Polarization::S => 1.0,
        };
        let want = t2 * cos0;
        let last = *got.e2_tangential.last().unwrap();
        worst.check((last - want).abs() / want, || case.name.clone());
        checked += 1;
    }
    worst.report();
    assert!(checked > 60, "{checked}");
}

#[test]
fn a_bare_substrate_has_the_field_of_its_fresnel_coefficient() {
    let (n0, ns) = (1.0, 1.52);
    let p = field_profile(
        550.0,
        0.0,
        Polarization::S,
        &Stack {
            incident: Complex64::new(n0, 0.0),
            substrate: Complex64::new(ns, 0.0),
            layers: &[],
        },
        8,
    )
    .unwrap();
    assert_eq!(p.z_nm, vec![0.0]);
    let want = 4.0 * n0 * n0 / ((n0 + ns) * (n0 + ns));
    assert!((p.e2[0] - want).abs() < 1e-14, "{} against {want}", p.e2[0]);
    assert_eq!(p.e2_normal, vec![0.0]);
    assert_eq!(p.layer_count, 0);
}

#[test]
fn only_oblique_p_light_has_a_field_normal_to_the_layers() {
    let file: File = data("field.json");
    let mut oblique_p = 0;
    for case in &file.cases {
        let got = profile(case);
        let normal_free = case.polarization == "s" || case.angle_deg == 0.0;
        for (i, &normal) in got.e2_normal.iter().enumerate() {
            if normal_free {
                assert_eq!(normal, 0.0, "{} sample {i}", case.name);
                assert_eq!(got.e2[i], got.e2_tangential[i], "{} sample {i}", case.name);
            }
            // The semi-major axis is at least the larger component and at most both.
            if got.e2[i].is_finite() {
                let (t, n) = (got.e2_tangential[i], normal);
                assert!(
                    got.e2[i] >= t.max(n) * (1.0 - 1e-12) - 1e-300,
                    "{} sample {i}",
                    case.name
                );
                assert!(
                    got.e2[i] <= (t + n) * (1.0 + 1e-12) + 1e-300,
                    "{} sample {i}",
                    case.name
                );
            }
        }
        if !normal_free && got.e2_normal.iter().any(|&n| n > 0.0) {
            oblique_p += 1;
        }
    }
    assert!(
        oblique_p > 10,
        "{oblique_p} oblique p profiles with a normal component"
    );
}

#[test]
fn the_samples_are_laid_out_as_the_window_expects() {
    let file: File = data("field.json");
    for case in file.cases.iter().filter(|c| c.layer_count > 0) {
        let got = profile(case);
        let points = case.points_per_layer.max(2);
        assert_eq!(
            got.z_nm.len(),
            case.layer_count * points + 1,
            "{}: one more than a point per layer",
            case.name
        );
        assert!(
            got.z_nm.windows(2).all(|w| w[0] < w[1]),
            "{}: depths rise",
            case.name
        );
        assert_eq!(got.z_nm[0], 0.0);
        let total = *got.layer_bounds_nm.last().unwrap();
        assert!(
            (got.z_nm.last().unwrap() - total).abs() < 1e-9 * total,
            "{}",
            case.name
        );
        assert_eq!(got.layer_bounds_nm.len(), case.layer_count + 1);
    }
}
