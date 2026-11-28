//! Every formula number against what the JavaScript `evalN` gives for the same
//! coefficients: sets chosen for the formulas the database has no page for, sets
//! built to hit a pole, and real pages of the refractiveindex.info database for
//! formulas 201 to 209.

mod common;

use common::{Worst, data, relative};
use serde::Deserialize;
use tf_materials::Formula;

#[derive(Deserialize)]
struct File {
    unsupported: Vec<i64>,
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
    n: Vec<Option<f64>>,
}

/// The formula numbers there are: Zemax 1 to 13, the series and OptiLayer family
/// 101 to 106, the database's 201 to 209.
fn every_number() -> Vec<i64> {
    (1..=13).chain(101..=106).chain(201..=209).collect()
}

#[test]
fn every_formula_number_matches_the_javascript() {
    let file: File = data("formulas.json");
    // Relative. The formulas are sums of a few terms and one square root or power;
    // V8 and the platform's libm may round `pow` differently by an ulp or two, which
    // a cancellation between terms can magnify. The JavaScript app's own check of
    // these formulas against the database's evaluator uses 1e-12 too.
    let mut worst = Worst::new("n of a formula", 1e-12);
    let mut real = 0;
    let mut none = 0;
    for entry in &file.formulas {
        let formula = Formula::from_number(entry.formula)
            .unwrap_or_else(|| panic!("formula {}", entry.formula));
        for case in &entry.cases {
            for (&lambda, &expected) in case.lambda_um.iter().zip(&case.n) {
                let got = formula.index(&case.coefficients, lambda);
                match (got, expected) {
                    (None, None) => none += 1,
                    (Some(a), Some(b)) => {
                        real += 1;
                        worst.check(relative(a, b), || {
                            format!("formula {} {} at {lambda} um", entry.formula, case.label)
                        });
                    }
                    _ => panic!(
                        "formula {} {} at {lambda} um: got {got:?}, the JavaScript gives {expected:?}",
                        entry.formula, case.label
                    ),
                }
            }
        }
    }
    worst.report();
    println!("  {real} wavelengths with an index, {none} without");
    assert!(real > 3000 && none > 300);
}

#[test]
fn every_formula_number_has_a_case_with_an_index() {
    let file: File = data("formulas.json");
    for number in every_number() {
        let entry = file
            .formulas
            .iter()
            .find(|e| e.formula == number)
            .unwrap_or_else(|| panic!("no case for {number}"));
        let with_index = entry.cases.iter().any(|c| c.n.iter().any(Option::is_some));
        assert!(with_index, "formula {number}: no case gives an index");
    }
    assert_eq!(file.formulas.len(), every_number().len());
}

#[test]
fn every_number_with_a_pole_case_has_a_wavelength_without_an_index() {
    // The cases built to hit a pole must in fact give no index somewhere, or they
    // test nothing.
    let file: File = data("formulas.json");
    for entry in &file.formulas {
        for case in entry.cases.iter().filter(|c| c.label.starts_with("pole")) {
            assert!(
                case.n.iter().any(Option::is_none),
                "formula {} {}",
                entry.formula,
                case.label
            );
        }
    }
}

#[test]
fn a_number_with_no_evaluator_gives_no_formula() {
    let file: File = data("formulas.json");
    for number in file.unsupported {
        assert_eq!(Formula::from_number(number), None, "{number}");
    }
    for number in every_number() {
        assert!(Formula::from_number(number).is_some(), "{number}");
    }
}
