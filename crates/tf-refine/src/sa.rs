//! Simulated annealing (Kirkpatrick, Gelatt and Vecchi, Science 220, 671 (1983)): a search
//! without gradients that accepts a worse point with probability `exp(-dMF / T)` and cools the
//! temperature `T` geometrically (`T <- 0.95 T`), so early on it ranges widely and late it
//! settles.
//!
//! A proposal moves every free layer by a Gaussian number whose scale is a fraction of the
//! thickness (at least 1 nm) and shrinks with the temperature. One step is one sweep of
//! `max(8, 2 n)` proposals and one cooling. The best point ever seen is kept apart, so an uphill
//! move never loses a good design. The starting temperature is set so that the average of 20
//! random worsening moves would be accepted with probability 0.8. The numbers are mulberry32's,
//! so a seed replays a run.

use crate::engine::Engine;
use crate::error::RefineError;
use crate::rng::Rng;

/// The probability with which an average worsening move is accepted at the start.
const START_ACCEPTANCE: f64 = 0.8;
const COOLING: f64 = 0.95;
const MIN_TEMPERATURE: f64 = 1e-7;
/// The size of a proposal at the start, as a fraction of the thickness.
const START_FRACTION: f64 = 0.15;
/// The smallest scale of a proposal, nm.
const FLOOR_NM: f64 = 1.0;
/// Sweeps without a new best point that end the run.
const STALL_LIMIT: usize = 100;

pub(crate) struct Annealing {
    rng: Rng,
    seed: u32,
    temperature: f64,
    start_temperature: f64,
    moves_per_sweep: usize,
    stall: usize,
}

impl Annealing {
    pub(crate) fn new(engine: &mut Engine) -> Annealing {
        let seed = engine.options.seed.unwrap_or_else(Rng::clock_seed);
        let free = engine.free_positions();
        let mut sa = Annealing {
            rng: Rng::new(seed),
            seed,
            temperature: 0.0,
            start_temperature: 0.0,
            moves_per_sweep: 8.max(2 * free.len()),
            stall: 0,
        };
        sa.temperature = sa.automatic_temperature(engine, &free);
        sa.start_temperature = sa.temperature;
        sa
    }

    pub(crate) fn seed(&self) -> u32 {
        self.seed
    }

    /// The temperature at which the mean of a few random worsening moves is accepted with
    /// probability `START_ACCEPTANCE`: `T0 = mean(dMF+) / -ln p0`.
    fn automatic_temperature(&mut self, engine: &Engine, free: &[usize]) -> f64 {
        let (mut sum, mut count) = (0.0, 0);
        for _ in 0..20 {
            let candidate = self.propose(engine, free, &engine.start_nm, START_FRACTION);
            let rise = engine.merit_of(&candidate) - engine.merit;
            if rise > 0.0 {
                sum += rise;
                count += 1;
            }
        }
        let mean_rise = if count > 0 {
            sum / f64::from(count)
        } else {
            engine.merit.max(1e-6)
        };
        mean_rise / -START_ACCEPTANCE.ln()
    }

    /// A neighbour of `x`: every free coordinate moved by a Gaussian number of the scale
    /// `fraction` of the coordinate, at least `FLOOR_NM`, held to the box.
    fn propose(&mut self, engine: &Engine, free: &[usize], x: &[f64], fraction: f64) -> Vec<f64> {
        let mut candidate = x.to_vec();
        for &j in free {
            let scale = FLOOR_NM.max(fraction * x[j].abs());
            candidate[j] = x[j] + scale * self.rng.gaussian();
        }
        engine.clamp(&candidate)
    }

    pub(crate) fn step(&mut self, engine: &mut Engine) -> Result<(), RefineError> {
        let free = engine.free_positions();
        if free.is_empty() {
            engine.iterations += 1;
            return Ok(());
        }
        // The proposals shrink as the system cools, so late sweeps make fine adjustments.
        let fraction = 0.01_f64.max(START_FRACTION * (self.temperature / self.start_temperature));
        let mut improved = false;
        for _ in 0..self.moves_per_sweep {
            let current = engine.thicknesses_nm.clone();
            let candidate = self.propose(engine, &free, &current, fraction);
            let merit = engine.merit_of(&candidate);
            let rise = merit - engine.merit;
            if rise <= 0.0 || self.rng.next() < (-rise / self.temperature.max(1e-30)).exp() {
                if merit < engine.best_merit {
                    improved = true;
                }
                engine.adopt(candidate, merit);
            }
        }
        self.temperature *= COOLING;
        self.stall = if improved { 0 } else { self.stall + 1 };
        engine.iterations += 1;
        Ok(())
    }

    pub(crate) fn is_converged(&self, engine: &Engine) -> bool {
        engine.best_merit < engine.options.tolerance
            || self.temperature < MIN_TEMPERATURE
            || self.stall >= STALL_LIMIT
    }
}
