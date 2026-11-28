//! The checks of a specification against what the JavaScript app's `evaluateQualifier` gives of the
//! same designs and checks, at the default step and at each check's own. The numbers are recorded
//! by `tools/reference/qualifiers.mjs`.

mod common;

use common::{Worst, data};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_merit::qualifier_results;

#[derive(Deserialize)]
struct File {
    qualifiers: Vec<Value>,
    designs: Vec<Recorded>,
}

#[derive(Deserialize)]
struct Recorded {
    name: String,
    design: Value,
    coarse: Vec<Value>,
    own: Vec<Value>,
}

fn label(q: &Value) -> String {
    format!(
        "{} {}",
        q["kind"],
        q.get("flag").map_or(String::new(), |f| format!("flag {f}"))
    )
}

/// Whether two JSON values are equal, a number being equal to the same number written as an integer
/// or with a decimal point.
fn equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| equal(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| equal(v, w)))
        }
        _ => a == b,
    }
}

/// What the check says, other than the number: the verdict, the unit, why it has no value, and the
/// threshold it was held to.
fn same_words(ours: &Value, theirs: &Value, at: &str) {
    for field in ["pass", "unit", "summaryKey", "threshold", "summaryArgs"] {
        let (a, b) = (
            ours.get(field).unwrap_or(&Value::Null),
            theirs.get(field).unwrap_or(&Value::Null),
        );
        assert!(equal(a, b), "{at}: {field}: {a} here, {b} there");
    }
}

fn compare(
    design: &Design,
    qualifiers: &[Value],
    recorded: &[Value],
    coarse: bool,
    name: &str,
    value: &mut Worst,
    peak: &mut Worst,
) -> usize {
    let got = qualifier_results(design, qualifiers, coarse).unwrap();
    assert_eq!(got.len(), recorded.len());
    let mut compared = 0;
    for ((q, ours), theirs) in qualifiers.iter().zip(&got).zip(recorded) {
        let at = format!(
            "{name} ({}): {}",
            if coarse { "coarse" } else { "own step" },
            label(q)
        );
        assert!(theirs.get("error").is_none(), "{at}: the JavaScript failed");
        // A value that passes a bound is shown on, and a verdict that depends on the last digits of a
        // peak found to 1e-6 nm, are not compared as words where the numbers sit on the edge.
        match (ours["value"].as_f64(), theirs["value"].as_f64()) {
            (Some(x), Some(y)) => {
                let wavelength =
                    ours["unit"] == "nm" && q["kind"] != "FWHM" && q["kind"] != "EDGE_LAMBDA";
                let reading = (x - y).abs() / y.abs().max(1.0);
                if wavelength {
                    peak.check((x - y).abs(), || at.clone())
                } else {
                    value.check(reading, || at.clone())
                }
                if reading < 1e-6 || wavelength {
                    same_words(ours, theirs, &at);
                }
            }
            (None, None) => same_words(ours, theirs, &at),
            (a, b) => {
                panic!("{at}: {a:?} here, {b:?} there; ours {ours}, theirs {theirs}, check {q}")
            }
        }
        compared += 1;
    }
    compared
}

#[test]
fn every_check_gives_what_the_javascript_specification_gives() {
    let mut value = Worst::new("value, relative to 1 or itself", 1e-7);
    // The wavelength of a peak is found to about 1e-6 nm, and where the curve is flat the two programs
    // settle on different points of the flat stretch (see tests/merit.rs).
    let mut peak = Worst::new("peak wavelength, nm", 1e-4);
    let file: File = data("qualifiers.json");
    assert!(file.designs.len() >= 7 && file.qualifiers.len() >= 25);
    let mut compared = 0;
    for rec in &file.designs {
        let design = Design::from_json(&rec.design.to_string()).unwrap();
        compared += compare(
            &design,
            &file.qualifiers,
            &rec.coarse,
            true,
            &rec.name,
            &mut value,
            &mut peak,
        );
        compared += compare(
            &design,
            &file.qualifiers,
            &rec.own,
            false,
            &rec.name,
            &mut value,
            &mut peak,
        );
    }
    println!("{compared} checks, each held to the JavaScript's");
    value.report();
    peak.report();
}
