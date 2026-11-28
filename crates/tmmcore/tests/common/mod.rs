//! What the reference tests share: reading the recorded data and keeping the
//! worst difference of each kind, so a run prints how far from its tolerance it is.

#![allow(dead_code)]

use num_complex::Complex64;
use serde::de::DeserializeOwned;
use std::path::PathBuf;

/// Reads `tests/data/<file>`, recorded by `tools/reference/tmm.mjs`.
pub fn data<T: DeserializeOwned>(file: &str) -> T {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join(file);
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

pub fn complex([re, im]: [f64; 2]) -> Complex64 {
    Complex64::new(re, im)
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
            "  worst {:<28} {:.1e} of {:.0e}  ({} comparisons, at {})",
            self.kind, self.worst, self.tolerance, self.count, self.at
        );
    }
}

/// `|a - b|` as a fraction of `|b|`, the reference.
pub fn relative(a: f64, b: f64) -> f64 {
    (a - b).abs() / b.abs().max(1e-300)
}

/// `|a - b|` as a fraction of `|b|` for complex numbers.
pub fn relative_complex(a: Complex64, b: Complex64) -> f64 {
    (a - b).norm() / b.norm().max(1e-300)
}

/// How far `got` is from `reference`, as a fraction of what is allowed:
/// `absolute + relative * |reference|`. 1 is the limit.
pub fn fraction_of_allowed(got: f64, reference: f64, absolute: f64, relative: f64) -> f64 {
    (got - reference).abs() / (absolute + relative * reference.abs())
}
