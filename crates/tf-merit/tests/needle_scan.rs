//! The slope of the merit in the thickness of a needle against what a thin layer does: for a
//! needle of 1e-6 nm put in at each gap and inside each layer of a coating, `sum r dr/dd` is the
//! change of the sum of squares over twice that thickness. The differenced rows (phase,
//! ellipsometric) are compared with the same difference taken at a different step. Checked on a
//! design in each surface mode.

use serde_json::json;
use tf_design::{Design, Layer, Side, mirror_layers};
use tf_merit::{Context, NeedleScanSpec, Operand, evaluate_in, needle_slopes, residuals};

const NEEDLE_NM: f64 = 1e-6;

fn design(surface_mode: &str, eval_mode: &str) -> Design {
    let mut d = Design::new("needle");
    d.surface_mode = Some(surface_mode.into());
    d.mf_eval_mode = Some(eval_mode.into());
    d.front_layers = vec![
        Layer::new("TiO2", 62.0),
        Layer::new("SiO2", 93.0),
        Layer::new("TiO2", 41.0),
    ];
    d.back_layers = if surface_mode == "symmetric" {
        mirror_layers(&d.front_layers)
    } else {
        vec![Layer::new("SiO2", 80.0), Layer::new("MgF2", 105.0)]
    };
    d
}

fn rows(list: &[serde_json::Value]) -> Vec<Operand> {
    list.iter().map(Operand::from_value).collect()
}

/// `sum r^2` over the rows of a design.
fn ssr(design: &Design, operands: &[Operand]) -> f64 {
    let context = Context::new(design).unwrap();
    let evaluation = evaluate_in(&context, operands);
    residuals(operands, &evaluation)
        .unwrap()
        .iter()
        .map(|r| r * r)
        .sum()
}

fn merit_rows() -> Vec<Operand> {
    rows(&[
        json!({"id": "t", "type": "T", "enabled": true, "lambdaStart": 550, "aoi": 20, "pol": "s", "target": 0.95, "weight": 1}),
        json!({"id": "rav", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650, "aoi": 0, "pol": "avg", "target": 0, "weight": 1}),
        json!({"id": "tgt", "type": "TGT", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650, "aoi": 30, "pol": "p", "target": 0.9, "weight": 2}),
        json!({"id": "tiw", "type": "TIW", "enabled": true, "lambdaStart": 420, "lambdaEnd": 680, "aoi": 0, "pol": "avg", "target": 0.9, "weight": 1, "source": {"id": "D65"}, "detector": {"id": "photopic"}}),
        json!({"id": "tmn", "type": "TMN", "enabled": true, "lambdaStart": 500, "lambdaEnd": 600, "aoi": 0, "pol": "avg", "target": 0.95, "weight": 1}),
    ])
}

fn phase_rows() -> Vec<Operand> {
    let mut all = merit_rows();
    all.extend(rows(&[
        json!({"id": "gd", "type": "GD", "enabled": true, "lambdaStart": 560, "aoi": 0, "pol": "avg", "target": 5, "weight": 1}),
        json!({"id": "psi", "type": "PSI", "enabled": true, "lambdaStart": 560, "aoi": 50, "target": 30, "weight": 1}),
    ]));
    all
}

#[test]
fn the_slope_of_every_needle_is_the_difference_a_thin_layer_makes() {
    let candidates: Vec<String> = ["MgF2", "Ta2O5", "SiO2"].map(String::from).to_vec();
    let fractions = [0.25, 0.5, 0.75];
    let cases = [
        ("front_only", "side", Side::Front),
        ("back_only", "side", Side::Back),
        ("both_independent", "side", Side::Front),
        ("both_independent", "side", Side::Back),
        ("symmetric", "side", Side::Front),
    ];
    let (mut compared, mut worst) = (0, 0.0_f64);
    for (surface_mode, eval_mode, side) in cases {
        for (name, operands, tolerance) in [
            ("exact rows", merit_rows(), 1e-5),
            ("with differenced rows", phase_rows(), 1e-5),
        ] {
            let design = design(surface_mode, eval_mode);
            let context = Context::new(&design).unwrap();
            let spec = NeedleScanSpec::for_design(&design, side, &candidates, &fractions, 0.0);
            let slopes = needle_slopes(&context, &operands, &spec, NEEDLE_NM)
                .unwrap()
                .unwrap_or_else(|| panic!("{surface_mode} {name}: no analytic scan"));
            let base = ssr(&design, &operands);
            let scale = slopes
                .numerators
                .iter()
                .fold(1e-9_f64, |m, v| m.max(v.abs()));
            for (descriptor, &numerator) in spec.descriptors.iter().zip(&slopes.numerators) {
                let with = spec.insert(&design, descriptor, NEEDLE_NM);
                // d(SSR)/dd = 2 sum r dr/dd.
                let difference = (ssr(&with, &operands) - base) / (2.0 * NEEDLE_NM);
                let miss = (numerator - difference).abs() / scale;
                worst = worst.max(miss);
                assert!(
                    miss < tolerance,
                    "{surface_mode} {side:?} {name} {descriptor:?}: {numerator} against {difference}"
                );
                compared += 1;
            }
        }
    }
    println!("  {compared} needles, worst difference {worst:.1e} of the largest");
    assert!(compared > 250);
}
