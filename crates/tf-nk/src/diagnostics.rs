//! Whether an extracted set of film constants can be believed. A characterization that reports
//! only its residual is not much use: Macleod's worked examples show a model fitting its data
//! perfectly while describing the wrong film, and the shape of the fitted curve is what gives
//! it away (Macleod, Thin-Film Optical Filters, 5th ed., "Measurement of the Optical
//! Properties", Figures 14.13 and 14.14 and the text around them).
//!
//! Warnings name a condition a source calls wrong. Anything that is a matter of degree is
//! reported as a number and left to the reader.

use crate::fits::{Fit, Summary};
use crate::newton::EXTINCTION_MAX;
use crate::numeric::{max, max_of, min_of, not_above};
use crate::resolution::{PHOTOMETRIC_ACCURACY, resolvable_extinction};
use crate::result::QuantityMap;
use crate::sample::{Quantity, channel_difference};
use serde::Serialize;
use serde_json::{Value, json};

/// A condition worth telling, with what was found.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Warning {
    pub code: &'static str,
    pub detail: Value,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    pub warnings: Vec<Warning>,
    pub index_range: [f64; 2],
    pub extinction_range: [f64; 2],
    pub resolvable_extinction: f64,
}

struct FitRow {
    lambda: f64,
    n: f64,
    k: f64,
}

/// The fitted model on an even grid of 201 points across the fitted range.
fn sample_fit(fit: &Fit, range_nm: [f64; 2]) -> Vec<FitRow> {
    let samples = 200;
    let [low, high] = range_nm;
    (0..=samples)
        .map(|index| {
            let lambda = low + ((high - low) * index as f64) / samples as f64;
            let (n, k) = fit.nk(lambda);
            FitRow { lambda, n, k }
        })
        .collect()
}

/// Macleod's danger signal, an extinction that grows toward longer wavelengths, above what the
/// measurement could resolve. Dielectrics only: in a metal k rises with wavelength by nature
/// (Macleod Section 5.1.1).
fn rising_extinction(rows: &[FitRow], thickness_nm: f64) -> Option<Value> {
    let (first, last) = (rows.first()?, rows.last()?);
    let floor = resolvable_extinction(last.lambda, thickness_nm);
    if not_above(last.k, first.k) || not_above(last.k, floor) {
        return None;
    }
    Some(json!({ "fromK": first.k, "toK": last.k, "floor": floor }))
}

/// A rise smaller than this is floating-point noise in an analytic model sampled at 201 points,
/// not a turn in the curve.
const INDEX_RISE_EPSILON: f64 = 1e-6;

/// An index that turns upward inside the range of a film that absorbs nowhere in it: away from
/// any absorption band the index falls as wavelength rises.
fn rising_index(rows: &[FitRow], transparent: bool) -> Option<Value> {
    if !transparent {
        return None;
    }
    let mut turns_at = None;
    let mut rise = 0.0;
    for pair in rows.windows(2) {
        let step = pair[1].n - pair[0].n;
        if step <= 0.0 {
            continue;
        }
        turns_at.get_or_insert(pair[0].lambda);
        rise += step;
    }
    (rise > INDEX_RISE_EPSILON).then(
        || json!({ "turnsAt": turns_at, "toLambda": rows[rows.len() - 1].lambda, "rise": rise }),
    )
}

/// Where a fitted extinction leaves what the pointwise solve brackets its own steps in.
fn extinction_out_of_range(rows: &[FitRow]) -> Option<Value> {
    rows.iter().find_map(|row| {
        if !row.k.is_finite() {
            Some(json!({ "k": null, "lambda": row.lambda }))
        } else if row.k > EXTINCTION_MAX {
            Some(json!({ "k": row.k, "lambda": row.lambda }))
        } else {
            None
        }
    })
}

/// Where a transparent-film model leaves the indices such a film can have.
fn index_out_of_range(rows: &[FitRow]) -> Option<Value> {
    let (mut lowest, mut highest) = (f64::INFINITY, f64::NEG_INFINITY);
    for row in rows {
        if !row.n.is_finite() {
            return Some(json!({ "n": null, "lambda": row.lambda }));
        }
        if row.n < lowest {
            lowest = row.n;
        }
        if row.n > highest {
            highest = row.n;
        }
    }
    let at = |value: f64| rows.iter().find(|row| row.n == value).map(|row| row.lambda);
    if lowest < 1.0 {
        return Some(json!({ "n": lowest, "lambda": at(lowest) }));
    }
    if highest > 8.0 {
        return Some(json!({ "n": highest, "lambda": at(highest) }));
    }
    None
}

fn residual_summary(calculated: &[f64], measured: &[f64], quantity: Quantity) -> Summary {
    let mut sum_squared = 0.0;
    let mut largest: f64 = 0.0;
    for (point, value) in measured.iter().enumerate() {
        let error = channel_difference(
            quantity,
            calculated.get(point).copied().unwrap_or(f64::NAN),
            *value,
        );
        sum_squared += error * error;
        largest = max(largest, error.abs());
    }
    Summary {
        rms: (sum_squared / measured.len().max(1) as f64).sqrt(),
        max: largest,
        points: measured.len(),
    }
}

/// The residual of each measured channel.
pub(crate) fn channel_residuals(
    calculated: &QuantityMap<Vec<f64>>,
    measured: &QuantityMap<Vec<f64>>,
) -> QuantityMap<Summary> {
    let mut residuals = QuantityMap::default();
    for (quantity, values) in measured.iter() {
        let empty = Vec::new();
        let calculated = calculated.get(*quantity).unwrap_or(&empty);
        residuals.insert(*quantity, residual_summary(calculated, values, *quantity));
    }
    residuals
}

/// A photometric fit that misses the measurement by more than three times the stated 0.1%
/// absolute accuracy. Psi and Delta have no accuracy in the sources to judge against.
fn model_mismatch(residuals: &QuantityMap<Summary>) -> Option<Value> {
    let mut worst: Option<(Quantity, Summary)> = None;
    for (quantity, summary) in residuals.iter() {
        if !quantity.is_photometric() {
            continue;
        }
        if worst.is_none_or(|(_, w)| summary.rms > w.rms) {
            worst = Some((*quantity, *summary));
        }
    }
    let (quantity, worst) = worst?;
    (worst.rms > 3.0 * PHOTOMETRIC_ACCURACY).then(|| {
        json!({ "quantity": quantity.name(), "rms": worst.rms, "expected": PHOTOMETRIC_ACCURACY })
    })
}

/// R + T above unity on average over the range, beyond the stated accuracy: a calibration fault
/// lifts every wavelength together, while the worst single point of two noisy channels sits
/// about three times the accuracy above one on its own. The worst point travels in the detail.
pub(crate) fn energy_excess(measured: &QuantityMap<Vec<f64>>) -> Option<Value> {
    let (t, r) = (measured.get(Quantity::T)?, measured.get(Quantity::R)?);
    let (mut worst, mut at, mut sum) = (0.0, None, 0.0);
    for (point, value) in t.iter().enumerate() {
        let total = value + r.get(point).copied().unwrap_or(f64::NAN);
        if total > worst {
            worst = total;
            at = Some(point);
        }
        sum += total;
    }
    if t.is_empty() {
        return None;
    }
    let mean = sum / t.len() as f64;
    (mean > 1.0 + PHOTOMETRIC_ACCURACY)
        .then(|| json!({ "total": worst, "mean": mean, "point": at }))
}

/// Everything worth saying about a finished fit.
pub(crate) fn fit_diagnostics(
    fit: &Fit,
    range_nm: [f64; 2],
    thickness_nm: f64,
    measured: &QuantityMap<Vec<f64>>,
    residuals: &QuantityMap<Summary>,
    metallic: bool,
    energy_comparable: bool,
) -> Diagnostics {
    let rows = sample_fit(fit, range_nm);
    let mut warnings = Vec::new();
    let mut warn = |code: &'static str, detail: Option<Value>| {
        if let Some(detail) = detail {
            warnings.push(Warning { code, detail });
        }
    };
    let floor = resolvable_extinction((range_nm[0] + range_nm[1]) / 2.0, thickness_nm);
    let transparent = !metallic && rows.iter().all(|row| row.k <= floor);

    warn("anomalousDispersion", rising_index(&rows, transparent));
    if !metallic {
        warn("risingExtinction", rising_extinction(&rows, thickness_nm));
        warn("indexOutOfRange", index_out_of_range(&rows));
        warn("extinctionOutOfRange", extinction_out_of_range(&rows));
    }
    // R + T is an energy balance only under the same illumination.
    warn(
        "energyExcess",
        if energy_comparable {
            energy_excess(measured)
        } else {
            None
        },
    );
    warn("modelMismatch", model_mismatch(residuals));
    // Reflectance fringes alone must not be used to extract an extinction coefficient:
    // reflectance is insensitive to absorption unless it is very large.
    let angular_or_t = [Quantity::T, Quantity::Psi, Quantity::Del]
        .iter()
        .any(|q| measured.get(*q).is_some());
    if !angular_or_t && rows.iter().any(|row| row.k > 0.0) {
        warn("extinctionFromReflectanceOnly", Some(json!({})));
    }

    Diagnostics {
        warnings,
        index_range: [
            min_of(rows.iter().map(|r| r.n)),
            max_of(rows.iter().map(|r| r.n)),
        ],
        extinction_range: [
            min_of(rows.iter().map(|r| r.k)),
            max_of(rows.iter().map(|r| r.k)),
        ],
        resolvable_extinction: floor,
    }
}
