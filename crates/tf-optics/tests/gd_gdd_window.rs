//! The Group Delay / GDD window's whole spectrum against what the JavaScript app computes,
//! `tools/reference/gd_gdd_window.mjs`: the grid with a sample on every table knot, the
//! values at the knots and at every 25th point, the one-sided values at each knot, the
//! continuity order and the dispersion models the window lists.
//!
//! The value tolerances are those of `delays.rs`, which compares the same quantities
//! point by point; what is new here is the grid and the metadata, held exactly.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_optics::{Coefficient, PhaseEvaluator, PhaseSide, PolarizationChoice, delay_spectrum};

#[derive(Deserialize)]
struct File {
    spectra: Vec<Recorded>,
}

#[derive(Deserialize)]
struct Recorded {
    name: String,
    side: String,
    target: String,
    polarization: String,
    angle_deg: f64,
    lambda_start_nm: f64,
    lambda_end_nm: f64,
    wavelengths_nm: Vec<f64>,
    base_point_count: usize,
    adaptive_point_count: usize,
    phase_continuous_order: i32,
    models: Vec<Value>,
    invalid: Vec<Value>,
    indices: Vec<usize>,
    phase_deg: Vec<Option<f64>>,
    gd_fs: Vec<Option<f64>>,
    gdd_fs2: Vec<Option<f64>>,
    tod_fs3: Vec<Option<f64>>,
    cdc_fs_per_nm: Vec<Option<f64>>,
    magnitude_squared: Vec<Option<f64>>,
    outside_range: Vec<Option<String>>,
    knots: Vec<RecordedKnot>,
}

#[derive(Deserialize)]
struct RecordedKnot {
    index: usize,
    wavelength_nm: f64,
    gd_fs: Vec<Option<f64>>,
    gdd_fs2: Vec<Option<f64>>,
    tod_fs3: Vec<Option<f64>>,
    cdc_fs_per_nm: Vec<Option<f64>>,
}

fn polarization(name: &str) -> PolarizationChoice {
    match name {
        "s" => PolarizationChoice::S,
        "p" => PolarizationChoice::P,
        _ => PolarizationChoice::Average,
    }
}

/// `|got - want|` as a fraction of `absolute + relative |want|`; two NaN agree.
fn fraction(got: f64, want: Option<f64>, absolute: f64, relative: f64) -> f64 {
    match want {
        None if got.is_nan() => 0.0,
        None => f64::INFINITY,
        Some(want) if got == want => 0.0,
        Some(want) => (got - want).abs() / (absolute + relative * want.abs()),
    }
}

// The allowances of `delays.rs`: GD, GDD and TOD are logarithmic derivatives, so near a
// zero of the coefficient two evaluations agree only as far as it does.
const PHASE_ABSOLUTE: f64 = 1e-9;
const GD_ABSOLUTE: f64 = 1e-11;
const GDD_ABSOLUTE: f64 = 1e-10;
const TOD_ABSOLUTE: f64 = 1e-9;
const RELATIVE: f64 = 1e-11;

#[test]
fn the_window_spectrum_matches_the_javascript_in_grid_knots_and_models() {
    let file: File = data("gd_gdd_window.json");
    assert!(file.spectra.len() > 20);
    let mut phase = Worst::new("phase, degrees", 1.0);
    let mut gd = Worst::new("GD", 1.0);
    let mut gdd = Worst::new("GDD", 1.0);
    let mut tod = Worst::new("TOD", 1.0);
    let mut cdc = Worst::new("CDC", 1.0);
    let mut magnitude = Worst::new("|c|^2", 1.0);
    let mut knots_compared = 0;
    for recorded in &file.spectra {
        let label = format!("{} {}", recorded.name, recorded.side);
        let design = Design::read(&design_file(&format!("{}.tfs", recorded.name))).unwrap();
        let coefficient = if recorded.target == "T" {
            Coefficient::Transmission
        } else {
            Coefficient::Reflection
        };
        let evaluator = PhaseEvaluator::new(
            &design,
            PhaseSide::from_name(&recorded.side).unwrap(),
            coefficient,
            recorded.angle_deg,
        )
        .unwrap();
        let got = delay_spectrum(
            &evaluator,
            polarization(&recorded.polarization),
            recorded.lambda_start_nm,
            recorded.lambda_end_nm,
            false,
        );
        assert_eq!(got.base_point_count, recorded.base_point_count, "{label}: base points");
        assert_eq!(got.adaptive_point_count, recorded.adaptive_point_count, "{label}: refinement points");
        assert_eq!(got.wavelengths_nm, recorded.wavelengths_nm, "{label}: the grid");
        assert_eq!(
            got.phase_continuous_order, recorded.phase_continuous_order,
            "{label}: continuity order"
        );
        let models: Vec<Value> = got.models.iter().map(|m| m.to_json()).collect();
        assert_eq!(models, recorded.models, "{label}: the dispersion models");
        assert_eq!(got.invalid.len(), recorded.invalid.len(), "{label}: points with no value");
        for (position, &i) in recorded.indices.iter().enumerate() {
            let at = |what: &str| format!("{label} {} nm {what}", got.wavelengths_nm[i]);
            phase.check(
                fraction(got.phase_deg[i], recorded.phase_deg[position], PHASE_ABSOLUTE, RELATIVE),
                || at("phase"),
            );
            gd.check(
                fraction(got.gd_fs[i], recorded.gd_fs[position], GD_ABSOLUTE, RELATIVE),
                || at("GD"),
            );
            gdd.check(
                fraction(got.gdd_fs2[i], recorded.gdd_fs2[position], GDD_ABSOLUTE, RELATIVE),
                || at("GDD"),
            );
            tod.check(
                fraction(got.tod_fs3[i], recorded.tod_fs3[position], TOD_ABSOLUTE, RELATIVE),
                || at("TOD"),
            );
            cdc.check(
                fraction(got.cdc_fs_per_nm[i], recorded.cdc_fs_per_nm[position], GDD_ABSOLUTE, RELATIVE),
                || at("CDC"),
            );
            magnitude.check(
                fraction(got.magnitude_squared[i], recorded.magnitude_squared[position], 1e-14, RELATIVE),
                || at("|c|^2"),
            );
            assert_eq!(got.outside_range[i], recorded.outside_range[position], "{}", at("outside the data of"));
        }
        assert_eq!(got.knot_samples.len(), recorded.knots.len(), "{label}: knots sampled");
        for (got_knot, want) in got.knot_samples.iter().zip(&recorded.knots) {
            assert_eq!(got_knot.index, want.index, "{label}: knot index");
            assert_eq!(got_knot.wavelength_nm, want.wavelength_nm, "{label}: knot wavelength");
            for side in 0..2 {
                let at = |what: &str| format!("{label} knot {} nm side {side} {what}", want.wavelength_nm);
                gd.check(fraction(got_knot.gd_fs[side], want.gd_fs[side], GD_ABSOLUTE, RELATIVE), || at("GD"));
                gdd.check(fraction(got_knot.gdd_fs2[side], want.gdd_fs2[side], GDD_ABSOLUTE, RELATIVE), || at("GDD"));
                tod.check(fraction(got_knot.tod_fs3[side], want.tod_fs3[side], TOD_ABSOLUTE, RELATIVE), || at("TOD"));
                cdc.check(
                    fraction(got_knot.cdc_fs_per_nm[side], want.cdc_fs_per_nm[side], GDD_ABSOLUTE, RELATIVE),
                    || at("CDC"),
                );
            }
            knots_compared += 1;
        }
    }
    println!("{} spectra, {knots_compared} knots compared", file.spectra.len());
    for w in [&phase, &gd, &gdd, &tod, &cdc, &magnitude] {
        w.report();
    }
    assert!(knots_compared > 200);
}
