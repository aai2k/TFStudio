//! Small dense least squares: fits with a handful of parameters and a few hundred residuals,
//! dispersion models against a table and film constants against a measured spectrum.
//!
//! Every linear solve is the Householder QR of the column-scaled matrix, never the normal
//! equations (G. H. Golub and C. F. Van Loan, Matrix Computations, 3rd ed., Algorithm 5.2.1
//! and Section 5.3). The parameters of one fit come in unrelated units (an index beside a
//! thickness in nm, a Cauchy term in um^4), so `J^T J` can hold entries twenty orders of
//! magnitude apart and squares the condition number of `J`.
//!
//! The Levenberg-Marquardt step follows Marquardt, J. Soc. Indust. Appl. Math. 11, 431 (1963):
//! the damping scales each diagonal entry of `J^T J`, so a parameter's step follows its own
//! curvature.

use crate::numeric::{max, min, not_above};
use serde::Serialize;

/// The least-squares solution of `A x = b`, with `s^2 (A^T A)^-1` where there are more rows
/// than columns to estimate `s^2 = SSR / (m - p)` from.
pub(crate) struct QrSolution {
    pub solution: Vec<f64>,
    pub covariance: Option<Vec<Vec<f64>>>,
}

/// min `|A x - b|` for the `m x p` matrix `rows`, `m >= p`. None when there are fewer rows than
/// columns, an entry is not finite, or the columns are dependent to within rounding.
///
/// Each column is divided by its norm before the factorization, which leaves the solution
/// unchanged but puts parameters of different units on one footing for the rank test.
pub(crate) fn solve_qr(matrix: &[Vec<f64>], rhs: &[f64]) -> Option<QrSolution> {
    let rows = rhs.len();
    let columns = matrix.first().map_or(0, Vec::len);
    if columns == 0 || rows < columns || matrix.len() != rows {
        return None;
    }
    let (mut columns_of, norms) = scaled_columns(matrix, rows, columns)?;
    let mut b = rhs.to_vec();
    if !b.iter().all(|value| value.is_finite()) {
        return None;
    }
    let diagonal = triangularize(&mut columns_of, &mut b, rows);
    if !full_rank(&diagonal, rows) {
        return None;
    }
    let r = |i: usize, j: usize| {
        if i == j {
            diagonal[i]
        } else {
            columns_of[j][i]
        }
    };
    let scaled = back_substitute(&r, &b, columns);
    let mut residual_sum_of_squares = 0.0;
    for value in &b[columns..rows] {
        residual_sum_of_squares += value * value;
    }
    let degrees_of_freedom = rows - columns;
    Some(QrSolution {
        solution: scaled
            .iter()
            .zip(&norms)
            .map(|(value, norm)| value / norm)
            .collect(),
        covariance: (degrees_of_freedom > 0).then(|| {
            covariance_from_r(
                &r,
                columns,
                &norms,
                residual_sum_of_squares / degrees_of_freedom as f64,
            )
        }),
    })
}

fn euclidean_norm(values: &[f64], start: usize) -> f64 {
    let mut sum = 0.0;
    for value in &values[start..] {
        sum += value * value;
    }
    sum.sqrt()
}

/// The columns as unit vectors with the norms they were divided by; none for a column that is
/// zero or not finite.
fn scaled_columns(
    matrix: &[Vec<f64>],
    rows: usize,
    columns: usize,
) -> Option<(Vec<Vec<f64>>, Vec<f64>)> {
    let mut columns_of = Vec::with_capacity(columns);
    let mut norms = Vec::with_capacity(columns);
    for j in 0..columns {
        let mut column: Vec<f64> = (0..rows)
            .map(|i| matrix[i].get(j).copied().unwrap_or(f64::NAN))
            .collect();
        let norm = euclidean_norm(&column, 0);
        if not_above(norm, 0.0) || !norm.is_finite() {
            return None;
        }
        for value in &mut column {
            *value /= norm;
        }
        columns_of.push(column);
        norms.push(norm);
    }
    Some((columns_of, norms))
}

/// Householder triangularization in place: column k is reflected onto a multiple of the k-th
/// unit vector, and the same reflection is applied to the later columns and to `b`, which ends
/// as `Q^T b`. Above the diagonal the columns hold R; its diagonal is returned. The reflector
/// is `u = x - alpha e1` with `alpha = -sign(x0) |x|`, formed without cancellation.
fn triangularize(columns_of: &mut [Vec<f64>], b: &mut [f64], rows: usize) -> Vec<f64> {
    let mut diagonal = vec![0.0; columns_of.len()];
    for k in 0..columns_of.len() {
        let (before, after) = columns_of.split_at_mut(k + 1);
        let v = &mut before[k];
        let length = euclidean_norm(v, k);
        let pivot = v[k];
        let alpha = if pivot > 0.0 { -length } else { length };
        diagonal[k] = alpha;
        if length == 0.0 {
            continue;
        }
        v[k] = pivot - alpha;
        let beta = 1.0 / (length * (length + pivot.abs()));
        let reflect = |target: &mut [f64]| {
            let mut dot = 0.0;
            for i in k..rows {
                dot += v[i] * target[i];
            }
            let factor = dot * beta;
            for i in k..rows {
                target[i] -= factor * v[i];
            }
        };
        for column in after.iter_mut() {
            reflect(column);
        }
        reflect(b);
    }
    diagonal
}

/// Whether every column adds a direction the ones before it do not span: with unit columns
/// `|R_kk|` is the distance of column k from that span, unresolved below `max(m, p) eps`.
fn full_rank(diagonal: &[f64], rows: usize) -> bool {
    let tolerance = rows.max(diagonal.len()) as f64 * f64::EPSILON;
    diagonal.iter().all(|value| value.abs() > tolerance)
}

fn back_substitute(r: &dyn Fn(usize, usize) -> f64, b: &[f64], columns: usize) -> Vec<f64> {
    let mut solution = vec![0.0; columns];
    for i in (0..columns).rev() {
        let mut sum = b[i];
        for (j, value) in solution.iter().enumerate().skip(i + 1) {
            sum -= r(i, j) * value;
        }
        solution[i] = sum / r(i, i);
    }
    solution
}

/// `s^2 (A^T A)^-1` from R without forming `A^T A`: with `A = A_s D`, D the column norms,
/// `(A^T A)^-1 = D^-1 R^-1 R^-T D^-1`, R^-1 found a column at a time by back substitution.
fn covariance_from_r(
    r: &dyn Fn(usize, usize) -> f64,
    columns: usize,
    norms: &[f64],
    variance: f64,
) -> Vec<Vec<f64>> {
    let mut inverse = vec![vec![0.0; columns]; columns];
    for column in 0..columns {
        for i in (0..=column).rev() {
            let mut sum = if i == column { 1.0 } else { 0.0 };
            for (j, row) in inverse.iter().enumerate().take(column + 1).skip(i + 1) {
                sum -= r(i, j) * row[column];
            }
            inverse[i][column] = sum / r(i, i);
        }
    }
    (0..columns)
        .map(|i| {
            (0..columns)
                .map(|j| {
                    let mut sum = 0.0;
                    for k in i.max(j)..columns {
                        sum += inverse[i][k] * inverse[j][k];
                    }
                    variance * sum / (norms[i] * norms[j])
                })
                .collect()
        })
        .collect()
}

pub(crate) fn sum_squares(values: &[f64]) -> f64 {
    values.iter().fold(0.0, |sum, value| sum + value * value)
}

/// A residual vector as a function of the parameters.
pub(crate) type ResidualFn<'a> = &'a dyn Fn(&[f64]) -> Vec<f64>;
/// The Jacobian at the parameters, given the residual there.
pub(crate) type JacobianFn<'a> = &'a dyn Fn(&[f64], &[f64]) -> Vec<Vec<f64>>;

/// Forward-difference Jacobian of the residual vector. The step is relative to the parameter,
/// floored at 1, so a parameter near zero still gets a step the residual can resolve.
pub(crate) fn residual_jacobian(
    parameters: &[f64],
    residual_at: ResidualFn,
    residual: &[f64],
) -> Vec<Vec<f64>> {
    let mut jacobian = vec![vec![0.0; parameters.len()]; residual.len()];
    for parameter in 0..parameters.len() {
        let delta = 1e-6 * max(1.0, parameters[parameter].abs());
        let mut shifted = parameters.to_vec();
        shifted[parameter] += delta;
        let next = residual_at(&shifted);
        for (row, base) in residual.iter().enumerate() {
            jacobian[row][parameter] = (next.get(row).copied().unwrap_or(f64::NAN) - base) / delta;
        }
    }
    jacobian
}

/// The damped step, the least-squares solution of `[J; sqrt(lambda) D] dx = [-r; 0]` with
/// `D = diag(|J_i|)`. A parameter the residual does not depend on gets a unit damping row and
/// so no step. None when the system cannot be solved.
fn damped_step(jacobian: &[Vec<f64>], residual: &[f64], damping: f64) -> Option<Vec<f64>> {
    let parameter_count = jacobian.first().map_or(0, Vec::len);
    let mut rows: Vec<Vec<f64>> = jacobian.to_vec();
    let mut rhs: Vec<f64> = residual.iter().map(|value| -value).collect();
    for i in 0..parameter_count {
        let mut norm2 = 0.0;
        for row in jacobian {
            norm2 += row[i] * row[i];
        }
        let mut damping_row = vec![0.0; parameter_count];
        damping_row[i] = if norm2 > 0.0 {
            (damping * norm2).sqrt()
        } else {
            1.0
        };
        rows.push(damping_row);
        rhs.push(0.0);
    }
    solve_qr(&rows, &rhs).map(|solved| solved.solution)
}

/// The largest damping a step is tried at; past it the step is shorter than the residual can
/// resolve.
const MAX_DAMPING: f64 = 1e12;

/// Levenberg-Marquardt from `initial` for at most `iterations` steps tried. The Jacobian is
/// rebuilt only after an accepted step, since a rejected one leaves the parameters where they
/// were; `jacobian_at` supplies it where the caller has a cheaper way than forward differences.
/// A step rejected at the largest damping is a fixed point, so the loop ends there.
pub(crate) fn levenberg_marquardt(
    initial: &[f64],
    residual_at: ResidualFn,
    iterations: usize,
    jacobian_at: Option<JacobianFn>,
) -> Vec<f64> {
    let mut parameters = initial.to_vec();
    let mut residual = residual_at(&parameters);
    let mut cost = sum_squares(&residual);
    let mut damping = 1e-6;
    let mut jacobian: Option<Vec<Vec<f64>>> = None;
    for _ in 0..iterations {
        let current = jacobian.get_or_insert_with(|| match jacobian_at {
            Some(at) => at(&parameters, &residual),
            None => residual_jacobian(&parameters, residual_at, &residual),
        });
        let Some(step) = damped_step(current, &residual, damping) else {
            break;
        };
        let candidate: Vec<f64> = parameters
            .iter()
            .zip(&step)
            .map(|(value, delta)| value + delta)
            .collect();
        let candidate_residual = residual_at(&candidate);
        let candidate_cost = sum_squares(&candidate_residual);
        if candidate_cost < cost {
            parameters = candidate;
            residual = candidate_residual;
            jacobian = None;
            if (cost - candidate_cost).abs() <= 1e-14 * max(1.0, cost) {
                break;
            }
            cost = candidate_cost;
            damping = max(1e-12, damping / 3.0);
        } else {
            if damping >= MAX_DAMPING {
                break;
            }
            damping = min(MAX_DAMPING, damping * 10.0);
        }
    }
    parameters
}

/// How well each parameter of a fit is determined, and which pair is least separable.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spread {
    pub standard_errors: Vec<f64>,
    pub correlation: Vec<Vec<f64>>,
    pub max_correlation: f64,
    pub max_correlation_pair: [usize; 2],
    pub degrees_of_freedom: usize,
    /// The name of each parameter, in order.
    pub labels: Vec<String>,
}

/// The spread of the parameters of a solution: the covariance `s^2 (J^T J)^-1` with
/// `s^2 = SSR / (m - p)`, the linearisation about the solution (Bard, Nonlinear Parameter
/// Estimation, ch. 7), from the QR of the forward-difference Jacobian. Thickness and index
/// enter a spectrum almost only as n d, and with too few fringes to separate them both come
/// back with a large spread and a correlation near 1. None when there are no more residuals
/// than parameters or the parameters are not identifiable.
pub(crate) fn parameter_spread(
    parameters: &[f64],
    residual_at: ResidualFn,
    labels: Vec<String>,
) -> Option<Spread> {
    let residual = residual_at(parameters);
    if residual.len() <= parameters.len() {
        return None;
    }
    let degrees_of_freedom = residual.len() - parameters.len();
    let jacobian = residual_jacobian(parameters, residual_at, &residual);
    let covariance = solve_qr(&jacobian, &residual)?.covariance?;
    let standard_errors = (0..covariance.len())
        .map(|i| max(0.0, covariance[i][i]).sqrt())
        .collect();
    let mut max_correlation = 0.0;
    let mut max_correlation_pair = [0, 0];
    let correlation = (0..covariance.len())
        .map(|i| {
            (0..covariance.len())
                .map(|j| {
                    let scale = (max(0.0, covariance[i][i]) * max(0.0, covariance[j][j])).sqrt();
                    let rho = if scale > 0.0 {
                        covariance[i][j] / scale
                    } else {
                        0.0
                    };
                    if i != j && rho.abs() > max_correlation {
                        max_correlation = rho.abs();
                        max_correlation_pair = [i, j];
                    }
                    rho
                })
                .collect()
        })
        .collect();
    Some(Spread {
        standard_errors,
        correlation,
        max_correlation,
        max_correlation_pair,
        degrees_of_freedom,
        labels,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_straight_line_is_solved_with_its_covariance() {
        // y = 1 + 2 x moved by +-0.1 at alternate points.
        let xs = [0.0, 1.0, 2.0, 3.0];
        let ys = [1.1, 2.9, 5.1, 6.9];
        let matrix: Vec<Vec<f64>> = xs.iter().map(|x| vec![1.0, *x]).collect();
        let solved = solve_qr(&matrix, &ys).unwrap();
        // The normal equations: [4 6; 6 14] x = [16, 33.8], x = (1.06, 1.96).
        assert!(
            (solved.solution[0] - 1.06).abs() < 1e-12,
            "{:?}",
            solved.solution
        );
        assert!((solved.solution[1] - 1.96).abs() < 1e-12);
        assert!(solved.covariance.is_some());
    }

    #[test]
    fn dependent_columns_and_too_few_rows_have_no_solution() {
        let matrix = vec![vec![1.0, 2.0], vec![2.0, 4.0], vec![3.0, 6.0]];
        assert!(solve_qr(&matrix, &[1.0, 2.0, 3.0]).is_none());
        assert!(solve_qr(&[vec![1.0, 2.0]], &[1.0]).is_none());
    }

    #[test]
    fn marquardt_finds_the_minimum_of_a_curved_residual() {
        let data = [
            (0.0, 2.0),
            (1.0, 2.0 * 0.5_f64.exp()),
            (2.0, 2.0 * 1.0_f64.exp()),
        ];
        let residual = |p: &[f64]| -> Vec<f64> {
            data.iter()
                .map(|(x, y)| p[0] * (p[1] * x).exp() - y)
                .collect()
        };
        let solution = levenberg_marquardt(&[1.0, 0.1], &residual, 200, None);
        assert!((solution[0] - 2.0).abs() < 1e-8, "{solution:?}");
        assert!((solution[1] - 0.5).abs() < 1e-8);
    }
}
