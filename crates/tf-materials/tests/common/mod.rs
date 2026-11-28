//! What the reference tests share: reading the recorded data and keeping the
//! worst difference of each kind, so a run prints how far from its tolerance it is.

#![allow(dead_code)]

use serde::de::DeserializeOwned;
use std::path::PathBuf;

/// Reads `tests/data/<file>`, recorded by `tools/reference/materials.mjs`.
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

/// `|a - b|` as a fraction of `|b|`, the reference.
pub fn relative(a: f64, b: f64) -> f64 {
    (a - b).abs() / b.abs().max(1e-300)
}

/// The difference of a value with a reference that is `None` where the JavaScript
/// has NaN: 0 when both have no value, infinite when only one does.
pub fn relative_or_missing(a: f64, reference: Option<f64>) -> f64 {
    match reference {
        None if a.is_nan() => 0.0,
        None => f64::INFINITY,
        Some(_) if a.is_nan() => f64::INFINITY,
        Some(b) => relative(a, b),
    }
}
