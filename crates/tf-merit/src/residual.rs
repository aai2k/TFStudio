//! The least-squares residuals of a merit function: the numbers whose squares add up to the
//! merit.
//!
//! Most rows give one residual, `sqrt(w) r / sigma`, with `r` the row's miss against its target
//! and `sigma` its unit scale. A range target gives one residual per sample,
//! `sqrt(w q_s) dev_s` with `q_s` the trapezoid weights of its grid: their squares sum to
//! `w sum q_s dev_s^2`, exactly the row's contribution to the merit, but each sample keeps its
//! own Jacobian row, where one RMS residual would add a rank-one block to `J^T J` and the
//! Levenberg-Marquardt step would see only its gradient direction.

use crate::error::MeritError;
use crate::evaluate::Evaluation;
use crate::merit::{operand_residual_at_chroma, residual_scales};
use crate::operand::{Kind, Operand};
use crate::sampling::band_quadrature_weights;

/// A residual that is not a number would poison the solve, and the residual vector keeps a
/// fixed length aligned row for row with the Jacobian, so a finite 0 stands in. A design that
/// has such a row is still rejected by the accept test, since its merit is infinite.
pub(crate) fn finite_or_zero(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}

/// The residuals of one enabled row that has a value: `value` is its value, `deviations` its
/// deviations from the target line (read for a range target only), `sigma` its unit scale and
/// `chroma` the chroma a hue row of colour read beside its hue.
pub fn operand_residual_rows(
    op: &Operand,
    value: f64,
    deviations: &[f64],
    sigma: f64,
    chroma: f64,
) -> Vec<f64> {
    if matches!(op.kind, Kind::RangeTarget(_)) {
        let q = band_quadrature_weights(deviations.len());
        return deviations
            .iter()
            .zip(&q)
            .map(|(dev, q)| finite_or_zero((op.weight * q).sqrt() * dev))
            .collect();
    }
    if op.kind == Kind::MeasuredCurve {
        let scale = (op.weight / deviations.len() as f64).sqrt() / sigma;
        return deviations
            .iter()
            .map(|dev| finite_or_zero(scale * dev))
            .collect();
    }
    vec![finite_or_zero(
        op.weight.sqrt() * operand_residual_at_chroma(op, value, chroma) / sigma,
    )]
}

/// The residual vector of `operands` at `evaluation`: the rows of the enabled rows that have a
/// value, in the order of the list. Evaluation stops on the first row error.
pub fn residuals(operands: &[Operand], evaluation: &Evaluation) -> Result<Vec<f64>, MeritError> {
    if let Some(row) = evaluation.errors.iter().position(Option::is_some) {
        return Err(MeritError::Row {
            row: row + 1,
            type_code: operands[row].type_code.clone(),
            source: evaluation.errors[row].clone().expect("an error"),
        });
    }
    let scales = residual_scales(operands);
    let mut out = Vec::new();
    for (i, op) in operands.iter().enumerate() {
        let Some(value) = evaluation.values[i].filter(|_| op.enabled) else {
            continue;
        };
        let deviations = evaluation.sample_deviations[i].as_deref().unwrap_or(&[]);
        let chroma = evaluation.chromas[i].unwrap_or(0.0);
        out.extend(operand_residual_rows(
            op, value, deviations, scales[i], chroma,
        ));
    }
    Ok(out)
}

/// How many residuals each row gives, 0 for a row with no value: the number of rows its
/// Jacobian has.
pub fn residual_counts(operands: &[Operand], evaluation: &Evaluation) -> Vec<usize> {
    operands
        .iter()
        .enumerate()
        .map(
            |(i, op)| match evaluation.values[i].filter(|_| op.enabled) {
                None => 0,
                Some(_) if matches!(op.kind, Kind::RangeTarget(_) | Kind::MeasuredCurve) => {
                    evaluation.sample_deviations[i].as_ref().map_or(0, Vec::len)
                }
                Some(_) => 1,
            },
        )
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Context, evaluate_in};
    use serde_json::json;
    use tf_design::{Design, Layer};

    fn rows(values: serde_json::Value) -> Vec<Operand> {
        values
            .as_array()
            .unwrap()
            .iter()
            .map(Operand::from_value)
            .collect()
    }

    fn design() -> Design {
        let mut design = Design::new("d");
        design.front_layers = vec![
            Layer::new("builtin:TiO2", 50.0),
            Layer::new("builtin:SiO2", 90.0),
        ];
        design
    }

    #[test]
    fn the_squares_of_the_residuals_add_up_to_the_weighted_misses() {
        let ops = rows(json!([
            { "id": "a", "type": "RAV", "enabled": true, "lambdaStart": 500, "lambdaEnd": 600,
              "aoi": 0, "pol": "avg", "target": 0, "weight": 4 },
            { "id": "g", "type": "RGT", "enabled": true, "lambdaStart": 500, "lambdaEnd": 600,
              "aoi": 0, "pol": "avg", "target": 0.05, "weight": 9, "rampPoints": 5 },
            { "id": "c", "type": "CONS", "enabled": true, "target": 3 },
            { "id": "off", "type": "RAV", "enabled": false },
            { "id": "t", "type": "TT", "enabled": true, "target": 100, "cmp": "le", "weight": 1 }
        ]));
        let evaluation = evaluate_in(&Context::new(&design()).unwrap(), &ops);
        let r = residuals(&ops, &evaluation).unwrap();
        // One for the average, five for the range target, one for the constant, one for the
        // thickness; the disabled row gives none.
        assert_eq!(r.len(), 1 + 5 + 1 + 1);
        assert_eq!(residual_counts(&ops, &evaluation), [1, 5, 1, 0, 1]);
        let average = evaluation.values[0].unwrap();
        assert!((r[0] - 2.0 * average).abs() < 1e-15);
        let rms = evaluation.values[1].unwrap();
        let squares: f64 = r[1..6].iter().map(|x| x * x).sum();
        assert!((squares - 9.0 * rms * rms).abs() < 1e-14);
        assert_eq!(r[6], 0.0);
        assert!((r[7] - (140.0_f64 - 100.0)).abs() < 1e-12);
    }

    #[test]
    fn a_row_with_an_error_stops_the_vector_and_names_itself() {
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "lambdaStart": 500, "lambdaEnd": 600,
              "aoi": 0, "pol": "avg", "target": 1, "weight": 1 },
            { "id": "x", "type": "QQQ", "enabled": true }
        ]));
        let evaluation = evaluate_in(&Context::new(&design()).unwrap(), &ops);
        let error = residuals(&ops, &evaluation).unwrap_err().to_string();
        assert!(error.starts_with("row 2 QQQ:"), "{error}");
    }
}
