//! What the status bar's monitors read, against what the JavaScript app's `computeMonitor` reads
//! of the same designs. The numbers are recorded by `tools/reference/monitors.mjs`.

mod common;

use common::{Worst, data};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_merit::monitor_values;

#[derive(Deserialize)]
struct File {
    monitors: Vec<Value>,
    designs: Vec<Recorded>,
}

#[derive(Deserialize)]
struct Recorded {
    name: String,
    design: Value,
    /// `null` where the JavaScript read nothing.
    values: Vec<Option<f64>>,
}

/// A monitor as the log names it.
fn label(monitor: &Value) -> String {
    let field = |name: &str| {
        monitor
            .get(name)
            .map_or(String::new(), |v| format!(" {name} {v}"))
    };
    format!(
        "{}{}{}{}",
        monitor["type"],
        field("qty"),
        field("lambda"),
        field("lambdaStart")
    )
}

#[test]
fn every_monitor_reads_what_the_javascript_status_bar_reads() {
    // The same arithmetic on both sides, with the kernel's last digits and the searches' own
    // stopping rules: a peak found to about 1e-6 nm, a crossing bisected to the last bit.
    let mut value = Worst::new("reading, relative to 1 or itself", 1e-8);
    // The wavelength of an extremum is found to about 1e-6 nm, and where the curve is flat the
    // two programs settle on different points of the flat stretch, up to 1e-4 nm apart (see
    // tests/merit.rs).
    let mut peak = Worst::new("peak wavelength, nm", 1e-4);
    let file: File = data("monitors.json");
    assert!(file.designs.len() >= 7 && file.monitors.len() >= 40);
    let mut read = 0;
    let mut empty = 0;
    let mut stress = 0;
    for rec in &file.designs {
        let design = Design::from_json(&rec.design.to_string()).unwrap();
        let got = monitor_values(&design, &file.monitors).unwrap();
        assert_eq!(got.len(), rec.values.len());
        for ((monitor, ours), theirs) in file.monitors.iter().zip(&got).zip(&rec.values) {
            let at = || format!("{}: {}", rec.name, label(monitor));
            match (ours, theirs) {
                (Some(x), Some(y)) => {
                    stress += usize::from(monitor["type"] == "STR");
                    let is_peak = monitor["type"]
                        .as_str()
                        .is_some_and(|t| t.starts_with("MXW") || t.starts_with("MNW"));
                    if is_peak {
                        peak.check((x - y).abs(), at);
                    } else {
                        value.check((x - y).abs() / y.abs().max(1.0), at);
                    }
                    read += 1;
                }
                (None, None) => empty += 1,
                (ours, theirs) => panic!("{}: read {ours:?} here, {theirs:?} there", at()),
            }
        }
    }
    println!("{read} readings and {empty} empty monitors match the reference");
    assert_eq!(stress, file.designs.len());
    value.report();
    peak.report();
}
