//! The system of a Newton step: the gradient of the sum of squared residuals and its Hessian.
//!
//! With residuals `r` and Jacobian `J`, minimizing the merit is minimizing `SSR = sum r_p^2`,
//! whose gradient is `2 J^T r` and whose Hessian is `2 (J^T J + S)` with
//! `S = sum_p r_p d^2 r_p / (dd_a dd_b)`; the factor 2 cancels in a Newton step. Gauss-Newton
//! keeps `J^T J` and drops `S`, which goes to zero as the residuals do. The full Newton Hessian
//! adds `S`, from the analytic second derivatives of R, T and A (Tikhonov, Tikhonravov and
//! Trubetskov, Comput. Math. Math. Phys. 33, 1339 (1993)); it restores quadratic convergence near
//! a minimum with a residual left.
//!
//! `S` is assembled only where it is worked out: a merit that scores one coating (not the whole
//! part), on rows read at one wavelength, over a band, with a weighting or as a range target, and
//! rows of thickness limits and worst cases, whose curvature is zero here (a worst case is
//! the envelope of the spectrum over the band, whose curvature the value at a fixed wavelength
//! misstates). Any other row, or a row whose unit scale is not 1 (its curvature would not be
//! divided by the scale), makes the system Gauss-Newton.

use crate::context::Context;
use crate::error::MeritError;
use crate::evaluate::{Evaluation, evaluate_in};
use crate::jacobian::{Differences, fd_jacobian, jacobian};
use crate::merit::operand_residual_scale;
use crate::operand::{Kind, Operand};
use crate::residual::{residual_counts, residuals};
use crate::sampling::{band_quadrature_weights, operand_sample_lambdas};
use crate::weighting::Weighting;

/// Which Hessian a system holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HessianModel {
    /// `J^T J + S`, the exact Hessian of half the sum of squares.
    Newton,
    /// `J^T J`.
    GaussNewton,
}

/// The gradient `J^T r` of half the sum of squares and its Hessian, over the free variables.
#[derive(Clone, Debug)]
pub struct NewtonSystem {
    /// Symmetric, one row per free variable.
    pub hessian: Vec<Vec<f64>>,
    pub gradient: Vec<f64>,
    pub model: HessianModel,
}

/// Whether the exact Hessian can be assembled for `operands` on `context`: the merit scores one
/// coating, in a design with no cone, and every enabled row has second derivatives (or none to
/// add) and a unit scale of 1.
pub fn full_newton_supported(context: &Context, operands: &[Operand]) -> bool {
    let one_coating = matches!(context.surface_mode(), "front_only" | "back_only");
    if !one_coating || context.is_full_system() || context.cone_active() {
        return false;
    }
    operands.iter().all(|op| {
        !op.enabled
            || (!matches!(
                op.kind,
                Kind::Math(_)
                    | Kind::ArgWave { .. }
                    | Kind::Ellipsometric(_)
                    | Kind::FieldPeak
                    | Kind::Color(_)
                    | Kind::MeasuredCurve
                    | Kind::PeakToPeak
                    | Kind::NotEvaluatedYet
            ) && operand_residual_scale(op) == 1.0)
    })
}

/// The system at the thicknesses `context` holds, over the free variables `free`. The
/// Jacobian is the analytic one, or central differences where it declines a row.
pub fn newton_system(
    context: &Context,
    operands: &[Operand],
    free: &[usize],
    differences: &Differences,
) -> Result<NewtonSystem, MeritError> {
    let evaluation = evaluate_in(context, operands);
    let r = residuals(operands, &evaluation)?;
    let m = r.len();
    let analytic = jacobian(context, operands, &evaluation, free)?.filter(|j| j.len() == m);
    let curved = analytic.is_some() && full_newton_supported(context, operands);
    let j = match analytic {
        Some(j) => j,
        None => fd_jacobian(context, operands, free, m, differences)?,
    };
    let n = free.len();
    let mut hessian = vec![vec![0.0; n]; n];
    let mut gradient = vec![0.0; n];
    for (row, &residual) in j.iter().zip(&r) {
        for a in 0..n {
            gradient[a] += row[a] * residual;
            for b in a..n {
                hessian[a][b] += row[a] * row[b];
            }
        }
    }
    if curved {
        add_curvature(&mut hessian, context, operands, &evaluation, &r, free)?;
    }
    for a in 0..n {
        for b in 0..a {
            hessian[a][b] = hessian[b][a];
        }
    }
    Ok(NewtonSystem {
        hessian,
        gradient,
        model: if curved {
            HessianModel::Newton
        } else {
            HessianModel::GaussNewton
        },
    })
}

/// `H += coefficient * second`, over the upper triangle.
fn add_scaled(hessian: &mut [Vec<f64>], coefficient: f64, second: &[Vec<f64>]) {
    if coefficient == 0.0 {
        return;
    }
    for (a, row) in hessian.iter_mut().enumerate() {
        for (b, entry) in row.iter_mut().enumerate().skip(a) {
            *entry += coefficient * second[a][b];
        }
    }
}

/// The second derivatives of one point over the free variables, upper triangle.
fn over_free(second: &[f64], n_all: usize, free: &[usize]) -> Vec<Vec<f64>> {
    free.iter()
        .map(|&p| free.iter().map(|&q| second[p * n_all + q]).collect())
        .collect()
}

/// Adds `S` to the upper triangle of `hessian`, row by row in the order of the residuals.
fn add_curvature(
    hessian: &mut [Vec<f64>],
    context: &Context,
    operands: &[Operand],
    evaluation: &Evaluation,
    r: &[f64],
    free: &[usize],
) -> Result<(), MeritError> {
    let n_all = context.thicknesses_nm().len();
    let counts = residual_counts(operands, evaluation);
    let mut at = 0;
    for (i, op) in operands.iter().enumerate() {
        let first = at;
        at += counts[i];
        if counts[i] == 0 {
            continue;
        }
        let Some((channel, pol)) = op.reads() else {
            continue;
        };
        let rows_error = |source| MeritError::Row {
            row: i + 1,
            type_code: op.type_code.clone(),
            source,
        };
        let second_at = |lambda: f64| {
            context
                .point_second(lambda, op.aoi_deg, pol, channel)
                .map(|point| over_free(&point.second, n_all, free))
                .map_err(rows_error)
        };
        let sqrt_weight = op.weight.sqrt();
        match op.kind {
            Kind::Point { .. } => {
                let second = second_at(op.lambda_start)?;
                add_scaled(hessian, r[first] * sqrt_weight, &second);
            }
            Kind::RangeTarget(_) => {
                let lambdas = operand_sample_lambdas(op);
                let q = band_quadrature_weights(lambdas.len());
                context.workers.try_for_each(
                    lambdas.len(),
                    |s| second_at(lambdas[s]),
                    |s, second| {
                        add_scaled(hessian, r[first + s] * (op.weight * q[s]).sqrt(), &second);
                    },
                )?;
            }
            Kind::BandAverage(_) => {
                let lambdas = operand_sample_lambdas(op);
                let weights = band_quadrature_weights(lambdas.len());
                let sum = sum_second(
                    &context.workers,
                    hessian.len(),
                    &lambdas,
                    &weights,
                    &second_at,
                )?;
                add_scaled(hessian, r[first] * sqrt_weight, &sum);
            }
            Kind::Integral(_) => {
                let lambdas = operand_sample_lambdas(op);
                let q = band_quadrature_weights(lambdas.len());
                let weighting = Weighting::of(op.source.as_ref(), op.detector.as_ref());
                let mut weights: Vec<f64> = lambdas
                    .iter()
                    .zip(&q)
                    .map(|(&lambda, &q)| weighting.weight(q, lambda))
                    .collect();
                let total: f64 = weights.iter().sum();
                if total <= 1e-30 {
                    continue;
                }
                let inverse = 1.0 / total;
                for w in &mut weights {
                    *w *= inverse;
                }
                let sum = sum_second(
                    &context.workers,
                    hessian.len(),
                    &lambdas,
                    &weights,
                    &second_at,
                )?;
                add_scaled(hessian, r[first] * sqrt_weight, &sum);
            }
            // The thickness limits are piecewise linear in the thicknesses, the total thickness
            // is linear, a worst case has no curvature here, and a constant has none.
            _ => {}
        }
    }
    Ok(())
}

/// The weighted sum of second derivatives, skipping samples of zero weight.
fn sum_second(
    workers: &crate::Workers,
    n: usize,
    lambdas: &[f64],
    weights: &[f64],
    second_at: &(impl Fn(f64) -> Result<Vec<Vec<f64>>, MeritError> + Sync),
) -> Result<Vec<Vec<f64>>, MeritError> {
    let mut sum = vec![vec![0.0; n]; n];
    workers.try_for_each(
        lambdas.len(),
        |s| {
            if weights[s].is_nan() || weights[s] <= 0.0 {
                Ok(None)
            } else {
                second_at(lambdas[s]).map(Some)
            }
        },
        |s, second| {
            if let Some(second) = second {
                add_scaled(&mut sum, weights[s], &second);
            }
        },
    )?;
    Ok(sum)
}
