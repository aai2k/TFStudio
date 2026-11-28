//! The specular R and T of a design with interface roughness against what the JavaScript app's
//! Roughness / Scattering window computes. The designs are the ones the renderer asks the backend
//! for: the design, the rough design with 16 graded sub-layers per short-range interface and, when
//! an interface is short-range, with 32, which the window combines as `(4 S(32) - S(16)) / 3`
//! (Richardson extrapolation of the midpoint slicing, which cancels its 1/N^2 error). Their
//! transition layers are materials that are definitions mixing two others (short range) or
//! standing for the Carniglia-Jensen single layer (long range), so those of `tf-design` and
//! `tf-materials` are held to the JavaScript's as well. The numbers are recorded by
//! `tools/reference/roughness_spectrum.mjs`.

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
struct Case {
    design: String,
    mode: String,
    roughness: String,
    theta: f64,
    grid: Grid,
    designs: Vec<Value>,
    short: bool,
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
    rs: Vec<f64>,
    ts: Vec<f64>,
    rp: Vec<f64>,
    tp: Vec<f64>,
    #[serde(rename = "loss")]
    loss: Vec<f64>,
}

/// R, T, Rs, Ts, Rp, Tp of one design over the grid.
fn curves(raw: &Value, grid: &[f64], theta: f64, mode: EvalMode) -> [Vec<f64>; 6] {
    let design = Design::from_json(&raw.to_string()).unwrap();
    let got = spectrum(&design, grid, theta, mode).unwrap();
    let avg = got.average();
    [
        avg.reflectance,
        avg.transmittance,
        got.s.reflectance,
        got.s.transmittance,
        got.p.reflectance,
        got.p.transmittance,
    ]
}

#[test]
fn a_rough_design_gives_the_javascript_specular_spectrum() {
    let file: File = data("roughness_spectrum.json");
    assert!(file.cases.len() >= 60);
    let mut curve = Worst::new("R, T, loss, absolute", 1e-12);
    let (mut graded, mut absorbing) = (0, 0);
    for case in &file.cases {
        let at = format!(
            "{} / {} / {} deg {}",
            case.design, case.roughness, case.theta, case.mode
        );
        let mode = EvalMode::from_name(&case.mode).unwrap();
        let grid = wavelength_grid(
            case.grid.lambda_start,
            case.grid.lambda_end,
            case.grid.lambda_step,
        )
        .unwrap();
        assert_eq!(grid, case.expected.wavelengths, "{at}: grid");
        assert_eq!(
            case.designs.len(),
            if case.short { 3 } else { 2 },
            "{at}: designs"
        );
        let smooth = curves(&case.designs[0], &grid, case.theta, mode);
        let coarse = curves(&case.designs[1], &grid, case.theta, mode);
        let fine = case
            .short
            .then(|| curves(&case.designs[2], &grid, case.theta, mode));
        let rough: Vec<Vec<f64>> = (0..6)
            .map(|k| match &fine {
                Some(fine) => fine[k]
                    .iter()
                    .zip(&coarse[k])
                    .map(|(f, c)| (4.0 * f - c) / 3.0)
                    .collect(),
                None => coarse[k].clone(),
            })
            .collect();
        let loss: Vec<f64> = (0..grid.len())
            .map(|i| (smooth[0][i] + smooth[1][i]) - (rough[0][i] + rough[1][i]))
            .collect();
        let expected = [
            (&case.expected.r, "R"),
            (&case.expected.t, "T"),
            (&case.expected.rs, "Rs"),
            (&case.expected.ts, "Ts"),
            (&case.expected.rp, "Rp"),
            (&case.expected.tp, "Tp"),
        ];
        for (k, (theirs, name)) in expected.iter().enumerate() {
            for (i, (x, y)) in rough[k].iter().zip(*theirs).enumerate() {
                curve.check((x - y).abs(), || format!("{at}: {name} at {} nm", grid[i]));
            }
        }
        for (i, (x, y)) in loss.iter().zip(&case.expected.loss).enumerate() {
            curve.check((x - y).abs(), || format!("{at}: loss at {} nm", grid[i]));
        }
        if case.short {
            graded += 1;
        }
        if case.designs[1].to_string().contains("scatterOf") {
            absorbing += 1;
        }
    }
    println!(
        "{} spectra, {graded} with graded interfaces, {absorbing} with the absorbing layer",
        file.cases.len()
    );
    curve.report();
    assert!(graded > 10 && absorbing > 10);
}
