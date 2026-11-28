//! The ranking of the layers by the merit's sensitivity to each, against what the JavaScript app's
//! `computeLayerSensitivity` gives for the same designs, rows and steps. The numbers are recorded
//! by `tools/reference/layer_sensitivity.mjs`.

mod common;

use common::{Worst, data};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_merit::{Operand, Perturbation, Scored, layer_sensitivity};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    design: Value,
    operands: Vec<Value>,
    options: Options,
    environments: Option<Vec<Environment>>,
    expected: Expected,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Options {
    mode: String,
    abs_delta_nm: Option<f64>,
    rel_pct: Option<f64>,
    include_locked: Option<bool>,
}

#[derive(Deserialize)]
struct Environment {
    design: Value,
    rows: Vec<usize>,
    factors: Vec<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Expected {
    rows: Vec<Row>,
    mf0: f64,
    surface_mode: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    index: usize,
    side: String,
    layer_index: usize,
    material_id: String,
    thickness: f64,
    delta_nm: f64,
    #[serde(rename = "deltaMFAbs")]
    delta_mf_abs: f64,
    #[serde(rename = "deltaMF")]
    delta_mf: f64,
    sensitivity: f64,
    locked: bool,
}

fn design_of(raw: &Value) -> Design {
    Design::from_json(&raw.to_string()).unwrap()
}

#[test]
fn the_ranking_is_the_javascript_ranking() {
    let file: File = data("layer_sensitivity.json");
    assert!(file.cases.len() >= 60);
    let mut merit = Worst::new("merit, relative", 1e-9);
    // A change of the merit is the difference of two merits a fraction of a percent apart, so it
    // carries the error of a merit at a thousand times its size. The rows that find a peak, as
    // `MXWR` does, give the wavelength to about 1e-6 nm, which sets the error of the merit.
    let mut change = Worst::new("merit change, relative", 1e-5);
    let mut share = Worst::new("sensitivity, percent", 1e-3);
    let mut layers = 0;
    let mut opposite = 0;
    for case in &file.cases {
        let design = design_of(&case.design);
        let operands: Vec<Operand> = case.operands.iter().map(Operand::from_value).collect();
        let environments: Option<Vec<Scored>> = case.environments.as_ref().map(|list| {
            list.iter()
                .map(|e| Scored {
                    design: design_of(&e.design),
                    rows: e.rows.clone(),
                    factors: e.factors.clone(),
                })
                .collect()
        });
        let perturbation = if case.options.mode == "absolute" {
            Perturbation::Absolute(case.options.abs_delta_nm.unwrap())
        } else {
            Perturbation::Relative(case.options.rel_pct.unwrap())
        };
        let got = layer_sensitivity(
            &design,
            &operands,
            environments.as_deref(),
            perturbation,
            case.options.include_locked.unwrap_or(false),
        )
        .unwrap();
        let at = |what: &str| format!("{}: {what}", case.name);
        assert_eq!(
            got.surface_mode,
            case.expected.surface_mode,
            "{}",
            at("surface mode")
        );
        assert_eq!(
            got.rows.len(),
            case.expected.rows.len(),
            "{}",
            at("layers listed")
        );
        merit.check(
            (got.mf0 - case.expected.mf0).abs() / case.expected.mf0.abs().max(1.0),
            || at("MF0"),
        );
        for (ours, theirs) in got.rows.iter().zip(&case.expected.rows) {
            let layer = |what: &str| at(&format!("layer {} {what}", theirs.index));
            assert_eq!(ours.index, theirs.index, "{}", layer("index"));
            assert_eq!(ours.side, theirs.side, "{}", layer("side"));
            assert_eq!(
                ours.layer_index,
                theirs.layer_index,
                "{}",
                layer("position")
            );
            assert_eq!(ours.material, theirs.material_id, "{}", layer("material"));
            assert_eq!(ours.locked, theirs.locked, "{}", layer("locked"));
            assert_eq!(
                ours.thickness_nm,
                theirs.thickness,
                "{}",
                layer("thickness")
            );
            assert!(
                (ours.delta_nm - theirs.delta_nm).abs() <= 1e-12 * theirs.delta_nm.max(1.0),
                "{}: {} here, {} there",
                layer("step"),
                ours.delta_nm,
                theirs.delta_nm
            );
            let scale = case
                .expected
                .rows
                .iter()
                .map(|r| r.delta_mf_abs)
                .fold(0.0, f64::max);
            change.check(
                (ours.delta_mf_abs - theirs.delta_mf_abs).abs() / scale.max(1e-12),
                || layer("merit change"),
            );
            if ours.delta_mf.signum() != theirs.delta_mf.signum() {
                opposite += 1;
            }
            share.check((ours.sensitivity - theirs.sensitivity).abs(), || {
                layer("sensitivity")
            });
            layers += 1;
        }
    }
    println!(
        "{} rankings, {layers} layers, each held to the JavaScript's; {opposite} point the other way",
        file.cases.len()
    );
    merit.report();
    change.report();
    share.report();
}
