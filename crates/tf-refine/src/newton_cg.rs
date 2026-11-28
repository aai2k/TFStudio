//! Truncated Newton (Newton-CG): a Newton step solved approximately by the Steihaug conjugate
//! gradient on Hessian-vector products `H v ~ (grad(x + eps v) - grad(x)) / eps` of the analytic
//! gradient, never the dense Hessian.
//! See Nocedal and Wright, Numerical Optimization 2nd ed., section 7.1.
//!
//! It needs only the gradient, so it runs in every surface mode and for every row the gradient
//! covers. A trust region governs the size of the step and its acceptance. A layer held at a
//! bound by the gradient takes no part: the solve, its Hessian-vector products and the trust
//! ratio all live on the other layers.

use crate::bounds::{limit_step_to_spans, movable_positions, projected_trial};
use crate::engine::Engine;
use crate::error::RefineError;
use crate::linalg::{dot, norm, steihaug_cg};

/// The trust radius after a step that went far, at most, nm.
const RADIUS_MAX: f64 = 1e4;
/// The trust radius at least, nm.
const RADIUS_MIN: f64 = 1e-6;
/// Rejected or null steps in a row that end the run.
const STALLS: usize = 6;

#[derive(Default)]
pub(crate) struct NewtonCg {
    radius: Option<f64>,
    stalls: usize,
}

impl NewtonCg {
    pub(crate) fn is_stalled(&self) -> bool {
        self.stalls >= STALLS
    }
}

/// The Hessian-vector product at `thicknesses_nm` over the layers `moved` (`gradient` the
/// gradient there): a forward difference of the analytic gradient along `v`. The probe is not
/// clamped to the box: it moves no layer by more than `1.5e-8 (1 + |x|_inf)` nm and the merit is
/// smooth across a bound, whereas a clamped probe would no longer be `eps v` away.
struct Product<'a> {
    engine: &'a Engine,
    thicknesses_nm: &'a [f64],
    moved: &'a [usize],
    gradient: &'a [f64],
    x_inf: f64,
    error: Option<RefineError>,
}

impl Product<'_> {
    fn apply(&mut self, v: &[f64]) -> Vec<f64> {
        let n = self.moved.len();
        let v_inf = v.iter().fold(0.0_f64, |m, x| m.max(x.abs()));
        if v_inf < 1e-300 || self.error.is_some() {
            return vec![0.0; n];
        }
        let eps = (2.2e-16_f64).sqrt() * (1.0 + self.x_inf) / v_inf;
        let mut probe = self.thicknesses_nm.to_vec();
        for (a, &k) in self.moved.iter().enumerate() {
            probe[k] = self.thicknesses_nm[k] + eps * v[a];
        }
        match self.engine.gradient_at(&probe, self.moved) {
            Ok(at_probe) => (0..n)
                .map(|a| (at_probe[self.moved[a]] - self.gradient[a]) / eps)
                .collect(),
            Err(error) => {
                self.error = Some(error);
                vec![0.0; n]
            }
        }
    }
}

impl Engine {
    pub(crate) fn newton_cg_step(&mut self, state: &mut NewtonCg) -> Result<(), RefineError> {
        let free = self.free_positions();
        if free.is_empty() {
            return Ok(());
        }
        let thk = self.thicknesses_nm.clone();
        let (min, max) = (self.options.min_thickness_nm, self.options.max_thickness_nm);

        // Layers held at a bound by the gradient take no step.
        let full = self.gradient_at(&thk, &free)?;
        let free_gradient: Vec<f64> = free.iter().map(|&k| full[k]).collect();
        let moved: Vec<usize> = movable_positions(&thk, &free, &free_gradient, min, max)
            .into_iter()
            .map(|a| free[a])
            .collect();
        let g: Vec<f64> = moved.iter().map(|&k| full[k]).collect();
        if norm(&g) < 1e-10 {
            state.stalls += 1;
            self.iterations += 1;
            return Ok(());
        }

        let x_inf = free.iter().fold(0.0_f64, |m, &k| m.max(thk[k].abs()));
        let radius = state
            .radius
            .unwrap_or_else(|| (0.1 * (1.0 + x_inf)).max(1.0));
        let mut product = Product {
            engine: self,
            thicknesses_nm: &thk,
            moved: &moved,
            gradient: &g,
            x_inf,
            error: None,
        };
        let max_cg = moved.len().min(25);
        let mut p = steihaug_cg(&mut |v| product.apply(v), &g, radius, max_cg);
        limit_step_to_spans(&mut p, &moved, &self.spans);

        // Trial the step: the model's decrease against the actual one, projected onto the box,
        // the model judged on the move the projection leaves and not on `p`.
        let trial = projected_trial(&thk, &free, &moved, &p, min, max);
        let s: Vec<f64> = moved
            .iter()
            .enumerate()
            .map(|(a, &k)| {
                if trial[k] == thk[k] + p[a] {
                    p[a]
                } else {
                    trial[k] - thk[k]
                }
            })
            .collect();
        let hs = product.apply(&s);
        if let Some(error) = product.error.take() {
            return Err(error);
        }
        let predicted = -(dot(&g, &s) + 0.5 * dot(&s, &hs));
        let merit_trial = self.merit_of(&trial);
        let actual = self.merit - merit_trial;
        let ratio = if predicted > 1e-18 {
            actual / predicted
        } else if actual > 0.0 {
            1.0
        } else {
            -1.0
        };
        let mut next = radius;
        if ratio < 0.25 {
            next = 0.25 * radius;
        } else if ratio > 0.75 && norm(&p) > 0.8 * radius {
            next = (2.0 * radius).min(RADIUS_MAX);
        }
        state.radius = Some(next.max(RADIUS_MIN));
        if ratio > 0.1 && actual > 0.0 {
            self.adopt(trial, merit_trial);
            state.stalls = 0;
        } else {
            state.stalls += 1;
        }
        self.iterations += 1;
        Ok(())
    }
}
