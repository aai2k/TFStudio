//! The spectrum of a design with graded interlayers against what the JavaScript app's Inhomogeneities
//! window computes for the same interlayers. The design is the one the renderer writes (the
//! sublayers of each interlayer, each a material that is a definition mixing two others), so the
//! mixed materials of `tf-design` and `tf-materials` are held to the JavaScript's `mixMaterials` as
//! well. The numbers are recorded by `tools/reference/interlayer_spectrum.mjs`.

mod common;

use common::{Worst, data};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_optics::{EvalMode, spectrum, wavelength_grid};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    design: String,
    mode: String,
    inhomogeneity: String,
    theta: f64,
    grid: Grid,
    interlayer_design: Value,
    expected: Expected,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Grid {
    lambda_start: f64,
    lambda_end: f64,
    lambda_step: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Expected {
    #[serde(rename = "lambda")]
    wavelengths: Vec<f64>,
    r: Vec<f64>,
    t: Vec<f64>,
    a: Vec<f64>,
    rs: Vec<f64>,
    ts: Vec<f64>,
    rp: Vec<f64>,
    tp: Vec<f64>,
}

#[test]
fn a_design_with_interlayers_gives_the_javascript_spectrum() {
    let file: File = data("interlayer_spectrum.json");
    assert!(file.cases.len() >= 100);
    let mut curve = Worst::new("R, T, A, absolute", 1e-12);
    let mut mixed = 0;
    for case in &file.cases {
        let at = format!(
            "{} / {} / {} deg {}",
            case.design, case.inhomogeneity, case.theta, case.mode
        );
        let design = Design::from_json(&case.interlayer_design.to_string()).unwrap();
        mixed += design.materials.as_ref().map_or(0, |m| m.len());
        let mode = EvalMode::from_name(&case.mode).unwrap();
        let grid = wavelength_grid(
            case.grid.lambda_start,
            case.grid.lambda_end,
            case.grid.lambda_step,
        )
        .unwrap();
        assert_eq!(grid, case.expected.wavelengths, "{at}: grid");
        let got = spectrum(&design, &grid, case.theta, mode).unwrap();
        let avg = got.average();
        let curves = [
            (&avg.reflectance, &case.expected.r, "R"),
            (&avg.transmittance, &case.expected.t, "T"),
            (&avg.absorptance, &case.expected.a, "A"),
            (&got.s.reflectance, &case.expected.rs, "Rs"),
            (&got.s.transmittance, &case.expected.ts, "Ts"),
            (&got.p.reflectance, &case.expected.rp, "Rp"),
            (&got.p.transmittance, &case.expected.tp, "Tp"),
        ];
        for (ours, theirs, name) in curves {
            assert_eq!(ours.len(), theirs.len(), "{at}: {name}");
            for (i, (x, y)) in ours.iter().zip(theirs).enumerate() {
                curve.check((x - y).abs(), || format!("{at}: {name} at {} nm", grid[i]));
            }
        }
    }
    println!(
        "{} spectra, {mixed} definitions that mix two",
        file.cases.len()
    );
    curve.report();
    assert!(mixed > 50, "the interlayers should have mixed materials");
}
