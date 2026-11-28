//! Damped least squares by Householder QR.
//!
//! Solves `min_x |A x - b|` for an over-determined system with Householder QR (Golub and Van
//! Loan, Matrix Computations, section 5.3). In the damped step `A` is the augmented Marquardt
//! matrix `[J; diag(sqrt(lambda s_i))]` and `b = [-r; 0]`, so the least-squares solution is the
//! damped step `(J^T J + lambda S) d = -J^T r`, solved without forming `J^T J`: the working
//! condition number is that of `A` and not its square. The damping block makes `A` full column
//! rank for any `lambda > 0`, so plain Householder QR is well posed and no column pivoting is
//! needed.

/// Below this a column or a reflector is null and its variable is left at 0.
const NULL: f64 = 1e-300;

/// The Householder reflector that zeroes column `k` of `r` below the diagonal, as the vector
/// `v` (zero above row `k`) and `v^T v`; none for a null column.
fn householder(r: &[Vec<f64>], k: usize) -> Option<(Vec<f64>, f64)> {
    let m = r.len();
    let norm = (k..m).map(|i| r[i][k] * r[i][k]).sum::<f64>().sqrt();
    if norm < NULL {
        return None;
    }
    let alpha = if r[k][k] >= 0.0 { -norm } else { norm };
    let mut v = vec![0.0; m];
    v[k] = r[k][k] - alpha;
    for i in (k + 1)..m {
        v[i] = r[i][k];
    }
    let vtv: f64 = (k..m).map(|i| v[i] * v[i]).sum();
    if vtv < NULL {
        return None;
    }
    Some((v, vtv))
}

/// Applies the reflector to columns `k..` of `r` and to `c`, in place.
fn apply(r: &mut [Vec<f64>], c: &mut [f64], v: &[f64], vtv: f64, k: usize) {
    let (m, n) = (r.len(), r[0].len());
    for j in k..n {
        let mut s = 0.0;
        for i in k..m {
            s += v[i] * r[i][j];
        }
        s = (2.0 * s) / vtv;
        for i in k..m {
            r[i][j] -= s * v[i];
        }
    }
    let mut sc = 0.0;
    for i in k..m {
        sc += v[i] * c[i];
    }
    sc = (2.0 * sc) / vtv;
    for i in k..m {
        c[i] -= sc * v[i];
    }
}

/// Solves `R x = c` on the upper-triangular block of `r`; a null pivot leaves its variable 0.
fn back_substitute(r: &[Vec<f64>], c: &[f64]) -> Vec<f64> {
    let n = r[0].len();
    let mut x = vec![0.0; n];
    for i in (0..n).rev() {
        let mut s = c[i];
        for j in (i + 1)..n {
            s -= r[i][j] * x[j];
        }
        x[i] = if r[i][i].abs() < NULL {
            0.0
        } else {
            s / r[i][i]
        };
    }
    x
}

/// The least-squares solution of `a x = b`, `a` having at least as many rows as columns and
/// at least one column.
pub fn solve_least_squares(a: &[Vec<f64>], b: &[f64]) -> Vec<f64> {
    let n = a[0].len();
    let mut r: Vec<Vec<f64>> = a.to_vec();
    let mut c = b.to_vec();
    triangularize(&mut r, &mut c, n);
    back_substitute(&r, &c)
}

fn triangularize(r: &mut [Vec<f64>], c: &mut [f64], n: usize) {
    for k in 0..n {
        let Some((v, vtv)) = householder(r, k) else {
            continue;
        };
        apply(r, c, &v, vtv, k);
    }
}

/// Least squares for undamped data. Return none when the columns do not determine a solution.
pub fn solve_full_rank_least_squares(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
    let n = a.first()?.len();
    if n == 0 || a.len() < n || b.len() != a.len() {
        return None;
    }
    if a.iter().any(|row| row.len() != n) || b.iter().any(|value| !value.is_finite()) {
        return None;
    }
    let norms: Vec<_> = (0..n)
        .map(|col| a.iter().map(|row| row[col].powi(2)).sum::<f64>().sqrt())
        .collect();
    if norms.iter().any(|norm| !norm.is_finite() || *norm == 0.0) {
        return None;
    }
    let mut r: Vec<Vec<_>> = a
        .iter()
        .map(|row| {
            row.iter()
                .zip(&norms)
                .map(|(value, norm)| value / norm)
                .collect()
        })
        .collect();
    let mut c = b.to_vec();
    triangularize(&mut r, &mut c, n);
    let tolerance = f64::EPSILON * a.len() as f64;
    if (0..n).any(|col| r[col][col].abs() <= tolerance) {
        return None;
    }
    Some(
        back_substitute(&r, &c)
            .into_iter()
            .zip(norms)
            .map(|(value, norm)| value / norm)
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_square_system_is_solved_exactly() {
        let a = vec![vec![2.0, 1.0], vec![1.0, 3.0]];
        let x = solve_least_squares(&a, &[5.0, 10.0]);
        assert!(
            (x[0] - 1.0).abs() < 1e-14 && (x[1] - 3.0).abs() < 1e-14,
            "{x:?}"
        );
    }

    #[test]
    fn an_over_determined_system_gets_the_normal_equations_solution() {
        // Fit y = a + b t through (0, 1), (1, 3), (2, 4): a = 7/6, b = 1.5.
        let a = vec![vec![1.0, 0.0], vec![1.0, 1.0], vec![1.0, 2.0]];
        let x = solve_least_squares(&a, &[1.0, 3.0, 4.0]);
        assert!(
            (x[0] - 7.0 / 6.0).abs() < 1e-14 && (x[1] - 1.5).abs() < 1e-14,
            "{x:?}"
        );
    }

    #[test]
    fn a_null_column_leaves_its_variable_at_zero() {
        let a = vec![vec![1.0, 0.0], vec![0.0, 0.0], vec![1.0, 0.0]];
        let x = solve_least_squares(&a, &[2.0, 0.0, 2.0]);
        assert!((x[0] - 2.0).abs() < 1e-14);
        assert_eq!(x[1], 0.0);
    }

    #[test]
    fn the_damping_block_makes_the_damped_step() {
        // (J^T J + lambda s) d = -J^T r with J = [[1], [1]], r = [1, 3], s = 2, lambda = 0.5:
        // (2 + 1) d = -4.
        let lambda_s = 1.0_f64;
        let a = vec![vec![1.0], vec![1.0], vec![lambda_s.sqrt()]];
        let x = solve_least_squares(&a, &[-1.0, -3.0, 0.0]);
        assert!((x[0] + 4.0 / 3.0).abs() < 1e-14, "{x:?}");
    }
}
