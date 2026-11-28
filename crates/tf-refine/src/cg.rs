//! Conjugate gradients, Polak-Ribiere+, with a projected backtracking line search.
//!
//! A gradient-only local method: no Jacobian is stored or factorized, so a step needs memory of
//! order `n`, which suits designs of hundreds of layers. The direction is
//! `d = -g + beta d_prev` with `beta = max(0, g^T (g - g_prev) / g_prev^T g_prev)` and a restart
//! every `n` steps, reset to steepest descent where it is not a descent direction (Nocedal and
//! Wright, Numerical Optimization 2nd ed., section 5.2). The line search tries
//! `x+ = P(x + a d)`, `P` the projection onto the thickness box, and accepts a probe that
//! satisfies the Armijo condition `MF(x+) <= MF(x) + c1 g^T (x+ - x)`, `c1 = 1e-4` (eq. 3.4 and
//! Algorithm 3.1), judged on the displacement the projection made (Bertsekas, Nonlinear
//! Programming 2nd ed., section 2.3.2). The first probe moves the first layer along the direction
//! by its half-wave span; the step halves until a probe passes, then keeps halving while passing
//! probes lower the merit, and the lowest is taken, since the conjugate directions are built on a
//! near-minimizing step.
//!
//! The run persists past a failed line search as the Refinement window's does: it restarts from
//! steepest descent without the warm-start step, and when many accepted steps in a row each gain
//! less than a relative `MIN_REL_GAIN` it relaunches from the best point, up to
//! `RELAUNCH_BUDGET` times, and ends when a whole relaunch cycle gained nothing.

use crate::engine::Engine;
use crate::error::RefineError;
use crate::linalg::dot;

const ARMIJO_C1: f64 = 1e-4;
const SHRINK: f64 = 0.5;
const WARM_START_GROWTH: f64 = 4.0;
/// Probes of one search: 0.5^44 is 6e-14 of the first.
const MAX_BACKTRACKS: usize = 44;
/// The gradient norm under which the point is stationary.
const GRADIENT_TOLERANCE: f64 = 1e-9;
const MIN_REL_GAIN: f64 = 1e-7;
const SOFT_PATIENCE: usize = 12;
const RELAUNCH_BUDGET: usize = 8;

pub(crate) struct ConjugateGradient {
    /// Whether a failed line search restarts and a plateau relaunches the run.
    persistent: bool,
    /// Whether the first probe of the line search moves the first layer by its half-wave span.
    half_wave_probe: bool,
    gradient: Option<Vec<f64>>,
    direction: Option<Vec<f64>>,
    /// The last accepted step, the warm start of the line search.
    alpha: Option<f64>,
    stall: usize,
    restart_every: usize,
    soft_stall: usize,
    relaunch_budget: usize,
    merit_at_relaunch: f64,
    done: bool,
}

struct Search {
    thicknesses_nm: Vec<f64>,
    merit: f64,
    alpha: f64,
}

impl ConjugateGradient {
    pub(crate) fn new(engine: &Engine) -> ConjugateGradient {
        ConjugateGradient {
            persistent: engine.options.cg_persistent,
            half_wave_probe: engine.options.cg_half_wave_probe,
            gradient: None,
            direction: None,
            alpha: None,
            stall: 0,
            restart_every: engine.free_positions().len().max(2),
            soft_stall: 0,
            relaunch_budget: RELAUNCH_BUDGET,
            merit_at_relaunch: f64::INFINITY,
            done: false,
        }
    }

    pub(crate) fn is_converged(&self, engine: &Engine) -> bool {
        if !engine.has_free_variables() {
            return true;
        }
        let reached = engine.best_merit < engine.options.tolerance;
        if self.persistent {
            self.done || reached || self.stall >= 4
        } else {
            // Without persistence, three failed line searches end the run.
            reached || self.stall >= 3
        }
    }

    /// A plateau of many tiny gains: the best point is restored and the conjugate state and
    /// the collapsed warm-start step are dropped, so the next step is a fresh steepest-descent
    /// move that can leave the basin. Converges only where a whole relaunch cycle gained
    /// nothing or the budget is spent. Whether the step is consumed.
    fn maybe_relaunch(&mut self, engine: &mut Engine) -> bool {
        if !self.persistent || self.soft_stall < SOFT_PATIENCE {
            return false;
        }
        let improved = (self.merit_at_relaunch - engine.best_merit)
            > MIN_REL_GAIN * self.merit_at_relaunch.max(1e-30);
        if self.relaunch_budget > 0 && (self.merit_at_relaunch == f64::INFINITY || improved) {
            engine.restore_best();
            self.gradient = None;
            self.direction = None;
            self.alpha = None;
            self.soft_stall = 0;
            self.stall = 0;
            self.merit_at_relaunch = engine.best_merit;
            self.relaunch_budget -= 1;
            return false;
        }
        self.done = true;
        engine.iterations += 1;
        true
    }

    pub(crate) fn step(&mut self, engine: &mut Engine) -> Result<(), RefineError> {
        let free = engine.free_positions();
        if free.is_empty() {
            engine.iterations += 1;
            return Ok(());
        }
        if self.maybe_relaunch(engine) {
            return Ok(());
        }
        let x = engine.thicknesses_nm.clone();
        let g = engine.gradient_at(&x, &free)?;
        if dot(&g, &g).sqrt() < GRADIENT_TOLERANCE {
            // Steepest descent cannot move: this is the converged state.
            self.done = true;
            self.stall = self.stall.max(4);
            engine.iterations += 1;
            return Ok(());
        }
        let (direction, beta) = self.conjugate_direction(&g, engine.iterations);

        let mut search_direction = direction;
        let mut found = self.line_search(engine, &x, &search_direction, engine.merit, &g);

        // A failed search is usually a trapped one, not a minimum: the direction is poor, or the
        // warm-start step has collapsed so every probe is too small to register an improvement.
        // Try once as plain steepest descent without it.
        if self.persistent && found.is_none() && (beta != 0.0 || self.alpha.is_some()) {
            let steepest: Vec<f64> = g.iter().map(|v| -v).collect();
            let saved = self.alpha.take();
            match self.line_search(engine, &x, &steepest, engine.merit, &g) {
                Some(search) => {
                    found = Some(search);
                    search_direction = steepest;
                }
                None => self.alpha = saved,
            }
        }

        let Some(search) = found else {
            // Even a steepest-descent restart could not improve: a local minimum within
            // numerical reach.
            self.stall += 1;
            self.gradient = Some(g);
            self.direction = None;
            engine.iterations += 1;
            return Ok(());
        };
        if self.persistent {
            let relative_gain = (engine.merit - search.merit) / engine.merit.max(1e-30);
            self.soft_stall = if relative_gain < MIN_REL_GAIN {
                self.soft_stall + 1
            } else {
                0
            };
        }
        self.stall = 0;
        self.alpha = Some(search.alpha);
        self.gradient = Some(g);
        self.direction = Some(search_direction);
        engine.adopt(search.thicknesses_nm, search.merit);
        engine.iterations += 1;
        Ok(())
    }

    /// The next search direction and the `beta` it was built with.
    fn conjugate_direction(&self, g: &[f64], iteration: usize) -> (Vec<f64>, f64) {
        let mut beta = 0.0;
        if let (Some(previous), Some(_)) = (&self.gradient, &self.direction)
            && !iteration.is_multiple_of(self.restart_every)
        {
            let (mut numerator, mut denominator) = (0.0, 0.0);
            for i in 0..g.len() {
                numerator += g[i] * (g[i] - previous[i]);
                denominator += previous[i] * previous[i];
            }
            beta = if denominator > 0.0 {
                (numerator / denominator).max(0.0)
            } else {
                0.0
            };
        }
        let previous_direction = self.direction.as_deref();
        let mut direction: Vec<f64> = (0..g.len())
            .map(|i| {
                let carried = match previous_direction {
                    Some(d) if beta != 0.0 => beta * d[i],
                    _ => 0.0,
                };
                -g[i] + carried
            })
            .collect();
        // Reset to steepest descent where the conjugate direction does not descend.
        if dot(g, &direction) >= 0.0 {
            direction = g.iter().map(|v| -v).collect();
            beta = 0.0;
        }
        (direction, beta)
    }

    /// The step at which the first layer along `direction` has moved by its span, nm, or
    /// infinity where no moving layer has a finite span.
    fn span_limited_step(engine: &Engine, direction: &[f64]) -> f64 {
        let mut step = f64::INFINITY;
        for i in 0..direction.len() {
            if direction[i] != 0.0 && engine.spans[i].is_finite() {
                step = step.min(engine.spans[i] / direction[i].abs());
            }
        }
        step
    }

    fn first_trial_step(&self, engine: &Engine, direction: &[f64]) -> f64 {
        let largest = direction.iter().fold(0.0_f64, |m, d| m.max(d.abs()));
        let (min, max) = (
            engine.options.min_thickness_nm,
            engine.options.max_thickness_nm,
        );
        let long_scan = (2000.0_f64.min(max) - min) / largest;
        let span_step = if self.half_wave_probe {
            Self::span_limited_step(engine, direction)
        } else {
            f64::INFINITY
        };
        let scan = if span_step.is_finite() {
            span_step
        } else {
            long_scan
        };
        match self.alpha {
            Some(alpha) if alpha > 0.0 && alpha * WARM_START_GROWTH < scan => {
                alpha * WARM_START_GROWTH
            }
            _ => scan,
        }
    }

    /// The projected backtracking line search; none where no probe passes.
    fn line_search(
        &self,
        engine: &Engine,
        x: &[f64],
        direction: &[f64],
        merit0: f64,
        g: &[f64],
    ) -> Option<Search> {
        let slope = dot(g, direction);
        if slope.is_nan() || slope >= 0.0 {
            return None;
        }
        let mut a = self.first_trial_step(engine, direction);
        let mut best: Option<Search> = None;
        for _ in 0..MAX_BACKTRACKS {
            let probe: Vec<f64> = (0..x.len()).map(|i| x[i] + a * direction[i]).collect();
            let trial = engine.clamp(&probe);
            if trial.iter().zip(x).all(|(t, xi)| t == xi) {
                break;
            }
            let merit = engine.merit_of(&trial);
            // The probe must also be a descent move: projection can turn part of a descent
            // direction away.
            let mut change = 0.0;
            for i in 0..x.len() {
                change += g[i] * (trial[i] - x[i]);
            }
            let passes = change < 0.0 && merit <= merit0 + ARMIJO_C1 * change;
            if passes && best.as_ref().is_none_or(|b| merit < b.merit) {
                best = Some(Search {
                    thicknesses_nm: trial,
                    merit,
                    alpha: a,
                });
            } else if best.is_some() {
                break;
            }
            a *= SHRINK;
        }
        best
    }
}
