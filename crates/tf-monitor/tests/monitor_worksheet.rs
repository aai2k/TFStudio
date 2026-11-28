//! The monitoring worksheet and the wavelength search against what the JavaScript app's
//! `buildMonitorWorksheet` and `autoChipLambdas` give for the same designs and settings. The
//! numbers are recorded by `tools/reference/monitor_worksheet.mjs`.

mod common;

use common::{Worst, data};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_monitor::{Options, auto_chip_lambdas, build_monitor_worksheet};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    design: Value,
    options: Value,
    sheet: Option<Value>,
    error: Option<Value>,
    lambdas: Option<Vec<f64>>,
}

/// Compares two JSON trees: numbers within `tolerance` of the larger of 1 and the recorded value,
/// everything else equal. A number the recording wrote as null, because it was not a number,
/// matches null alone.
fn compare(ours: &Value, theirs: &Value, at: &str, key: &str, worst: &mut [Worst; 3]) {
    match (ours, theirs) {
        (Value::Number(a), Value::Number(b)) => {
            let (a, b) = (a.as_f64().unwrap(), b.as_f64().unwrap());
            let difference = (a - b).abs() / b.abs().max(1.0);
            // The positions and values of a curve, the termination errors, the rest.
            let which = match key {
                "x" | "y" | "thickness" => 0,
                "terminationErrNm" | "terminationErrPct" | "slope" | "cutoffRatio" => 1,
                _ => 2,
            };
            worst[which].check(difference, || format!("{at}.{key}: {a} here, {b} there"));
        }
        (Value::Array(a), Value::Array(b)) => {
            assert_eq!(a.len(), b.len(), "{at}.{key}: length");
            for (i, (x, y)) in a.iter().zip(b).enumerate() {
                compare(x, y, at, key, worst);
                let _ = i;
            }
        }
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(
                a.len(),
                b.len(),
                "{at}: fields {:?} here, {:?} there",
                a.keys().collect::<Vec<_>>(),
                b.keys().collect::<Vec<_>>()
            );
            for (k, y) in b {
                let x = a.get(k).unwrap_or_else(|| panic!("{at}: no field {k}"));
                compare(x, y, at, k, worst);
            }
        }
        _ => assert_eq!(ours, theirs, "{at}.{key}"),
    }
}

#[test]
fn the_worksheet_and_the_wavelength_search_are_the_javascript_apps() {
    let file: File = data("monitor_worksheet.json");
    assert!(file.cases.len() >= 50);
    let mut worst = [
        Worst::new("curve points", 1e-12),
        Worst::new("termination, slope", 1e-9),
        Worst::new("signals, positions", 1e-12),
    ];
    let (mut sheets, mut searches) = (0, 0);
    for case in &file.cases {
        let design = Design::from_json(&case.design.to_string()).unwrap();
        let options = Options::from_json(&case.options);
        match (build_monitor_worksheet(&design, &options), &case.sheet) {
            (Ok(sheet), Some(theirs)) => {
                compare(&sheet.to_json(), theirs, &case.name, "", &mut worst);
                sheets += 1;
            }
            (Err(error), None) => {
                assert!(case.error.is_some(), "{}: {error}", case.name);
            }
            (ours, theirs) => panic!(
                "{}: {:?} here, {} there",
                case.name,
                ours.map(|_| ()),
                theirs.is_some()
            ),
        }
        if let Some(theirs) = &case.lambdas {
            let ours = auto_chip_lambdas(&design, &options).unwrap();
            assert_eq!(&ours, theirs, "{}: the monitor wavelengths", case.name);
            searches += 1;
        }
    }
    println!("{sheets} worksheets, {searches} wavelength searches");
    for w in &worst {
        w.report();
    }
}
