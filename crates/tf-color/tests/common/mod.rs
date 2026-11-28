//! What the reference tests share: reading the recorded data and keeping the worst
//! difference of each kind, so a run prints how far from its tolerance it is.

#![allow(dead_code)]

use serde::de::DeserializeOwned;
use std::path::PathBuf;

/// Reads `tests/data/<file>`, recorded by `tools/reference/color.mjs`.
pub fn data<T: DeserializeOwned>(file: &str) -> T {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join(file);
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// A kind of difference with its tolerance and the worst one seen.
pub struct Worst {
    kind: &'static str,
    tolerance: f64,
    worst: f64,
    at: String,
    count: usize,
}

impl Worst {
    pub fn new(kind: &'static str, tolerance: f64) -> Worst {
        Worst {
            kind,
            tolerance,
            worst: 0.0,
            at: String::new(),
            count: 0,
        }
    }

    /// Fails when `difference` exceeds the tolerance or is NaN.
    pub fn check(&mut self, difference: f64, at: impl FnOnce() -> String) {
        self.count += 1;
        assert!(
            difference <= self.tolerance,
            "{}: {} off by {difference:e}, tolerance {:e}",
            at(),
            self.kind,
            self.tolerance
        );
        if difference > self.worst {
            self.worst = difference;
            self.at = at();
        }
    }

    pub fn report(&self) {
        println!(
            "  worst {:<24} {:.1e} of {:.0e}  ({} comparisons, at {})",
            self.kind, self.worst, self.tolerance, self.count, self.at
        );
    }
}

/// `|a - b|` against a reference `b` of size `scale` or more: relative for a large value,
/// absolute in units of `scale` for a small one.
pub fn scaled(a: f64, b: f64, scale: f64) -> f64 {
    (a - b).abs() / b.abs().max(scale)
}

/// The difference of a value with a reference that is `None` where the JavaScript has
/// NaN or no value: 0 when both have none, infinite when only one does.
pub fn scaled_or_missing(a: Option<f64>, reference: Option<f64>, scale: f64) -> f64 {
    match (a.filter(|v| !v.is_nan()), reference) {
        (None, None) => 0.0,
        (Some(a), Some(b)) => scaled(a, b, scale),
        _ => f64::INFINITY,
    }
}
