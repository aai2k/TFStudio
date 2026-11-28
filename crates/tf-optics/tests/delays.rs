//! Phase, GD, GDD and TOD of every design file in the JavaScript app's test corpus
//! against what its Group Delay window computes, `tools/reference/delays.mjs`: the
//! point evaluation at nine wavelengths for the sides each design has (front, back,
//! whole part) and a few coefficients, polarizations and angles, and the window's
//! spectrum over 100 nm of three designs.
//!
//! The app computes with the WebAssembly build of tmmcore's C kernel, which agrees
//! with the JavaScript kernel this code is ported from to round-off in the value
//! and to about 1e-9 relative in the third frequency order (tmmcore's own
//! equivalence test allows 1e-7 there), so the allowances below are looser than the
//! comparison with the JavaScript kernel alone in `tmmcore`.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use std::f64::consts::PI;
use tf_design::Design;
use tf_optics::{Coefficient, PhaseEvaluator, PhaseSide, PolarizationChoice, delay_spectrum};

#[derive(Deserialize)]
struct File {
    designs: Vec<RecordedDesign>,
    spectra: Vec<RecordedSpectrum>,
}

#[derive(Deserialize)]
struct RecordedDesign {
    name: String,
    points: Vec<RecordedPoints>,
}

#[derive(Deserialize)]
struct RecordedPoints {
    side: String,
    target: String,
    polarization: String,
    angle_deg: f64,
    wavelengths_nm: Vec<f64>,
    values: Vec<RecordedValue>,
}

#[derive(Deserialize)]
struct RecordedValue {
    valid: bool,
    phase_rad: Option<f64>,
    gd_fs: Option<f64>,
    gdd_fs2: Option<f64>,
    tod_fs3: Option<f64>,
    magnitude_squared: Option<f64>,
    substrate_phase_rad: Option<f64>,
    outside_range: Option<String>,
}

#[derive(Deserialize)]
struct RecordedSpectrum {
    name: String,
    side: String,
    target: String,
    polarization: String,
    angle_deg: f64,
    lambda_start_nm: f64,
    lambda_end_nm: f64,
    wavelengths_nm: Vec<f64>,
    phase_deg: Vec<Option<f64>>,
    gd_fs: Vec<Option<f64>>,
    gdd_fs2: Vec<Option<f64>>,
    tod_fs3: Vec<Option<f64>>,
    cdc_fs_per_nm: Vec<Option<f64>>,
    outside_range: Vec<Option<String>>,
}

fn polarization(name: &str) -> PolarizationChoice {
    match name {
        "s" => PolarizationChoice::S,
        "p" => PolarizationChoice::P,
        _ => PolarizationChoice::Average,
    }
}

fn coefficient(name: &str) -> Coefficient {
    if name == "T" {
        Coefficient::Transmission
    } else {
        Coefficient::Reflection
    }
}

/// `|got - want|` as a fraction of `absolute + relative |want|`.
fn fraction(got: f64, want: f64, absolute: f64, relative: f64) -> f64 {
    if got == want {
        0.0
    } else {
        (got - want).abs() / (absolute + relative * want.abs())
    }
}

/// The phase is a difference of angles: compared modulo 2 pi, as a fraction of its
/// allowance.
fn phase_difference(got: f64, want: f64) -> f64 {
    let d = got - want;
    (d - 2.0 * PI * (d / (2.0 * PI)).round()).abs() / (PHASE_ABSOLUTE + PHASE_RELATIVE * want.abs())
}

// GD, GDD and TOD are logarithmic derivatives of a coefficient, so where it passes
// near a zero they grow without bound and two evaluations of the same quantity agree
// only as far as the coefficient does. The worst difference seen is about 1e-13
// relative in every order; each allowance is that rounded up to a power of ten and
// multiplied by ten (1e-11 relative), plus a floor for a value that is near zero.
// The phase of the whole part holds the substrate's propagation phase, tens of
// thousands of radians, so it is held to a relative allowance too.
const PHASE_ABSOLUTE: f64 = 1e-11;
const PHASE_RELATIVE: f64 = 1e-14;
const GD_ABSOLUTE: f64 = 1e-11;
const GDD_ABSOLUTE: f64 = 1e-10;
const TOD_ABSOLUTE: f64 = 1e-9;
const RELATIVE: f64 = 1e-11;

#[test]
fn points_match_the_group_delay_window() {
    let file: File = data("delays.json");
    let mut phase = Worst::new("phase, radians, fraction", 1.0);
    let mut gd = Worst::new("GD, fraction", 1.0);
    let mut gdd = Worst::new("GDD, fraction", 1.0);
    let mut tod = Worst::new("TOD, fraction", 1.0);
    let mut magnitude = Worst::new("|c|^2, fraction", 1.0);
    let mut substrate = Worst::new("substrate phase, fraction", 1.0);
    let (mut compared, mut invalid, mut outside) = (0, 0, 0);
    for recorded in &file.designs {
        let design = Design::read(&design_file(&format!("{}.tfs", recorded.name))).unwrap();
        for set in &recorded.points {
            let side = PhaseSide::from_name(&set.side).unwrap();
            let evaluator =
                PhaseEvaluator::new(&design, side, coefficient(&set.target), set.angle_deg)
                    .unwrap_or_else(|e| panic!("{}: {e}", recorded.name));
            for (&lambda, want) in set.wavelengths_nm.iter().zip(&set.values) {
                let at = || {
                    format!(
                        "{} {} {} {} {} deg {lambda} nm",
                        recorded.name, set.side, set.target, set.polarization, set.angle_deg
                    )
                };
                let got = evaluator.evaluate(lambda, polarization(&set.polarization));
                assert_eq!(
                    got.outside_range,
                    want.outside_range,
                    "{}: the material the point is outside the data of",
                    at()
                );
                if got.outside_range.is_some() {
                    outside += 1;
                }
                assert_eq!(
                    got.values.is_ok(),
                    want.valid,
                    "{}: a value exists ({:?})",
                    at(),
                    got.values
                );
                let Ok(v) = got.values else {
                    invalid += 1;
                    continue;
                };
                compared += 1;
                let reference = |value: Option<f64>| value.unwrap_or(f64::NAN);
                phase.check(
                    phase_difference(v.phase_rad, reference(want.phase_rad)),
                    || at() + " phase",
                );
                gd.check(
                    fraction(v.gd_fs, reference(want.gd_fs), GD_ABSOLUTE, RELATIVE),
                    || at() + " GD",
                );
                gdd.check(
                    fraction(v.gdd_fs2, reference(want.gdd_fs2), GDD_ABSOLUTE, RELATIVE),
                    || at() + " GDD",
                );
                tod.check(
                    fraction(v.tod_fs3, reference(want.tod_fs3), TOD_ABSOLUTE, RELATIVE),
                    || at() + " TOD",
                );
                magnitude.check(
                    fraction(
                        v.magnitude_squared,
                        reference(want.magnitude_squared),
                        1e-14,
                        RELATIVE,
                    ),
                    || at() + " |c|^2",
                );
                if side == PhaseSide::Whole {
                    substrate.check(
                        phase_difference(
                            v.substrate_phase_rad,
                            reference(want.substrate_phase_rad),
                        ),
                        || at() + " substrate phase",
                    );
                }
            }
        }
    }
    println!(
        "{compared} points compared, {invalid} with no value in both, {outside} outside a material's data"
    );
    for w in [&phase, &gd, &gdd, &tod, &magnitude, &substrate] {
        w.report();
    }
    assert!(compared > 500);
}

#[test]
fn spectra_match_the_group_delay_window_where_the_grids_meet() {
    let file: File = data("delays.json");
    assert!(!file.spectra.is_empty());
    let mut phase = Worst::new("phase, degrees, fraction", 1.0);
    let mut gd = Worst::new("GD, fraction", 1.0);
    let mut gdd = Worst::new("GDD, fraction", 1.0);
    let mut tod = Worst::new("TOD, fraction", 1.0);
    let mut cdc = Worst::new("CDC, fraction", 1.0);
    for recorded in &file.spectra {
        let design = Design::read(&design_file(&format!("{}.tfs", recorded.name))).unwrap();
        let evaluator = PhaseEvaluator::new(
            &design,
            PhaseSide::from_name(&recorded.side).unwrap(),
            coefficient(&recorded.target),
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
        // The window's grid has a point on every table knot inside the range as
        // well, which this one does not; every other wavelength is on both.
        let mut common_points = 0;
        for (i, &lambda) in recorded.wavelengths_nm.iter().enumerate() {
            let Some(j) = got
                .wavelengths_nm
                .iter()
                .position(|&w| w.to_bits() == lambda.to_bits())
            else {
                continue;
            };
            common_points += 1;
            let at = |what: &str| format!("{} {lambda} nm {what}", recorded.name);
            let reference = |v: &[Option<f64>]| v[i].unwrap_or(f64::NAN);
            phase.check(
                fraction(
                    got.phase_deg[j],
                    reference(&recorded.phase_deg),
                    1e-9,
                    RELATIVE,
                ),
                || at("phase"),
            );
            gd.check(
                fraction(
                    got.gd_fs[j],
                    reference(&recorded.gd_fs),
                    GD_ABSOLUTE,
                    RELATIVE,
                ),
                || at("GD"),
            );
            gdd.check(
                fraction(
                    got.gdd_fs2[j],
                    reference(&recorded.gdd_fs2),
                    GDD_ABSOLUTE,
                    RELATIVE,
                ),
                || at("GDD"),
            );
            tod.check(
                fraction(
                    got.tod_fs3[j],
                    reference(&recorded.tod_fs3),
                    TOD_ABSOLUTE,
                    RELATIVE,
                ),
                || at("TOD"),
            );
            cdc.check(
                fraction(
                    got.cdc_fs_per_nm[j],
                    reference(&recorded.cdc_fs_per_nm),
                    GDD_ABSOLUTE,
                    RELATIVE,
                ),
                || at("CDC"),
            );
            assert_eq!(
                got.outside_range[j],
                recorded.outside_range[i],
                "{}",
                at("outside the data of")
            );
        }
        println!(
            "{}: {} of {} recorded wavelengths are on this grid of {}",
            recorded.name,
            common_points,
            recorded.wavelengths_nm.len(),
            got.wavelengths_nm.len()
        );
        assert!(
            common_points * 10 >= recorded.wavelengths_nm.len() * 9,
            "{}: the grids meet at {common_points} points",
            recorded.name
        );
    }
    for w in [&phase, &gd, &gdd, &tod, &cdc] {
        w.report();
    }
}
