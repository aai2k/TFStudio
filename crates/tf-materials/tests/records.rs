//! Catalog records as a user catalog stores them (a formula with a k table, tables
//! under either rule, pages of the refractiveindex.info database as the browser
//! imports them) against what the JavaScript computes from the same record: n and k
//! on a grid, the range, and whether the index is held flat.

mod common;

use common::{Worst, data, relative_or_missing};
use serde::Deserialize;
use tf_materials::{Material, MaterialError, MaterialRecord};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    label: String,
    record: serde_json::Value,
    resolves: bool,
    #[serde(default)]
    wavelengths_nm: Vec<f64>,
    #[serde(default)]
    n: Vec<Option<f64>>,
    #[serde(default)]
    k: Vec<Option<f64>>,
    #[serde(default)]
    range_nm: Option<[f64; 2]>,
    #[serde(default)]
    held_flat: Option<bool>,
}

fn record(case: &Case) -> MaterialRecord {
    serde_json::from_value(case.record.clone()).unwrap_or_else(|e| panic!("{}: {e}", case.label))
}

#[test]
fn records_give_the_javascript_n_and_k() {
    let file: File = data("records.json");
    // Relative, as in tests/builtin.rs: identical on the machine that recorded
    // them, with room for another libm's `pow` in n. A record's k table is in um in
    // the JavaScript too, so k is identical.
    let mut worst_n = Worst::new("n", 1e-12);
    let mut worst_k = Worst::new("k", 1e-14);
    let mut built = 0;
    for case in file.cases.iter().filter(|c| c.resolves) {
        let material =
            Material::from_record(record(case)).unwrap_or_else(|e| panic!("{}: {e}", case.label));
        built += 1;
        for (i, &lambda) in case.wavelengths_nm.iter().enumerate() {
            let nk = material.nk(lambda);
            worst_n.check(relative_or_missing(nk.n, case.n[i]), || {
                format!("{} n at {lambda} nm", case.label)
            });
            worst_k.check(relative_or_missing(nk.k, case.k[i]), || {
                format!("{} k at {lambda} nm", case.label)
            });
        }
    }
    worst_n.report();
    worst_k.report();
    println!("  {built} records");
    assert!(built >= 30);
}

#[test]
fn records_give_the_javascript_range() {
    let file: File = data("records.json");
    for case in file.cases.iter().filter(|c| c.resolves) {
        let material = Material::from_record(record(case)).unwrap();
        // Absolute, in nm: a stated range is in um in the record and converts with a
        // rounding error of a few parts in 1e16.
        match (material.range_nm(), case.range_nm) {
            (None, None) => {}
            (Some(got), Some(expected)) => {
                for (g, e) in got.iter().zip(expected) {
                    assert!(
                        (g - e).abs() < 1e-9,
                        "{}: range {got:?} against {expected:?}",
                        case.label
                    );
                }
                assert_eq!(
                    Some(material.index_held_flat()),
                    case.held_flat,
                    "{} held flat",
                    case.label
                );
            }
            (got, expected) => panic!(
                "{}: range {got:?}, the JavaScript gives {expected:?}",
                case.label
            ),
        }
    }
}

#[test]
fn records_the_javascript_cannot_resolve_do_not_build() {
    let file: File = data("records.json");
    let unresolved: Vec<&Case> = file.cases.iter().filter(|c| !c.resolves).collect();
    assert_eq!(unresolved.len(), 2);
    for case in unresolved {
        let error = Material::from_record(record(case)).unwrap_err();
        match error {
            MaterialError::UnsupportedFormula { .. } | MaterialError::EmptyTable { .. } => {}
            other => panic!("{}: {other}", case.label),
        }
    }
}
