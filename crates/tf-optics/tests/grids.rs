//! `wavelength_grid` against the JavaScript app's `buildLambdaGrid`: the same points,
//! to the last bit, for steps that divide the span and steps that do not, binary
//! residue, and ranges and steps the JavaScript falls back on or refuses.

mod common;

use common::data;
use serde::Deserialize;
use tf_optics::wavelength_grid;

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    from: f64,
    to: f64,
    /// `null` where the step was NaN.
    step: Option<f64>,
    wavelengths_nm: Vec<f64>,
}

#[test]
fn grids_are_the_javascript_grids() {
    let file: File = data("grids.json");
    assert!(file.cases.len() >= 15);
    for case in &file.cases {
        let step = case.step.unwrap_or(f64::NAN);
        let got = wavelength_grid(case.from, case.to, step).unwrap();
        assert_eq!(
            got.len(),
            case.wavelengths_nm.len(),
            "{} to {} step {:?}: points",
            case.from,
            case.to,
            case.step
        );
        for (i, (g, w)) in got.iter().zip(&case.wavelengths_nm).enumerate() {
            assert_eq!(
                g.to_bits(),
                w.to_bits(),
                "{} to {} step {:?}: point {i}: {g} against {w}",
                case.from,
                case.to,
                case.step
            );
        }
    }
    println!(
        "{} grids, every point equal to the last bit",
        file.cases.len()
    );
}
