//! The Newton step ("Hyper Newton"): `(H + mu diag(H)) d = -J^T r` by Cholesky, with `H` the
//! exact Hessian of half the sum of squares where [`tf_merit::newton_system`] has one and
//! Gauss-Newton `J^T J` where it has not, and `mu` raised until the damped Hessian is positive
//! definite. See Tikhonov, Tikhonravov and
//! Trubetskov, Comput. Math. Math. Phys. 33, 1339 (1993).
//!
//! A layer held at a bound by the gradient takes no part in the step: the system is solved on
//! the rest. A step that is accepted lowers `mu` to 0.3 of itself and one that is rejected
//! raises it to ten times itself. Where no damping makes the Hessian positive definite the
//! Levenberg-Marquardt step is taken instead.

use crate::bounds::{limit_step_to_spans, movable_positions, projected_trial};
use crate::engine::Engine;
use crate::error::RefineError;
use crate::linalg::cholesky_solve;
use crate::stopping::MAX_DAMPING;
use tf_merit::NewtonSystem;

/// The system on the positions `columns` of the variables it holds.
pub(crate) fn restrict_system(
    system: &NewtonSystem,
    columns: &[usize],
) -> (Vec<Vec<f64>>, Vec<f64>) {
    let hessian = columns
        .iter()
        .map(|&a| columns.iter().map(|&b| system.hessian[a][b]).collect())
        .collect();
    let gradient = columns.iter().map(|&a| system.gradient[a]).collect();
    (hessian, gradient)
}

/// `H` with `mu max(|H_aa|, 1e-12) + 1e-12` added to its diagonal.
pub(crate) fn damped(hessian: &[Vec<f64>], mu: f64) -> Vec<Vec<f64>> {
    hessian
        .iter()
        .enumerate()
        .map(|(a, row)| {
            let mut row = row.clone();
            let raised = row[a] + mu * row[a].abs().max(1e-12);
            row[a] = raised + 1e-12;
            row
        })
        .collect()
}

impl Engine {
    pub(crate) fn newton_step(&mut self, damping: &mut f64) -> Result<(), RefineError> {
        let free = self.free_positions();
        if free.is_empty() {
            return Ok(());
        }
        let system = self.newton_system_at(&free)?;
        let thk = self.thicknesses_nm.clone();
        let (min, max) = (self.options.min_thickness_nm, self.options.max_thickness_nm);

        // With none left to move the point is stationary for the bounded problem.
        let columns = movable_positions(&thk, &free, &system.gradient, min, max);
        if columns.is_empty() {
            *damping = MAX_DAMPING;
            self.iterations += 1;
            return Ok(());
        }
        let moved: Vec<usize> = columns.iter().map(|&c| free[c]).collect();
        let (hessian, gradient) = restrict_system(&system, &columns);

        let mut mu = *damping;
        let rhs: Vec<f64> = gradient.iter().map(|x| -x).collect();
        let mut delta = None;
        for _ in 0..12 {
            delta = cholesky_solve(&damped(&hessian, mu), &rhs);
            if delta.is_some() {
                break;
            }
            mu *= 10.0;
        }
        let Some(mut delta) = delta else {
            *damping = mu.min(MAX_DAMPING);
            return self.lm_step();
        };
        limit_step_to_spans(&mut delta, &moved, &self.spans);

        let trial = projected_trial(&thk, &free, &moved, &delta, min, max);
        let merit_trial = self.merit_of(&trial);
        if merit_trial < self.merit {
            self.adopt(trial, merit_trial);
            *damping = (mu * 0.3).max(1e-6);
        } else {
            *damping = (mu * 10.0).min(MAX_DAMPING);
        }
        self.iterations += 1;
        Ok(())
    }
}
