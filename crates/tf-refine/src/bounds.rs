//! Thickness bounds and step limits of the damped least-squares step.
//!
//! A layer that sits at a bound with the merit gradient pushing it out of the box, at the
//! lower bound with a positive slope or at the upper one with a negative slope, is held there
//! for the step: its column leaves the linear system and the step is solved on the other
//! layers, so no part of the step counts on a move the bound would cancel. A layer at a bound
//! with the gradient pointing into the box stays in the step and can leave the bound. The
//! trial point is the step projected onto the box. This is the active-set rule of the
//! projected Newton method (D. P. Bertsekas, Projected Newton methods for optimization
//! problems with simple constraints, SIAM J. Control Optim. 20, 221 (1982)); its stationary
//! points are the first-order (KKT) points of the bounded problem.
//!
//! A layer's phase thickness is `2 pi N d cos(theta) / lambda` (Macleod, Thin-Film Optical
//! Filters 5th ed., Eq. 2.111). Grown by a half wave, `lambda / (2 n)` at normal incidence, a
//! non-absorbing layer's matrix changes sign and R and T at that wavelength are unchanged: the
//! half wave is an absentee layer. The merit at each sampled wavelength repeats with that
//! period, the derivatives a step is built on say nothing past it, and a longer step lands on
//! an arbitrary fringe. The span of each layer is its half-wave thickness at normal incidence
//! and at the longest wavelength the merit samples, with `|N| = sqrt(n^2 + k^2)` for an
//! absorbing layer. The span limits one step, not the thickness.

use tf_materials::Material;
use tf_merit::{Operand, operand_wavelength_span};

/// The start of the engine, with every free layer moved onto `[min_nm, max_nm]`; locked layers
/// keep their thickness. An engine scores this and not the design it was handed: scored
/// outside the box, the merit of a design it can never return is what every projected trial
/// has to beat.
pub fn box_start(thicknesses_nm: &[f64], locked: &[bool], min_nm: f64, max_nm: f64) -> Vec<f64> {
    thicknesses_nm
        .iter()
        .zip(locked)
        .map(|(&d, &locked)| if locked { d } else { d.min(max_nm).max(min_nm) })
        .collect()
}

/// The positions in `free` whose layer may move in this step. `gradient[a]` is the merit
/// gradient of variable `free[a]`, or any positive multiple of it.
pub fn movable_positions(
    thicknesses_nm: &[f64],
    free: &[usize],
    gradient: &[f64],
    min_nm: f64,
    max_nm: f64,
) -> Vec<usize> {
    (0..free.len())
        .filter(|&a| {
            let d = thicknesses_nm[free[a]];
            let held_low = d <= min_nm && gradient[a] > 0.0;
            let held_high = d >= max_nm && gradient[a] < 0.0;
            !held_low && !held_high
        })
        .collect()
}

/// `J^T r`: the gradient of half the sum of squares, a positive multiple of the merit's.
pub fn residual_gradient(j: &[Vec<f64>], r: &[f64]) -> Vec<f64> {
    let columns = j.first().map_or(0, Vec::len);
    let mut g = vec![0.0; columns];
    for (row, residual) in j.iter().zip(r) {
        for (c, entry) in row.iter().enumerate() {
            g[c] += entry * residual;
        }
    }
    g
}

/// The columns `cols` of `j`.
pub fn restrict_columns(j: &[Vec<f64>], cols: &[usize]) -> Vec<Vec<f64>> {
    j.iter()
        .map(|row| cols.iter().map(|&c| row[c]).collect())
        .collect()
}

/// The trial thicknesses: each variable in `moved` takes its step, `delta[c]` for `moved[c]`,
/// and every free variable is then projected onto `[min_nm, max_nm]`.
pub fn projected_trial(
    thicknesses_nm: &[f64],
    free: &[usize],
    moved: &[usize],
    delta: &[f64],
    min_nm: f64,
    max_nm: f64,
) -> Vec<f64> {
    let project = |d: f64| d.min(max_nm).max(min_nm);
    let mut out = thicknesses_nm.to_vec();
    for &k in free {
        out[k] = project(thicknesses_nm[k]);
    }
    for (c, &k) in moved.iter().enumerate() {
        out[k] = project(thicknesses_nm[k] + delta[c]);
    }
    out
}

/// The largest thickness change, nm, one step may make in each variable: infinite where no
/// span can be formed (no sampled wavelength, or a material without a valid n and k there).
pub fn half_wave_spans(operands: &[Operand], materials: &[&Material]) -> Vec<f64> {
    let Some((_, lambda_nm)) = operand_wavelength_span(operands) else {
        return vec![f64::INFINITY; materials.len()];
    };
    materials
        .iter()
        .map(|material| {
            let nk = material.nk(lambda_nm);
            let modulus = nk.n.hypot(nk.k);
            if modulus > 0.0 {
                lambda_nm / (2.0 * modulus)
            } else {
                f64::INFINITY
            }
        })
        .collect()
}

/// Scales a step in place so no moved layer changes by more than its span, keeping its
/// direction. `delta[a]` is the change of variable `moved[a]`.
pub fn limit_step_to_spans(delta: &mut [f64], moved: &[usize], spans: &[f64]) {
    let mut excess = 1.0_f64;
    for (a, &k) in moved.iter().enumerate() {
        let ratio = delta[a].abs() / spans[k];
        if ratio > excess {
            excess = ratio;
        }
    }
    if excess > 1.0 {
        for d in delta.iter_mut() {
            *d /= excess;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_start_is_moved_into_the_box_except_for_locked_layers() {
        let start = box_start(
            &[0.2, 50.0, 900.0, 0.2],
            &[false, false, false, true],
            1.0,
            500.0,
        );
        assert_eq!(start, [1.0, 50.0, 500.0, 0.2]);
    }

    #[test]
    fn a_layer_at_a_bound_pushed_out_of_the_box_is_held() {
        let thicknesses = [1.0, 1.0, 500.0, 500.0, 100.0];
        let free = [0, 1, 2, 3, 4];
        // A positive slope at the lower bound and a negative one at the upper bound push out.
        let gradient = [1.0, -1.0, 1.0, -1.0, 5.0];
        let movable = movable_positions(&thicknesses, &free, &gradient, 1.0, 500.0);
        assert_eq!(movable, [1, 2, 4]);
    }

    #[test]
    fn the_trial_is_projected_onto_the_box_and_a_held_layer_does_not_move() {
        let trial = projected_trial(
            &[0.5, 10.0, 600.0, 40.0],
            &[0, 1, 2, 3],
            &[1, 3],
            &[-30.0, 5.0],
            1.0,
            500.0,
        );
        // Variables 0 and 2 stay put but are brought into the box; 1 steps below the lower
        // bound and is held there.
        assert_eq!(trial, [1.0, 1.0, 500.0, 45.0]);
    }

    #[test]
    fn a_step_longer_than_a_span_is_scaled_down_in_its_direction() {
        let mut delta = [30.0, -60.0];
        limit_step_to_spans(&mut delta, &[0, 1], &[100.0, 40.0]);
        assert_eq!(delta, [20.0, -40.0]);
        let mut short = [1.0, -2.0];
        limit_step_to_spans(&mut short, &[0, 1], &[100.0, 40.0]);
        assert_eq!(short, [1.0, -2.0]);
    }

    #[test]
    fn the_residual_gradient_and_the_column_restriction() {
        let j = vec![vec![1.0, 2.0], vec![3.0, 4.0]];
        assert_eq!(residual_gradient(&j, &[1.0, 1.0]), [4.0, 6.0]);
        assert_eq!(restrict_columns(&j, &[1]), vec![vec![2.0], vec![4.0]]);
    }
}
