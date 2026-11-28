//! The spectra a deposition passes through against what the JavaScript app's Process Exporter
//! computes for the same runs: the piece before its first layer, after each layer, and with a
//! layer part grown. The numbers are recorded by `tools/reference/process_spectra.mjs`.

mod common;

use common::{Worst, data};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_monitor::{Setup, live_spectrum, step_spectra};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    design: Value,
    setup: Value,
    lambda: Vec<f64>,
    baseline: Vec<Option<f64>>,
    steps: Vec<Vec<Option<f64>>>,
    lives: Vec<Live>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Live {
    layer_idx: usize,
    frac: f64,
    values: Vec<Option<f64>>,
}

fn same(ours: &[f64], theirs: &[Option<f64>], at: &str, worst: &mut Worst) {
    assert_eq!(ours.len(), theirs.len(), "{at}: length");
    for (i, (x, y)) in ours.iter().zip(theirs).enumerate() {
        let y = y.unwrap_or(f64::NAN);
        worst.check((x - y).abs(), || format!("{at}[{i}]: {x} here, {y} there"));
    }
}

#[test]
fn the_deposition_spectra_are_the_javascript_apps() {
    let file: File = data("process_spectra.json");
    assert!(file.cases.len() >= 20);
    let mut worst = Worst::new("T or R, absolute", 1e-12);
    let (mut steps, mut lives) = (0, 0);
    for case in &file.cases {
        let design = Design::from_json(&case.design.to_string()).unwrap();
        let setup = Setup::from_json(&case.setup);
        let ours = step_spectra(&design, &setup).unwrap();
        assert_eq!(ours.lambda, case.lambda, "{}: grid", case.name);
        same(
            &ours.baseline,
            &case.baseline,
            &format!("{} baseline", case.name),
            &mut worst,
        );
        assert_eq!(ours.steps.len(), case.steps.len(), "{}: steps", case.name);
        for (k, (x, y)) in ours.steps.iter().zip(&case.steps).enumerate() {
            same(x, y, &format!("{} step {}", case.name, k + 1), &mut worst);
            steps += 1;
        }
        for live in &case.lives {
            let values = live_spectrum(&design, &setup, live.layer_idx, live.frac).unwrap();
            same(
                &values,
                &live.values,
                &format!("{} layer {} at {}", case.name, live.layer_idx, live.frac),
                &mut worst,
            );
            lives += 1;
        }
    }
    println!(
        "{} runs, {steps} steps, {lives} partial layers",
        file.cases.len()
    );
    worst.report();
}
