//! The merit of a design from the values of its rows: each row's miss against its target,
//! the unit scale that lets rows in different units share one merit, the merit (MF), the
//! optical merit (OMF) and each row's share of it.
//!
//! # The merit
//!
//! Rows of different units share one weighted root mean square:
//!
//! ```text
//! MF = sqrt( sum w_i (r_i / sigma_i)^2 / sum w_i )
//! ```
//!
//! where `r_i` is the row's miss and `sigma_i` its unit scale, so that `w_i` is a pure
//! importance (the normalized least squares of Press et al., Numerical Recipes, section
//! 15.1; Macleod, Thin-Film Optical Filters 5th ed., ch. 3, eq. 3.31). `sigma` is 1 for every
//! row in a fraction (T, R, A, their averages, range targets and worst cases) and for the
//! thickness rows, which stay hard: a violated bound should dominate. A wavelength row (MXW*,
//! MNW*) is in nm and has [`ARGWAVE_RESIDUAL_SCALE_NM`], so a 5 nm miss of a peak weighs like
//! a 1 % miss of a fraction.
//!
//! The thickness rows (MNT, MXT, TT) are what the coater can build rather than what the
//! coating does. Their one-sided penalty adds to the numerator, but their weight stays out
//! of the denominator, so a satisfied bound leaves the MF exactly equal to the OMF and a
//! violated one raises it smoothly.

use crate::color_rows::{color_scale, is_hue};
use crate::evaluate::Evaluation;
use crate::log_reading::LogUnit;
use crate::operand::{Comparison, EllipsometricQuantity, Kind, MathKind, Operand, PhaseQuantity};
use crate::phase_rows::normalize_degrees;
use std::collections::{HashMap, HashSet};

/// The scale, nm, of a wavelength row: a 5 nm miss of a peak or an edge weighs like a 1 %
/// miss of a fraction.
pub const ARGWAVE_RESIDUAL_SCALE_NM: f64 = 500.0;

/// The unit scale of a row that is not a math row. The scales of the kinds this crate does
/// not evaluate yet come with them.
pub fn operand_residual_scale(op: &Operand) -> f64 {
    match op.kind {
        Kind::ArgWave { .. } => ARGWAVE_RESIDUAL_SCALE_NM,
        Kind::LogPoint => LogUnit::Decibel.sigma(),
        Kind::LogWorstCase { unit, .. } => unit.sigma(),
        Kind::PeakToPeak => LogUnit::Decibel.sigma(),
        Kind::MeasuredCurve => match op.measured.as_ref().map(|held| held.quantity.as_str()) {
            Some("TDB") => LogUnit::Decibel.sigma(),
            Some("PSI") => 10.0,
            Some("DEL") => 20.0,
            _ => 1.0,
        },
        Kind::Phase(row) => phase_scale(row.quantity),
        Kind::Color(_) => color_scale(op.color.as_deref().unwrap_or("")),
        // Psi 10 and Delta 20 degrees, ten times what a spectroscopic ellipsometer repeats to
        // (about 0.01 and 0.02 degrees, Fujiwara, Spectroscopic Ellipsometry, Wiley 2007), the
        // way 1 % is about ten times what a spectrophotometer repeats to. tan Psi and cos
        // Delta are of order 1.
        Kind::Ellipsometric(EllipsometricQuantity::Psi) => 10.0,
        Kind::Ellipsometric(EllipsometricQuantity::Delta) => 20.0,
        _ => 1.0,
    }
}

/// The scale of a phase row's unit, chosen so that a miss one would accept weighs like a 1 %
/// miss of a fraction: 180 degrees of phase, 50 fs of group delay, 50 fs^2 of dispersion and
/// 500 fs^3 of third-order dispersion.
fn phase_scale(quantity: PhaseQuantity) -> f64 {
    match quantity {
        PhaseQuantity::Phase => 180.0,
        PhaseQuantity::GroupDelay | PhaseQuantity::GroupDelayDispersion => 50.0,
        PhaseQuantity::ThirdOrder => 500.0,
    }
}

/// How a math row's miss is taken.
fn math_residual_kind(kind: MathKind) -> Miss {
    match kind {
        MathKind::AtLeast | MathKind::AbsoluteAtLeast => Miss::Under,
        MathKind::AtMost | MathKind::AbsoluteAtMost => Miss::Over,
        _ => Miss::Equality,
    }
}

enum Miss {
    /// `max(0, target - value)`: the value should be at least its target.
    Under,
    /// `max(0, value - target)`: the value should be at most its target.
    Over,
    /// `value - target`.
    Equality,
}

/// A math row's miss: NaN where the row it reads has no value, so that the merit cannot count
/// its weight.
fn math_residual(kind: MathKind, target: f64, value: f64) -> f64 {
    if !value.is_finite() {
        return f64::NAN;
    }
    match math_residual_kind(kind) {
        Miss::Under => (target - value).max(0.0),
        Miss::Over => (value - target).max(0.0),
        Miss::Equality => value - target,
    }
}

/// The walk that finds the unit scale of the math rows through the rows they read.
struct ScaleWalk<'a> {
    rows: HashMap<&'a str, &'a Operand>,
    path: HashSet<&'a str>,
    found: HashMap<&'a str, f64>,
}

impl<'a> ScaleWalk<'a> {
    /// A math row's scale is the scale of the unit its value is in, read through the rows it
    /// refers to, so a row reading one other row scores a miss exactly as that row would with
    /// the same target. A difference or a sum of two rows on one scale takes it; two
    /// different scales share none, and the scale stays 1. A product takes the product of the
    /// two. A constant has no unit and so no scale: a row reading a constant and another row
    /// takes that row's, and a row reading constants alone keeps 1. A reference that cannot
    /// be followed, to a deleted row or round a loop, gives 1: such a row has no value
    /// anyway.
    fn math_scale(&mut self, op: &'a Operand) -> f64 {
        if let Some(found) = self.found.get(op.id.as_str()) {
            return *found;
        }
        if self.path.contains(op.id.as_str()) {
            return 1.0;
        }
        self.path.insert(op.id.as_str());
        let sigma = self.own_math_scale(op);
        self.path.remove(op.id.as_str());
        self.found.insert(op.id.as_str(), sigma);
        sigma
    }

    fn own_math_scale(&mut self, op: &'a Operand) -> f64 {
        let Kind::Math(kind) = op.kind else {
            return 1.0;
        };
        match kind {
            MathKind::Difference | MathKind::Sum | MathKind::Product => {
                let scales: Vec<f64> = [op.ref_id1.as_deref(), op.ref_id2.as_deref()]
                    .into_iter()
                    .filter_map(|id| self.scale_of_row(id))
                    .collect();
                if kind == MathKind::Product {
                    return scales.iter().product();
                }
                match scales.as_slice() {
                    [a, b] => {
                        if a == b {
                            *a
                        } else {
                            1.0
                        }
                    }
                    [one] => *one,
                    _ => 1.0,
                }
            }
            _ => {
                // An old OPGT or OPLT names the row it reads by type, and scores as that row.
                if let Some(base) = op.legacy_base_row() {
                    return operand_residual_scale(&base);
                }
                self.scale_of_row(op.ref_id.as_deref()).unwrap_or(1.0)
            }
        }
    }

    /// The scale of the row `id` names, or none for a constant, which has none.
    fn scale_of_row(&mut self, id: Option<&str>) -> Option<f64> {
        let Some(row) = id.and_then(|id| self.rows.get(id).copied()) else {
            return Some(1.0);
        };
        match row.kind {
            Kind::Constant => None,
            Kind::Math(_) => Some(self.math_scale(row)),
            _ => Some(operand_residual_scale(row)),
        }
    }
}

/// The unit scale of each row of `operands`. A math row's is read through the rows it refers
/// to, which is why it needs the whole list.
pub fn residual_scales(operands: &[Operand]) -> Vec<f64> {
    let mut walk = ScaleWalk {
        rows: operands.iter().map(|op| (op.id.as_str(), op)).collect(),
        path: HashSet::new(),
        found: HashMap::new(),
    };
    operands
        .iter()
        .map(|op| match op.kind {
            Kind::Math(_) => walk.math_scale(op),
            _ => operand_residual_scale(op),
        })
        .collect()
}

/// The miss of a row at `value` against its target, before the unit scale. A thickness
/// total is held by its comparison: at most and at least penalize one side and give 0 where
/// they hold, equal is the two-sided miss. A layer bound and a worst case are one-sided: a
/// thinnest layer and a lowest value should be at least their target, the others at most.
/// A math row takes its own, a range target already carries its RMS deviation, and the rest
/// miss by `value - target`. A hue row of colour takes its miss at a chroma:
/// [`operand_residual_at_chroma`].
pub fn operand_residual(op: &Operand, value: f64) -> f64 {
    operand_residual_at_chroma(op, value, 0.0)
}

/// [`operand_residual`] for a row that may be a hue of colour, whose miss is the colour
/// difference `dH* = 2 C sin(dh / 2)` at the chroma `C` its evaluation kept, with `dh` the hue
/// difference taken the short way round (CIE 15:2004).
pub fn operand_residual_at_chroma(op: &Operand, value: f64, chroma: f64) -> f64 {
    match op.kind {
        // A CCT row is missed in mired, 10^6 / T: the least perceptible difference is near 5 mired
        // and about constant from 1800 to 11000 K (Crandell, Freund and Moen, J. SMPE 55, 74 (1950)).
        Kind::Color(_) if op.color.as_deref() == Some("CCT") => 1e6 / op.target - 1e6 / value,
        Kind::Color(_) if is_hue(op.color.as_deref().unwrap_or("")) => {
            2.0 * chroma
                * (normalize_degrees(value - op.target) * std::f64::consts::PI / 360.0).sin()
        }
        Kind::TotalThickness | Kind::Stress => match op.comparison {
            Some(Comparison::AtMost) => (value - op.target).max(0.0),
            Some(Comparison::AtLeast) => (op.target - value).max(0.0),
            _ => value - op.target,
        },
        Kind::Constraint { lower_bound: lower }
        | Kind::WorstCase { lowest: lower, .. }
        | Kind::LogWorstCase {
            held_above: lower, ..
        } => {
            if lower {
                (op.target - value).max(0.0)
            } else {
                (value - op.target).max(0.0)
            }
        }
        Kind::Math(kind) => math_residual(kind, op.target, value),
        Kind::RangeTarget(_) | Kind::MeasuredCurve => value,
        Kind::PeakToPeak => (value - op.target).max(0.0),
        // A flatness row already carries its RMS deviation; a phase is missed the short way
        // round the circle.
        Kind::Phase(row) if row.flat => value,
        Kind::Phase(row) if row.quantity == PhaseQuantity::Phase => {
            normalize_degrees(value - op.target)
        }
        Kind::Ellipsometric(EllipsometricQuantity::Delta) => normalize_degrees(value - op.target),
        _ => value - op.target,
    }
}

/// Rows the merit leaves out, numerator and weight sum alike: a constant, whose value is
/// its own target, at any weight; and with `skip_constraints` the thickness rows.
fn skips_merit(op: &Operand, skip_constraints: bool) -> bool {
    matches!(op.kind, Kind::Constant)
        || (skip_constraints && op.kind.is_manufacturability(&op.type_code))
}

/// A row's miss over its unit scale, or none for a row the merit leaves out. It may be
/// non-finite, which the caller guards.
fn merit_diff(
    op: &Operand,
    value: f64,
    chroma: f64,
    skip_constraints: bool,
    scale: f64,
) -> Option<f64> {
    if skips_merit(op, skip_constraints) {
        return None;
    }
    let diff = operand_residual_at_chroma(op, value, chroma);
    Some(if scale != 1.0 { diff / scale } else { diff })
}

struct Sums {
    weighted_squares: f64,
    optical_weight: f64,
    constraint_weight: f64,
    rows: usize,
    non_finite: bool,
}

/// The weighted squared misses of the rows that count, and the two weight sums: the
/// optical rows' (the merit's normalization) and the thickness rows'. A row whose miss is
/// not a finite number stops the sum: dropping it would also drop its weight and report a
/// merit that looks better than the design.
fn accumulate(operands: &[Operand], evaluation: &Evaluation, skip_constraints: bool) -> Sums {
    let scales = residual_scales(operands);
    let mut sums = Sums {
        weighted_squares: 0.0,
        optical_weight: 0.0,
        constraint_weight: 0.0,
        rows: 0,
        non_finite: false,
    };
    for (i, op) in operands.iter().enumerate() {
        let Some(value) = evaluation.values[i].filter(|_| op.enabled) else {
            continue;
        };
        let chroma = evaluation.chromas[i].unwrap_or(0.0);
        let Some(diff) = merit_diff(op, value, chroma, skip_constraints, scales[i]) else {
            continue;
        };
        if !diff.is_finite() {
            sums.non_finite = true;
            return sums;
        }
        sums.weighted_squares += op.weight * diff * diff;
        if op.kind.is_manufacturability(&op.type_code) {
            sums.constraint_weight += op.weight;
        } else {
            sums.optical_weight += op.weight;
        }
        sums.rows += 1;
    }
    sums
}

fn has_invalid_contributing_weight(
    operands: &[Operand],
    evaluation: &Evaluation,
    skip_constraints: bool,
) -> bool {
    operands.iter().enumerate().any(|(i, op)| {
        op.enabled
            && evaluation.values[i].is_some()
            && !skips_merit(op, skip_constraints)
            && !op.has_valid_weight()
    })
}

/// The weight sum the merit is normalized by: the optical rows that were scored, or the
/// thickness rows when a merit has nothing else.
fn denominator(sums: &Sums) -> f64 {
    if sums.optical_weight > 0.0 {
        sums.optical_weight
    } else {
        sums.constraint_weight
    }
}

/// The normalization `W` of `MF = sqrt(SSR / W)`: the weights of the rows the merit scores.
/// The gradient of the merit divides by it. 0 where no row contributes.
pub fn weight_denominator(
    operands: &[Operand],
    evaluation: &Evaluation,
    skip_constraints: bool,
) -> f64 {
    denominator(&accumulate(operands, evaluation, skip_constraints))
}

/// The merit function of `operands` at `evaluation`. Infinite where a row could not be
/// scored, has a weight that is not a number of 0 or more, or misses by something that is
/// not a number: every accept test then rejects the design. 0 where no row contributes: an
/// empty list, every row disabled or a constraint skipped, or all the contributing rows
/// weighing 0.
///
/// With `skip_constraints` the thickness rows are left out: see [`calc_omf`].
pub fn calc_mf(operands: &[Operand], evaluation: &Evaluation, skip_constraints: bool) -> f64 {
    if evaluation.has_errors()
        || has_invalid_contributing_weight(operands, evaluation, skip_constraints)
    {
        return f64::INFINITY;
    }
    let sums = accumulate(operands, evaluation, skip_constraints);
    if sums.non_finite {
        return f64::INFINITY;
    }
    // A merit of thickness rows alone (a total thickness with no optical row to normalize
    // against) is normalized by their weight, so that it still scores its violations.
    let denom = denominator(&sums);
    if sums.rows > 0 && denom > 0.0 {
        (sums.weighted_squares / denom).sqrt()
    } else {
        0.0
    }
}

/// The optical merit function: the same root mean square as [`calc_mf`] without the
/// penalties of the thickness rows. Worst-case rows and math rows stay in it, because they
/// express optical performance.
pub fn calc_omf(operands: &[Operand], evaluation: &Evaluation) -> f64 {
    calc_mf(operands, evaluation, true)
}

/// Each row's share of the merit, as a fraction that sums to 1 over the rows that count:
/// its weighted squared miss over their sum. A row that puts nothing into the sum is none:
/// disabled, without a value, with a weight that is not valid, a constant, or a thickness
/// row skipped. A row on its target has 0. All of them are none where a row could not be
/// scored, or one's miss is not a number, since the merit is then infinite and there is no
/// total to share. Where every row is on its target all shares are 0.
pub fn contributions(
    operands: &[Operand],
    evaluation: &Evaluation,
    skip_constraints: bool,
) -> Vec<Option<f64>> {
    let none = vec![None; operands.len()];
    if evaluation.has_errors() {
        return none;
    }
    let scales = residual_scales(operands);
    let mut terms: Vec<Option<f64>> = vec![None; operands.len()];
    let mut total = 0.0;
    for (i, op) in operands.iter().enumerate() {
        let Some(value) = evaluation.values[i].filter(|_| op.enabled) else {
            continue;
        };
        if !op.has_valid_weight() {
            continue;
        }
        let chroma = evaluation.chromas[i].unwrap_or(0.0);
        let Some(diff) = merit_diff(op, value, chroma, skip_constraints, scales[i]) else {
            continue;
        };
        if !diff.is_finite() {
            return none;
        }
        let term = op.weight * diff * diff;
        terms[i] = Some(term);
        total += term;
    }
    if total.is_nan() || total <= 0.0 {
        return terms.into_iter().map(|t| t.map(|_| 0.0)).collect();
    }
    terms.into_iter().map(|t| t.map(|t| t / total)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn rows(values: serde_json::Value) -> Vec<Operand> {
        values
            .as_array()
            .unwrap()
            .iter()
            .map(Operand::from_value)
            .collect()
    }

    fn evaluation(values: &[Option<f64>]) -> Evaluation {
        Evaluation {
            values: values.to_vec(),
            errors: vec![None; values.len()],
            extremum_lambdas_nm: vec![None; values.len()],
            band_levels: vec![None; values.len()],
            sample_deviations: vec![None; values.len()],
            chromas: vec![None; values.len()],
        }
    }

    #[test]
    fn the_merit_is_the_weighted_rms_miss() {
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "target": 0.9, "weight": 1 },
            { "id": "b", "type": "RAV", "enabled": true, "target": 0.0, "weight": 3 }
        ]));
        let mf = calc_mf(&ops, &evaluation(&[Some(0.8), Some(0.1)]), false);
        let expected = ((1.0 * 0.1f64.powi(2) + 3.0 * 0.1f64.powi(2)) / 4.0).sqrt();
        assert!((mf - expected).abs() < 1e-15);
    }

    #[test]
    fn a_wavelength_row_is_scaled_by_500_nm() {
        let ops = rows(json!([
            { "id": "w", "type": "MXWT", "enabled": true, "target": 550, "weight": 1 }
        ]));
        let mf = calc_mf(&ops, &evaluation(&[Some(555.0)]), false);
        assert!((mf - 0.01).abs() < 1e-15);
    }

    #[test]
    fn a_satisfied_constraint_leaves_the_merit_equal_to_the_optical_merit() {
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "target": 0.9, "weight": 1 },
            { "id": "m", "type": "MNT", "enabled": true, "target": 10, "weight": 5 }
        ]));
        let met = evaluation(&[Some(0.8), Some(12.0)]);
        assert_eq!(calc_mf(&ops, &met, false), calc_omf(&ops, &met));
        // A violated one raises the merit and leaves the optical merit alone.
        let violated = evaluation(&[Some(0.8), Some(4.0)]);
        assert!(calc_mf(&ops, &violated, false) > calc_omf(&ops, &violated));
        assert_eq!(calc_omf(&ops, &violated), calc_omf(&ops, &met));
        // The constraint's weight is not in the denominator.
        let expected = ((0.1f64.powi(2) + 5.0 * 36.0) / 1.0).sqrt();
        assert!((calc_mf(&ops, &violated, false) - expected).abs() < 1e-12);
    }

    #[test]
    fn a_merit_of_thickness_rows_alone_is_normalized_by_their_weight() {
        let ops = rows(json!([
            { "id": "tt", "type": "TT", "enabled": true, "target": 100, "cmp": "le", "weight": 2 }
        ]));
        let mf = calc_mf(&ops, &evaluation(&[Some(130.0)]), false);
        assert!((mf - 30.0).abs() < 1e-12);
        assert_eq!(calc_mf(&ops, &evaluation(&[Some(90.0)]), false), 0.0);
        // Skipped, nothing is left to score.
        assert_eq!(calc_omf(&ops, &evaluation(&[Some(130.0)])), 0.0);
    }

    #[test]
    fn the_total_thickness_is_held_by_its_comparison() {
        let row = |cmp: &str| {
            Operand::from_value(
                &json!({ "type": "TT", "enabled": true, "target": 100, "cmp": cmp }),
            )
        };
        assert_eq!(operand_residual(&row("le"), 130.0), 30.0);
        assert_eq!(operand_residual(&row("le"), 70.0), 0.0);
        assert_eq!(operand_residual(&row("ge"), 70.0), 30.0);
        assert_eq!(operand_residual(&row("ge"), 130.0), 0.0);
        assert_eq!(operand_residual(&row("eq"), 70.0), -30.0);
        assert_eq!(
            operand_residual(
                &Operand::from_value(&json!({ "type": "TT", "target": 100 })),
                130.0
            ),
            30.0
        );
    }

    #[test]
    fn worst_cases_and_bounds_miss_on_one_side_only() {
        let row = |ty: &str| Operand::from_value(&json!({ "type": ty, "target": 0.5 }));
        let near = |a: f64, b: f64| (a - b).abs() < 1e-15;
        // A lowest value and a thinnest layer should reach their target.
        assert!(near(operand_residual(&row("TMN"), 0.4), 0.1));
        assert_eq!(operand_residual(&row("TMN"), 0.6), 0.0);
        assert!(near(operand_residual(&row("MNT"), 0.4), 0.1));
        // A highest value and a thickest layer should stay under it.
        assert!(near(operand_residual(&row("RMX"), 0.6), 0.1));
        assert_eq!(operand_residual(&row("RMX"), 0.4), 0.0);
        assert!(near(operand_residual(&row("MXT"), 0.6), 0.1));
        assert_eq!(operand_residual(&row("MXT"), 0.4), 0.0);
    }

    #[test]
    fn math_rows_miss_by_their_kind() {
        let miss = |ty: &str, value: f64| {
            operand_residual(
                &Operand::from_value(&json!({ "type": ty, "target": 0.9 })),
                value,
            )
        };
        assert!((miss("OPGT", 0.8) - 0.1).abs() < 1e-15);
        assert_eq!(miss("OPGT", 0.95), 0.0);
        assert!((miss("OPLT", 0.95) - 0.05).abs() < 1e-15);
        assert_eq!(miss("OPLT", 0.8), 0.0);
        assert!((miss("OPVA", 0.8) + 0.1).abs() < 1e-15);
        assert!((miss("ABGT", 0.8) - 0.1).abs() < 1e-15);
        assert!(miss("DIFF", f64::NAN).is_nan());
        assert!(miss("OPGT", f64::INFINITY).is_nan());
    }

    #[test]
    fn a_math_row_takes_the_scale_of_the_rows_it_reads() {
        let ops = rows(json!([
            { "id": "w", "type": "MXWT", "enabled": true },
            { "id": "t", "type": "TAV", "enabled": true },
            { "id": "c", "type": "CONS", "enabled": true, "target": 2 },
            { "id": "g", "type": "OPGT", "enabled": true, "refId": "w" },
            { "id": "ww", "type": "SUMM", "enabled": true, "refId1": "w", "refId2": "w" },
            { "id": "wt", "type": "SUMM", "enabled": true, "refId1": "w", "refId2": "t" },
            { "id": "wc", "type": "SUMM", "enabled": true, "refId1": "w", "refId2": "c" },
            { "id": "cc", "type": "SUMM", "enabled": true, "refId1": "c", "refId2": "c" },
            { "id": "pw", "type": "PROD", "enabled": true, "refId1": "w", "refId2": "w" },
            { "id": "pc", "type": "PROD", "enabled": true, "refId1": "w", "refId2": "c" },
            { "id": "chain", "type": "ABSO", "enabled": true, "refId": "g" },
            { "id": "loop", "type": "OPVA", "enabled": true, "refId": "loop" },
            { "id": "gone", "type": "OPVA", "enabled": true, "refId": "nothing" }
        ]));
        let scales = residual_scales(&ops);
        assert_eq!(scales[..3], [500.0, 1.0, 1.0]);
        assert_eq!(scales[3], 500.0);
        // Two rows on one scale keep it; two scales share none.
        assert_eq!(scales[4], 500.0);
        assert_eq!(scales[5], 1.0);
        // A constant has no unit: the other row's scale stays, and constants alone give 1.
        assert_eq!(scales[6], 500.0);
        assert_eq!(scales[7], 1.0);
        // A product takes the product, a constant's scale being left out of it.
        assert_eq!(scales[8], 250_000.0);
        assert_eq!(scales[9], 500.0);
        assert_eq!(scales[10], 500.0);
        assert_eq!(scales[11], 1.0);
        assert_eq!(scales[12], 1.0);
    }

    #[test]
    fn a_row_that_could_not_be_scored_makes_the_merit_infinite_and_hides_the_shares() {
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "target": 0.9, "weight": 1 },
            { "id": "b", "type": "RAV", "enabled": true, "target": 0.0, "weight": 1 }
        ]));
        let mut broken = evaluation(&[Some(0.8), None]);
        broken.errors[1] = Some(crate::RowError::NotFinite);
        assert_eq!(calc_mf(&ops, &broken, false), f64::INFINITY);
        assert_eq!(contributions(&ops, &broken, false), [None, None]);
    }

    #[test]
    fn a_weight_that_is_not_valid_makes_the_merit_infinite_only_where_the_row_counts() {
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "target": 0.9, "weight": -1 },
            { "id": "c", "type": "CONS", "enabled": true, "target": 1, "weight": -1 },
            { "id": "d", "type": "TAV", "enabled": false, "target": 0.9, "weight": -1 }
        ]));
        let counted = evaluation(&[Some(0.8), Some(1.0), None]);
        assert_eq!(calc_mf(&ops, &counted, false), f64::INFINITY);
        let ops = rows(json!([
            { "id": "c", "type": "CONS", "enabled": true, "target": 1, "weight": -1 },
            { "id": "a", "type": "TAV", "enabled": true, "target": 0.9, "weight": 1 }
        ]));
        assert!(calc_mf(&ops, &evaluation(&[Some(1.0), Some(0.8)]), false).is_finite());
    }

    #[test]
    fn nothing_to_score_is_a_merit_of_zero_and_a_row_off_its_target_gets_its_share() {
        assert_eq!(calc_mf(&[], &evaluation(&[]), false), 0.0);
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "target": 0.9, "weight": 1 },
            { "id": "b", "type": "RAV", "enabled": true, "target": 0.0, "weight": 1 },
            { "id": "c", "type": "CONS", "enabled": true, "target": 1, "weight": 1 },
            { "id": "d", "type": "TAV", "enabled": false, "target": 0.9, "weight": 1 }
        ]));
        let shares = contributions(
            &ops,
            &evaluation(&[Some(0.8), Some(0.3), Some(1.0), None]),
            false,
        );
        assert!((shares[0].unwrap() - 0.01 / 0.10).abs() < 1e-12);
        assert!((shares[1].unwrap() - 0.09 / 0.10).abs() < 1e-12);
        assert_eq!((shares[2], shares[3]), (None, None));
        // Every row on its target: nothing holds the merit up, every share is 0.
        let on_target = contributions(
            &ops,
            &evaluation(&[Some(0.9), Some(0.0), Some(1.0), None]),
            false,
        );
        assert_eq!(on_target, [Some(0.0), Some(0.0), None, None]);
    }
}
