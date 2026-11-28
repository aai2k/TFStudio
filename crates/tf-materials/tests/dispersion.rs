//! The derivatives of n and k with respect to wavelength: [`Formula::index_series`],
//! [`Interpolator::sample`] and [`Material::dispersion`].
//!
//! The comparison with the JavaScript app's frequency jets is in `tf-optics`, where
//! they are composed with the wavelength as a function of frequency. Here, without
//! the JavaScript:
//!
//! - the value of every formula's series is the formula's value;
//! - the Taylor polynomial of every formula's series follows the formula to fourth
//!   order, so each of the three derivatives is right: halving the distance from the
//!   expansion point divides the error by 16, where a wrong coefficient of order q
//!   would divide it by 2^q = 2, 4 or 8;
//! - a table's derivatives are those of its piece, which a difference of its values
//!   reproduces exactly inside a piece (the stencils below are exact for
//!   polynomials up to degree 4), the mean of two pieces at a knot, and nothing
//!   outside the table.

mod common;

use common::{Worst, data, relative};
use serde::Deserialize;
use tf_materials::{
    Formula, Interpolation, Interpolator, KnotSide, Library, Material, MaterialRecord,
};

#[derive(Deserialize)]
struct File {
    formulas: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    formula: i64,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    label: String,
    coefficients: Vec<f64>,
    lambda_um: Vec<f64>,
}

#[test]
fn the_series_value_is_the_formula_value() {
    // Two arrangements of the same arithmetic, a few ulp apart; a cancellation
    // between terms can magnify that. The bound is the worst difference seen
    // rounded up to a power of ten, times ten.
    let mut worst = Worst::new("n of a series", 1e-12);
    let file: File = data("formulas.json");
    let (mut with_index, mut without) = (0, 0);
    for entry in &file.formulas {
        let formula = Formula::from_number(entry.formula).expect("a formula");
        for case in &entry.cases {
            for &lambda in &case.lambda_um {
                let value = formula.index(&case.coefficients, lambda);
                let series = formula.index_series(&case.coefficients, lambda);
                assert_eq!(
                    value.is_some(),
                    series.is_some(),
                    "formula {} {} at {lambda} um",
                    entry.formula,
                    case.label
                );
                if let (Some(n), Some(s)) = (value, series) {
                    with_index += 1;
                    worst.check(relative(s[0], n), || {
                        format!("formula {} {} at {lambda} um", entry.formula, case.label)
                    });
                } else {
                    without += 1;
                }
            }
        }
    }
    worst.report();
    println!("  {with_index} wavelengths with an index, {without} without");
    assert!(with_index > 3000 && without > 300);
}

#[test]
fn the_taylor_polynomial_follows_the_formula_to_fourth_order() {
    let file: File = data("formulas.json");
    let mut checked = 0;
    let mut numbers = std::collections::BTreeSet::new();
    for entry in &file.formulas {
        let formula = Formula::from_number(entry.formula).expect("a formula");
        for case in &entry.cases {
            // A set built to hit a pole has wavelengths with no index, skipped
            // below, and others a long way from it.
            for &lambda in &case.lambda_um {
                // Far enough that the fourth-order remainder is above round-off, and
                // near enough that the next order does not yet matter.
                let step = 0.01 * lambda.min(1.0);
                let Some(s) = formula.index_series(&case.coefficients, lambda) else {
                    continue;
                };
                let error = |d: f64| {
                    let at = formula.index(&case.coefficients, lambda + d)?;
                    let poly = s[0] + d * (s[1] + d * (s[2] + d * s[3]));
                    Some((poly - at).abs())
                };
                let (Some(e1), Some(e2)) = (error(step), error(step / 2.0)) else {
                    continue;
                };
                // Above the round-off of the values, about 1e-16 each.
                if e2 < 2e-13 {
                    continue;
                }
                // Inside the radius the series converges in: close to a pole the
                // next orders are not small yet and the ratio is not 16.
                if e1 > 1e-8 * s[0].abs() {
                    continue;
                }
                let ratio = e1 / e2;
                // 16, or 32 where the fourth derivative happens to pass through zero
                // and the fifth order leads; a wrong coefficient of order q gives
                // 2^q, at most 8.
                assert!(
                    (12.0..40.0).contains(&ratio),
                    "formula {} {} at {lambda} um: error {e1:e}, half-step error {e2:e}, ratio {ratio}",
                    entry.formula,
                    case.label
                );
                checked += 1;
                numbers.insert(entry.formula);
            }
        }
    }
    println!("  {checked} expansion points, formulas {numbers:?}");
    assert!(checked > 300);
    // Every formula number is checked somewhere.
    let missing: Vec<i64> = (1..=13)
        .chain(101..=106)
        .chain(201..=209)
        .filter(|n| !numbers.contains(n))
        .collect();
    assert!(
        missing.is_empty(),
        "no point above round-off for {missing:?}"
    );
}

// ── Tables ───────────────────────────────────────────────────────────────────

/// The first three derivatives of `value` at `x` by stencils exact for polynomials
/// up to degree 4, step `h`.
fn differences(value: impl Fn(f64) -> f64, x: f64, h: f64) -> [f64; 3] {
    let f = |k: f64| value(x + k * h);
    [
        (-f(2.0) + 8.0 * f(1.0) - 8.0 * f(-1.0) + f(-2.0)) / (12.0 * h),
        (-f(2.0) + 16.0 * f(1.0) - 30.0 * f(0.0) + 16.0 * f(-1.0) - f(-2.0)) / (12.0 * h * h),
        (f(2.0) - 2.0 * f(1.0) + 2.0 * f(-1.0) - f(-2.0)) / (2.0 * h * h * h),
    ]
}

const POINTS: [(f64, f64); 5] = [
    (400.0, 1.5),
    (500.0, 1.8),
    (650.0, 1.65),
    (800.0, 1.7),
    (1000.0, 1.62),
];

#[test]
fn a_piece_of_a_pchip_table_has_the_derivatives_of_its_cubic() {
    let table = Interpolator::new(&POINTS, Interpolation::Pchip).unwrap();
    // At least two steps from every knot, so the stencil stays on one piece.
    for x in [
        410.0, 450.0, 480.0, 520.0, 600.0, 700.0, 780.0, 900.0, 975.0,
    ] {
        let sample = table.sample(x, None);
        assert!(sample.in_range && !sample.on_knot);
        assert_eq!(sample.value, table.value(x));
        let by_difference = differences(|t| table.value(t), x, 1.0);
        for order in 0..3 {
            let (got, want) = (sample.derivatives[order], by_difference[order]);
            assert!(
                (got - want).abs() <= 1e-9 * want.abs().max(1e-6),
                "derivative {} at {x}: {got} against {want}",
                order + 1
            );
        }
    }
}

#[test]
fn a_linear_table_has_a_secant_and_no_curvature() {
    let table = Interpolator::new(&POINTS, Interpolation::Linear).unwrap();
    let sample = table.sample(450.0, None);
    assert_eq!(sample.derivatives, [(1.8 - 1.5) / 100.0, 0.0, 0.0]);
    assert!((sample.value - 1.65).abs() < 1e-15);
}

#[test]
fn at_a_knot_the_derivatives_are_the_mean_of_the_two_pieces() {
    let table = Interpolator::new(&POINTS, Interpolation::Pchip).unwrap();
    let left = table.sample(650.0, Some(KnotSide::Left));
    let right = table.sample(650.0, Some(KnotSide::Right));
    let mean = table.sample(650.0, None);
    assert!(mean.on_knot && left.on_knot && right.on_knot && mean.in_range);
    assert_eq!(mean.value, 1.65);
    assert_eq!(left.value, 1.65);
    for order in 0..3 {
        assert_eq!(
            mean.derivatives[order],
            (left.derivatives[order] + right.derivatives[order]) / 2.0
        );
    }
    // PCHIP is C1: the slope agrees across the knot and the curvature does not.
    assert!((left.derivatives[0] - right.derivatives[0]).abs() < 1e-12);
    assert!((left.derivatives[1] - right.derivatives[1]).abs() > 1e-9);
    // The left piece is read where the sample just left of the knot is.
    let near = table.sample(650.0 - 1e-6, None);
    assert!((near.derivatives[1] - left.derivatives[1]).abs() < 1e-6);
    // The ends of the table are not interior knots.
    assert!(!table.sample(400.0, None).on_knot);
    assert!(!table.sample(1000.0, None).on_knot);
    assert!(table.sample(400.0, None).in_range && table.sample(1000.0, None).in_range);
}

#[test]
fn outside_a_table_the_end_value_is_held_with_no_slope() {
    let table = Interpolator::new(&POINTS, Interpolation::Pchip).unwrap();
    for (x, held) in [(399.9, 1.5), (1000.1, 1.62), (0.0, 1.5)] {
        let sample = table.sample(x, None);
        assert_eq!((sample.value, sample.derivatives), (held, [0.0; 3]));
        assert!(!sample.in_range && !sample.on_knot);
    }
    let bad = table.sample(f64::NAN, None);
    assert!(bad.value.is_nan() && bad.derivatives.iter().all(|d| d.is_nan()) && !bad.in_range);
    let single = Interpolator::new(&[(500.0, 1.6)], Interpolation::Pchip).unwrap();
    let at = single.sample(500.0, None);
    assert_eq!(
        (at.value, at.derivatives, at.in_range),
        (1.6, [0.0; 3], true)
    );
}

// ── Materials ────────────────────────────────────────────────────────────────

fn record(json: &str) -> MaterialRecord {
    serde_json::from_str(json).unwrap()
}

#[test]
fn a_formula_material_has_the_derivatives_of_its_formula() {
    let library = Library::builtin();
    let bk7 = library.get("BK7").expect("BK7 is built in");
    for lambda in [400.0, 550.0, 700.0, 1200.0, 2000.0] {
        let d = bk7.dispersion(lambda, None).expect("an index");
        assert_eq!(d.n[0], bk7.nk(lambda).n);
        // Per nm, so the differences are taken on a nm axis. A 2 nm step leaves a
        // truncation near 1e-4 relative in the third derivative and a round-off
        // near 1e-5 at 2000 nm, where it is 1e-11 per nm^3.
        let by_difference = differences(|t| bk7.nk(t).n, lambda, 2.0);
        for order in 0..3 {
            let (got, want) = (d.n[order + 1], by_difference[order]);
            assert!(
                (got - want).abs() <= 1e-3 * want.abs(),
                "dn {} at {lambda} nm: {got:e} against {want:e}",
                order + 1
            );
        }
        // Normal dispersion: n falls with wavelength.
        assert!(d.n[1] < 0.0);
    }
}

#[test]
fn a_k_table_beside_a_formula_is_read_on_its_micrometre_axis() {
    let material = Material::from_record(record(
        r#"{"id":"f","formulaNum":102,"coefficients":[1.5],"interp":"linear",
            "kTable":[{"lam_um":0.4,"k":0.001},{"lam_um":0.6,"k":0.003},{"lam_um":0.8,"k":0.002}]}"#,
    ))
    .unwrap();
    let d = material.dispersion(500.0, None).unwrap();
    // k rises 0.002 over 200 nm: 1e-5 per nm. n is constant.
    assert!((d.k[0] - 0.002).abs() < 1e-15 && (d.k[1] - 1e-5).abs() < 1e-18);
    assert_eq!(d.n, [1.5, 0.0, 0.0, 0.0]);
    assert!(d.in_range && !d.on_knot);
    // Outside the k table the point is out of range, and k holds its end value.
    let outside = material.dispersion(350.0, None).unwrap();
    assert!(!outside.in_range && outside.k == [0.001, 0.0, 0.0, 0.0]);
    // On a knot of the k table.
    assert!(material.dispersion(600.0, None).unwrap().on_knot);
}

#[test]
fn a_table_material_reads_n_and_k_on_a_nanometre_axis() {
    let material = Material::from_record(record(
        r#"{"id":"t","formulaNum":-1,"tabData":[[400,1.5,0.0],[500,1.8,0.04],[650,1.65,0.01],[900,1.7,0.02]]}"#,
    ))
    .unwrap();
    let d = material.dispersion(560.0, None).unwrap();
    let by_difference_n = differences(|t| material.nk(t).n, 560.0, 1.0);
    let by_difference_k = differences(|t| material.nk(t).k, 560.0, 1.0);
    for order in 0..3 {
        assert!(
            (d.n[order + 1] - by_difference_n[order]).abs()
                < 1e-9 * by_difference_n[order].abs().max(1e-9)
        );
        assert!(
            (d.k[order + 1] - by_difference_k[order]).abs()
                < 1e-9 * by_difference_k[order].abs().max(1e-9)
        );
    }
    assert!(d.in_range);
    assert!(!material.dispersion(399.0, None).unwrap().in_range);
    assert!(!material.dispersion(901.0, None).unwrap().in_range);
    assert!(material.dispersion(500.0, None).unwrap().on_knot);
}

#[test]
fn a_formula_with_no_index_has_no_derivatives() {
    // n^2 = 1 + 4 l^2 / (l^2 - 1) is negative between 0 and the pole at 1 um.
    let material = Material::from_record(record(
        r#"{"id":"s","formulaNum":2,"coefficients":[4.0,1.0]}"#,
    ))
    .unwrap();
    assert!(material.dispersion(500.0, None).is_none());
    assert!(material.dispersion(2000.0, None).is_some());
}

#[test]
fn a_declared_range_marks_what_lies_outside_it() {
    let material = Material::from_record(record(
        r#"{"id":"r","formulaNum":102,"coefficients":[1.5],"lambdaMin":0.4,"lambdaMax":0.8,"rangeDeclared":true}"#,
    ))
    .unwrap();
    assert!(material.dispersion(500.0, None).unwrap().in_range);
    assert!(material.dispersion(400.0, None).unwrap().in_range);
    assert!(!material.dispersion(350.0, None).unwrap().in_range);
    assert!(!material.dispersion(900.0, None).unwrap().in_range);
    // A range the record does not declare is no statement.
    let undeclared = Material::from_record(record(
        r#"{"id":"u","formulaNum":102,"coefficients":[1.5],"lambdaMin":0.4,"lambdaMax":0.8}"#,
    ))
    .unwrap();
    assert!(undeclared.dispersion(900.0, None).unwrap().in_range);
}
