//! The linear algebra of the second-order steps against the JavaScript app's on random problems
//! (recorded by `tools/reference/linalg.mjs`): the Cholesky solve, the Steihaug conjugate
//! gradient, the box-constrained quadratic program with its Cauchy point, and the trust-region
//! step. The two programs run the same arithmetic in the same order, so they agree to rounding.

use crate::linalg::{
    box_cauchy_point, box_qp_value, cholesky_solve, mat_vec, solve_box_qp, steihaug_cg,
};
use crate::trust_step::box_trust_step;
use serde::Deserialize;
use std::path::PathBuf;

#[derive(Deserialize)]
struct File {
    cholesky: Vec<Cholesky>,
    steihaug: Vec<Steihaug>,
    #[serde(rename = "box")]
    box_qp: Vec<BoxCase>,
    trust: Vec<Trust>,
}

#[derive(Deserialize)]
struct Cholesky {
    a: Vec<Vec<f64>>,
    b: Vec<f64>,
    x: Option<Vec<f64>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Steihaug {
    h: Vec<Vec<f64>>,
    g: Vec<f64>,
    delta: f64,
    max_iter: usize,
    z: Vec<f64>,
}

#[derive(Deserialize)]
struct Qp {
    delta: Vec<f64>,
    converged: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoxCase {
    h: Vec<Vec<f64>>,
    g: Vec<f64>,
    lo: Vec<f64>,
    hi: Vec<f64>,
    qp: Option<Qp>,
    cauchy: Vec<f64>,
    cauchy_value: f64,
}

#[derive(Deserialize)]
struct Trust {
    b: Vec<Vec<f64>>,
    g: Vec<f64>,
    lo: Vec<f64>,
    hi: Vec<f64>,
    delta: f64,
    s: Vec<f64>,
    q: f64,
}

fn data() -> File {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join("linalg.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap()
}

/// The largest difference of two vectors over the larger of the largest entry of the reference
/// and 1.
fn miss(got: &[f64], want: &[f64]) -> f64 {
    assert_eq!(got.len(), want.len());
    let size = want.iter().fold(1.0_f64, |m, v| m.max(v.abs()));
    got.iter()
        .zip(want)
        .fold(0.0_f64, |m, (g, w)| m.max((g - w).abs()))
        / size
}

/// Both programs sum in the same order, so they differ by rounding alone, which a few thousand
/// operations on 20 variables keep under this.
const TOLERANCE: f64 = 1e-12;

#[test]
fn the_cholesky_solve_is_the_javascript_apps() {
    let mut worst = 0.0_f64;
    for case in &data().cholesky {
        match (&case.x, cholesky_solve(&case.a, &case.b)) {
            (None, None) => {}
            (Some(want), Some(got)) => worst = worst.max(miss(&got, want)),
            (want, got) => panic!("one refuses and the other does not: {want:?} against {got:?}"),
        }
    }
    println!("  Cholesky worst {worst:.1e} of {TOLERANCE:.0e}");
    assert!(worst <= TOLERANCE);
}

#[test]
fn the_steihaug_step_is_the_javascript_apps() {
    let mut worst = 0.0_f64;
    for case in &data().steihaug {
        let mut hvp = |v: &[f64]| mat_vec(&case.h, v);
        let got = steihaug_cg(&mut hvp, &case.g, case.delta, case.max_iter);
        worst = worst.max(miss(&got, &case.z));
    }
    println!("  Steihaug worst {worst:.1e} of {TOLERANCE:.0e}");
    assert!(worst <= TOLERANCE);
}

#[test]
fn the_box_qp_and_its_cauchy_point_are_the_javascript_apps() {
    let (mut worst, mut solved, mut capped) = (0.0_f64, 0, 0);
    for case in &data().box_qp {
        let got = solve_box_qp(&case.h, &case.g, &case.lo, &case.hi);
        match (&case.qp, got) {
            (None, None) => {}
            (Some(want), Some(got)) => {
                assert_eq!(got.converged, want.converged);
                worst = worst.max(miss(&got.delta, &want.delta));
                solved += 1;
                capped += usize::from(!got.converged);
            }
            _ => panic!("one refuses and the other does not"),
        }
        let cauchy = box_cauchy_point(&case.h, &case.g, &case.lo, &case.hi);
        worst = worst.max(miss(&cauchy, &case.cauchy));
        let value = box_qp_value(&case.h, &case.g, &cauchy);
        worst = worst.max((value - case.cauchy_value).abs() / case.cauchy_value.abs().max(1.0));
    }
    println!("  box QP worst {worst:.1e} of {TOLERANCE:.0e}, {solved} solved, {capped} capped");
    assert!(worst <= TOLERANCE && solved >= 40);
}

#[test]
fn the_trust_region_step_is_the_javascript_apps() {
    let mut worst = 0.0_f64;
    for case in &data().trust {
        let step = box_trust_step(&case.b, &case.g, &case.lo, &case.hi, case.delta);
        worst = worst.max(miss(&step.s, &case.s));
        worst = worst.max((step.q - case.q).abs() / case.q.abs().max(1.0));
    }
    println!("  trust-region step worst {worst:.1e} of {TOLERANCE:.0e}");
    assert!(worst <= TOLERANCE);
}
