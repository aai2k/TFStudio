//! Trust-region Newton with Lin and More's projected search: the refinement of the synthesis
//! lab's `giga4` method (`refine.c` with `proj=1`).
//!
//! Each iteration minimizes the quadratic model of `F = 1/2 |r|^2` around the thicknesses `d`,
//!
//! ```text
//! m(s) = F + g^T s + 1/2 s^T B s     with   min <= d + s <= max,  |s|_inf <= delta,
//! ```
//!
//! `g = J^T r` and `B` the Hessian of [`tf_merit::newton_system`] (Nocedal and Wright, Numerical
//! Optimization 2nd ed., eq. 18.61). The step is the Cauchy point and then Lin and More's minor
//! iterates (`crate::trust_step`), which can put several layers onto the floor in one iteration.
//! The trial is accepted when `F` falls by more than `ETA` of the model's prediction, and the
//! radius, in nm on every layer, follows Algorithm 4.1 of Nocedal and Wright: a quarter of itself
//! after a ratio below 1/4, twice itself up to `delta_max` after a ratio above 3/4 on a step that
//! reached the edge.
//!
//! The run ends on the tests of the lab's `refine.c`: [`StopReason::Stationary`] when the model
//! predicts a gain below 1e-15 of `F`, [`StopReason::Reduction`] when `F` reached 0 or an accepted
//! step lowered it by at most `FTOL` of itself and the model predicted no more (MINPACK lmder),
//! [`StopReason::Step`] after an accepted step of at most `XTOL (XTOL + |d|_inf)`,
//! [`StopReason::Radius`] after a rejected step with a radius that short,
//! [`StopReason::Plateau`] when the merit fell by less than `PLATEAU_GAIN` of itself over the
//! last `PLATEAU` iterations, and [`StopReason::Iterations`] at the budget.

use crate::bounds::{movable_positions, projected_trial};
use crate::engine::Engine;
use crate::error::RefineError;
use crate::newton::restrict_system;
use crate::stopping::StopReason;
use crate::trust_step::box_trust_step;

/// The first radius, nm.
const DELTA0: f64 = 20.0;
/// The largest radius, nm.
const DELTA_MAX: f64 = 500.0;
/// Iterations of the plateau window; 0 turns the stop off.
const PLATEAU: usize = 6;
/// The relative gain of the merit over the plateau window that goes on.
const PLATEAU_GAIN: f64 = 1e-4;
const ETA: f64 = 1e-4;
const FTOL: f64 = 1e-10;
const XTOL: f64 = 1e-10;
const STATIONARY: f64 = 1e-15;

fn max_abs(values: impl IntoIterator<Item = f64>) -> f64 {
    values.into_iter().fold(0.0, |m, x| m.max(x.abs()))
}

pub(crate) struct TrustRegion {
    delta: f64,
    f: f64,
    history: Vec<f64>,
}

impl TrustRegion {
    pub(crate) fn new(engine: &Engine) -> Result<TrustRegion, RefineError> {
        let (f, _) = engine.score_residuals(&engine.thicknesses_nm, true)?;
        Ok(TrustRegion {
            delta: engine.options.initial_radius_nm.unwrap_or(DELTA0),
            f,
            history: vec![engine.merit],
        })
    }

    /// The radius now, nm.
    pub(crate) fn radius(&self) -> f64 {
        self.delta
    }

    /// Takes `F` of the point the engine was put back at.
    pub(crate) fn restore(&mut self, f: f64) {
        self.f = f;
    }

    /// The radius update of Algorithm 4.1. A trial the merit could not score has a ratio of
    /// minus infinity and shrinks the radius as a poor one does; a ratio that is not a number
    /// does the same.
    fn resize(&mut self, ratio: f64, s: &[f64]) {
        let on_edge = s.iter().any(|x| x.abs() >= self.delta * (1.0 - 1e-9));
        if ratio.is_nan() || ratio < 0.25 {
            self.delta *= 0.25;
        } else if ratio > 0.75 && on_edge {
            self.delta = (2.0 * self.delta).min(DELTA_MAX);
        }
    }

    /// The plateau test on the merit after an iteration that met no other.
    fn plateau_stop(&mut self, merit: f64) -> Option<StopReason> {
        self.history.push(merit);
        let k = self.history.len() - 1;
        if PLATEAU == 0 || k < PLATEAU {
            return None;
        }
        let past = self.history[k - PLATEAU];
        if past > 0.0 && (past - merit) / past >= PLATEAU_GAIN {
            None
        } else {
            Some(StopReason::Plateau)
        }
    }
}

impl Engine {
    pub(crate) fn trust_region_step(&mut self, trust: &mut TrustRegion) -> Result<(), RefineError> {
        let free = self.free_positions();
        if free.is_empty() {
            return Ok(());
        }
        self.iterations += 1;
        self.stopped_by = match self.trust_region_iterate(trust, &free)? {
            Some(reason) => Some(reason),
            None => trust
                .plateau_stop(self.merit)
                .or((self.iterations >= self.options.max_iterations)
                    .then_some(StopReason::Iterations)),
        };
        Ok(())
    }

    /// One iteration up to the acceptance tests; the stop it meets.
    fn trust_region_iterate(
        &mut self,
        trust: &mut TrustRegion,
        free: &[usize],
    ) -> Result<Option<StopReason>, RefineError> {
        let (min, max) = (self.options.min_thickness_nm, self.options.max_thickness_nm);
        let system = self.newton_system_at(free)?;
        let thk = self.thicknesses_nm.clone();
        let columns = movable_positions(&thk, free, &system.gradient, min, max);
        let moved: Vec<usize> = columns.iter().map(|&c| free[c]).collect();
        let (hessian, gradient) = restrict_system(&system, &columns);

        // The box of the step on the moved layers: the thickness bounds and the radius, each
        // side including 0.
        let lo: Vec<f64> = moved
            .iter()
            .map(|&k| (min - thk[k]).max(-trust.delta).min(0.0))
            .collect();
        let hi: Vec<f64> = moved
            .iter()
            .map(|&k| (max - thk[k]).min(trust.delta).max(0.0))
            .collect();
        let step = box_trust_step(&hessian, &gradient, &lo, &hi, trust.delta);
        let predicted = -step.q;
        if predicted.is_nan() || predicted <= STATIONARY * trust.f {
            return Ok(Some(StopReason::Stationary));
        }

        // Evaluate the step, resize the radius on the ratio of the actual to the predicted
        // reduction, and accept or reject it.
        let tiny = XTOL * (XTOL + max_abs(free.iter().map(|&k| thk[k])));
        let trial = projected_trial(&thk, free, &moved, &step.s, min, max);
        let (f_trial, merit_trial) = self.score_residuals(&trial, true)?;
        let ratio = (trust.f - f_trial) / predicted;
        trust.resize(ratio, &step.s);
        if ratio.is_nan() || ratio <= ETA {
            return Ok((trust.delta <= tiny).then_some(StopReason::Radius));
        }
        let f_old = trust.f;
        trust.f = f_trial;
        self.adopt(trial, merit_trial);
        let flat = f_old - f_trial <= FTOL * f_old && predicted <= FTOL * f_old;
        if f_trial == 0.0 || flat {
            return Ok(Some(StopReason::Reduction));
        }
        Ok((max_abs(step.s.iter().copied()) <= tiny).then_some(StopReason::Step))
    }
}
