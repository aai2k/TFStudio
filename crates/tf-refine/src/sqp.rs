//! Bounded sequential quadratic programming: a Newton step with the layer-thickness limits
//! (MNT and MXT rows, inside the box `[min, max]`) as hard constraints instead of the one-sided
//! penalties the other methods score.
//!
//! Each step solves the box-constrained quadratic program
//!
//! ```text
//! min  1/2 d^T H d + (J^T r)^T d     with   lo <= x + d <= hi,  |d_i| <= span_i
//! ```
//!
//! over all free layers, `H` the Newton system's Hessian diagonally damped until positive
//! definite and `span_i` the half-wave limit of one step. The iterates stay inside the box, so
//! the penalty rows are zero there and add nothing to `H` or the gradient: the box replaces
//! them, with no weight to tune and exact satisfaction of the limits (Nocedal and Wright,
//! Numerical Optimization 2nd ed., chapter 18).

use crate::engine::Engine;
use crate::error::RefineError;
use crate::linalg::{box_cauchy_point, box_qp_value, solve_box_qp};
use crate::newton::damped;
use crate::stopping::MAX_DAMPING;
use std::collections::HashSet;
use tf_merit::{Kind, constraint_range_indices};

/// The step of the quadratic program, none where the damped Hessian is not positive definite. A
/// solve the pass cap stopped leaves a feasible point that lowers the model but carries no
/// guaranteed decrease; the Cauchy point along the projected gradient does (Nocedal and Wright,
/// section 16.7), so the lower of the two on the model is taken.
fn box_qp_step(a: &[Vec<f64>], g: &[f64], lo: &[f64], hi: &[f64]) -> Option<Vec<f64>> {
    let qp = solve_box_qp(a, g, lo, hi)?;
    if qp.converged {
        return Some(qp.delta);
    }
    let cauchy = box_cauchy_point(a, g, lo, hi);
    Some(
        if box_qp_value(a, g, &cauchy) < box_qp_value(a, g, &qp.delta) {
            cauchy
        } else {
            qp.delta
        },
    )
}

impl Engine {
    /// The box of each free variable: the thickness limits of the run inside the limits the MNT
    /// and MXT rows set on the layers they cover. A box with the lower limit above the upper
    /// is the point halfway between.
    fn thickness_box(&self, free: &[usize]) -> (Vec<f64>, Vec<f64>) {
        let mut lo = vec![self.options.min_thickness_nm; free.len()];
        let mut hi = vec![self.options.max_thickness_nm; free.len()];
        let length = self.thicknesses_nm.len();
        let stacks = match &self.groups {
            Some(groups) => groups
                .0
                .iter()
                .map(|group| {
                    (
                        &group.context,
                        group.rows.as_slice(),
                        Some(group.factors.as_slice()),
                    )
                })
                .collect(),
            None => vec![(&self.context, self.operands.as_slice(), None)],
        };
        let constraints = stacks.into_iter().flat_map(|(context, rows, factors)| {
            rows.iter().filter_map(move |op| match op.kind {
                Kind::Constraint { lower_bound } if op.enabled => {
                    let covered: HashSet<_> = constraint_range_indices(
                        op,
                        context.surface_mode(),
                        context.front_layer_count(),
                        length,
                    )
                    .into_iter()
                    .collect();
                    Some((lower_bound, op.target, factors, covered))
                }
                _ => None,
            })
        });
        for (lower_bound, target, factors, covered) in constraints {
            let (bound, tighten) = if lower_bound {
                (&mut lo, f64::max as fn(f64, f64) -> f64)
            } else {
                (&mut hi, f64::min as fn(f64, f64) -> f64)
            };
            for (entry, &k) in bound
                .iter_mut()
                .zip(free)
                .filter(|(_, k)| covered.contains(k))
            {
                *entry = tighten(*entry, target / factors.map_or(1.0, |factors| factors[k]));
            }
        }
        for a in 0..free.len() {
            if lo[a] > hi[a] {
                let middle = 0.5 * (lo[a] + hi[a]);
                lo[a] = middle;
                hi[a] = middle;
            }
        }
        (lo, hi)
    }

    /// `thicknesses_nm` with each free variable held to its box, and whether any moved.
    fn held_to_box(
        free: &[usize],
        lo: &[f64],
        hi: &[f64],
        thicknesses_nm: &[f64],
    ) -> (Vec<f64>, bool) {
        let mut out = thicknesses_nm.to_vec();
        let mut moved = false;
        for (a, &k) in free.iter().enumerate() {
            let v = thicknesses_nm[k].max(lo[a]).min(hi[a]);
            if v != thicknesses_nm[k] {
                out[k] = v;
                moved = true;
            }
        }
        (out, moved)
    }

    /// Moves the starting point into the box, so the run is feasible from its first step and its
    /// best point is a feasible design.
    pub(crate) fn enter_start_box(&mut self) {
        let free = self.free_positions();
        let (lo, hi) = self.thickness_box(&free);
        let (held, moved) = Self::held_to_box(&free, &lo, &hi, &self.thicknesses_nm);
        if moved {
            self.merit = self.merit_of(&held);
            self.best_merit = self.merit;
            self.best_thicknesses_nm = held.clone();
            self.thicknesses_nm = held;
        }
    }

    /// Holds the best point to the box too: a fallback step of the other method may have left
    /// it outside.
    fn hold_best_to_box(&mut self, free: &[usize], lo: &[f64], hi: &[f64]) {
        let (held, moved) = Self::held_to_box(free, lo, hi, &self.best_thicknesses_nm);
        if moved {
            self.best_merit = self.merit_of(&held);
            self.best_thicknesses_nm = held;
        }
    }

    pub(crate) fn sqp_step(&mut self, damping: &mut f64) -> Result<(), RefineError> {
        let free = self.free_positions();
        if free.is_empty() {
            return Ok(());
        }
        let (lo, hi) = self.thickness_box(&free);
        let (held, moved) = Self::held_to_box(&free, &lo, &hi, &self.thicknesses_nm);
        if moved {
            self.merit = self.merit_of(&held);
            self.thicknesses_nm = held;
        }
        self.hold_best_to_box(&free, &lo, &hi);
        let thk = self.thicknesses_nm.clone();

        let system = self.newton_system_at(&free)?;
        // The box in the step: the layer limits and no layer moving by more than its span.
        let n = free.len();
        let (mut lo_step, mut hi_step) = (vec![0.0; n], vec![0.0; n]);
        for a in 0..n {
            let span = self.spans[free[a]];
            lo_step[a] = (lo[a] - thk[free[a]]).max(-span);
            hi_step[a] = (hi[a] - thk[free[a]]).min(span);
        }

        // Raise the damping until the program is positive definite.
        let mut mu = *damping;
        let mut delta = None;
        for _ in 0..12 {
            delta = box_qp_step(
                &damped(&system.hessian, mu),
                &system.gradient,
                &lo_step,
                &hi_step,
            );
            if delta.is_some() {
                break;
            }
            mu *= 10.0;
        }
        let Some(delta) = delta else {
            *damping = mu.min(MAX_DAMPING);
            self.lm_step()?;
            self.hold_best_to_box(&free, &lo, &hi);
            return Ok(());
        };

        let (min, max) = (self.options.min_thickness_nm, self.options.max_thickness_nm);
        let mut trial = thk.clone();
        for (a, &k) in free.iter().enumerate() {
            trial[k] = (thk[k] + delta[a]).min(max).max(min);
        }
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
