//! What the reference tests share: reading the recorded data and keeping the worst difference.

#![allow(dead_code)]

use serde::de::DeserializeOwned;
use std::path::PathBuf;

/// Reads `tests/data/<file>`, recorded by a script of `tools/reference/`.
pub fn data<T: DeserializeOwned>(file: &str) -> T {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join(file);
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// The largest difference seen, with where.
pub struct Worst {
    pub kind: &'static str,
    pub tolerance: f64,
    pub worst: f64,
    pub at: String,
    pub count: usize,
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

    /// Fails when `difference` exceeds the tolerance or is not a number.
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
            "  worst {:<28} {:.1e} of {:.0e}  ({} comparisons, at {})",
            self.kind, self.worst, self.tolerance, self.count, self.at
        );
    }
}
