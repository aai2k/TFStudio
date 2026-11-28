//! PCHIP, linear and n,k tables against the JavaScript's `pchip.js` on the same
//! points: uneven spacing, repeats, unsorted rows, missing cells, steps and noise.

mod common;

use common::{Worst, data, relative_or_missing};
use serde::Deserialize;
use tf_materials::{Interpolation, Interpolator, Material, MaterialRecord};

#[derive(Deserialize)]
struct File {
    interpolators: Vec<InterpolatorCase>,
    samplers: Vec<SamplerCase>,
}

#[derive(Deserialize)]
struct InterpolatorCase {
    label: String,
    rule: String,
    extinction: bool,
    points: Vec<[Option<f64>; 2]>,
    x: Vec<f64>,
    y: Vec<Option<f64>>,
    knots: Vec<f64>,
}

#[derive(Deserialize)]
struct SamplerCase {
    label: String,
    rule: String,
    rows: Vec<Vec<Option<f64>>>,
    x: Vec<f64>,
    nk: Vec<[Option<f64>; 2]>,
    range_nm: [f64; 2],
}

fn rule(name: &str) -> Interpolation {
    Interpolation::from_name(Some(name))
}

/// Relative. Both rules use only +, -, * and / in the same order as the JavaScript
/// and neither language fuses a multiply with an add, so the values are identical
/// (the worst difference is 0); an ulp is allowed in case a compiler reorders
/// anything.
const TOLERANCE: f64 = 4e-16;

#[test]
fn interpolators_match_the_javascript() {
    let file: File = data("interpolation.json");
    let mut worst = Worst::new("interpolated value", TOLERANCE);
    for case in &file.interpolators {
        let points: Vec<(f64, f64)> = case
            .points
            .iter()
            .map(|p| (p[0].unwrap_or(f64::NAN), p[1].unwrap_or(f64::NAN)))
            .collect();
        let rule = rule(&case.rule);
        let at = if case.extinction {
            Interpolator::extinction(&points, rule)
        } else {
            Interpolator::new(&points, rule)
        }
        .unwrap_or_else(|| panic!("{}: no interpolator", case.label));
        assert_eq!(at.knots(), case.knots.as_slice(), "{} knots", case.label);
        for (&x, &expected) in case.x.iter().zip(&case.y) {
            worst.check(relative_or_missing(at.value(x), expected), || {
                format!("{} {} at {x}", case.label, case.rule)
            });
        }
    }
    worst.report();
}

#[test]
fn n_k_tables_match_the_javascript_sampler() {
    let file: File = data("interpolation.json");
    let mut worst = Worst::new("table n and k", TOLERANCE);
    for case in &file.samplers {
        let record = MaterialRecord {
            id: case.label.clone(),
            formula_num: -1,
            tab_data: case.rows.clone(),
            interp: Some(case.rule.clone()),
            ..MaterialRecord::default()
        };
        let material =
            Material::from_record(record).unwrap_or_else(|e| panic!("{}: {e}", case.label));
        assert_eq!(
            material.table_extents_nm()[0],
            case.range_nm,
            "{} extent",
            case.label
        );
        for (&x, expected) in case.x.iter().zip(&case.nk) {
            let nk = material.nk(x);
            let at = || format!("{} {} at {x}", case.label, case.rule);
            worst.check(relative_or_missing(nk.n, expected[0]), at);
            worst.check(relative_or_missing(nk.k, expected[1]), at);
        }
    }
    worst.report();
}
