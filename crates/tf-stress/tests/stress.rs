//! The stress analysis against the numbers the JavaScript app computes for the same designs
//! (`tools/reference/stress.mjs`), and against Essential Macleod's own stress table.

use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_stress::analyze;

#[derive(Deserialize)]
struct Recorded {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    #[serde(rename = "evalMode")]
    eval_mode: String,
    design: Design,
    expected: Value,
}

fn recorded() -> Recorded {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/stress.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// Relative tolerance of two numbers that come from the same formulas in the same order.
const TOLERANCE: f64 = 1e-10;

/// The largest relative difference seen and how many numbers were compared.
#[derive(Default)]
struct Worst {
    difference: f64,
    numbers: usize,
}

// Walks both trees together; a number differs by more than the tolerance, a key or a kind of
// value that is not in both, or a length that is not the same, is a failure at `at`.
fn compare(expected: &Value, actual: &Value, at: &str, worst: &mut Worst) {
    match (expected, actual) {
        (Value::Number(e), Value::Number(a)) => {
            let (e, a) = (e.as_f64().unwrap(), a.as_f64().unwrap());
            let difference = (a - e).abs() / e.abs().max(a.abs()).max(1e-6);
            assert!(
                difference <= TOLERANCE,
                "{at}: {a} is not {e} (off by {difference:e})"
            );
            worst.difference = worst.difference.max(difference);
            worst.numbers += 1;
        }
        (Value::Array(e), Value::Array(a)) => {
            assert_eq!(
                e.len(),
                a.len(),
                "{at}: {} entries, expected {}",
                a.len(),
                e.len()
            );
            for (index, (e, a)) in e.iter().zip(a).enumerate() {
                compare(e, a, &format!("{at}[{index}]"), worst);
            }
        }
        (Value::Object(e), Value::Object(a)) => {
            let keys = |m: &serde_json::Map<String, Value>| {
                let mut keys: Vec<String> = m.keys().cloned().collect();
                keys.sort();
                keys
            };
            assert_eq!(keys(e), keys(a), "{at}: keys differ");
            for (key, e) in e {
                compare(e, &a[key], &format!("{at}.{key}"), worst);
            }
        }
        (e, a) => assert_eq!(e, a, "{at}"),
    }
}

#[test]
fn the_analysis_matches_the_javascript_app() {
    let mut worst = Worst::default();
    let data = recorded();
    for case in &data.cases {
        let actual =
            analyze(&case.design, &case.eval_mode).unwrap_or_else(|e| panic!("{}: {e}", case.name));
        compare(&case.expected, &actual, &case.name, &mut worst);
    }
    println!(
        "  {} designs, {} numbers, worst relative difference {:.1e} of {TOLERANCE:.0e}",
        data.cases.len(),
        worst.numbers,
        worst.difference
    );
}

// The table of Essential Macleod's Tools, Analysis, Stress for the validation design at 20 C,
// deposited at 3000 C, copied out on 2026-09-20 and printed to three figures: each number is held
// to half of the last place it shows or half a percent, whichever is looser.
#[test]
fn the_validation_design_matches_the_macleod_table() {
    let close = |actual: f64, printed: &str, what: &str| {
        let expected: f64 = printed.parse().unwrap();
        let decimals = printed.split('.').nth(1).map_or(0, str::len);
        let tolerance = (0.5 * 10f64.powi(-(decimals as i32))).max(expected.abs() * 0.005);
        assert!(
            (actual - expected).abs() <= tolerance,
            "{what}: {actual} is not within {tolerance} of {expected}"
        );
    };
    let data = recorded();
    let case = data
        .cases
        .iter()
        .find(|c| c.name == "macleod validation case")
        .unwrap();
    let result = analyze(&case.design, &case.eval_mode).unwrap();
    let rows = result["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 4);
    // Macleod's layer 1 is next to the medium, the last row here, where layers count from the substrate.
    let printed = [
        ("-4.05", "18.4", "14.2", "6.84"),
        ("-0.955", "2.7", "16.3", "8.18"),
        ("-4.05", "27.7", "37.6", "18.4"),
        ("-0.955", "4.32", "66.4", "20.6"),
    ];
    for (index, (stress_gpa, energy, delamination, shear)) in printed.iter().enumerate() {
        let row = &rows[rows.len() - 1 - index];
        let at = format!("Macleod layer {}", index + 1);
        close(
            row["stressMPa"].as_f64().unwrap() / 1000.0,
            stress_gpa,
            &format!("{at}: stress"),
        );
        close(
            row["strainEnergy"].as_f64().unwrap(),
            energy,
            &format!("{at}: strain energy"),
        );
        close(
            row["delamination"].as_f64().unwrap(),
            delamination,
            &format!("{at}: delamination factor"),
        );
        close(
            row["shearMPa"].as_f64().unwrap(),
            shear,
            &format!("{at}: edge shear"),
        );
    }
    let whole = &result["whole"];
    close(
        whole["strainEnergy"].as_f64().unwrap(),
        "53.1",
        "total strain energy",
    );
    close(
        whole["radiusM"].as_f64().unwrap(),
        "1050",
        "radius of curvature",
    );
    close(
        whole["deflectionUm"].as_f64().unwrap(),
        "0.129",
        "centre deflection, um",
    );
    close(
        whole["cracking"].as_f64().unwrap(),
        "34.8",
        "cracking parameter",
    );
    assert!(result["missing"].as_array().unwrap().is_empty());
}

#[test]
fn a_layer_of_a_material_that_resolves_nowhere_is_an_error() {
    let data = recorded();
    let mut design = data.cases[0].design.clone();
    design.front_layers[0].material = Some("user_m:Gone".to_string());
    assert!(analyze(&design, "front").is_err());
}
