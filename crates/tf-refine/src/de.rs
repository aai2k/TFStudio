//! Differential evolution, DE/rand/1/bin (Storn and Price, J. Global Optimization 11, 341
//! (1997)): a population search without gradients that ranges over the thickness space and
//! leaves the local minima that trap the damped least squares.
//!
//! ```text
//! mutation   v = x_r1 + F (x_r2 - x_r3)
//! crossover  trial_j = v_j if rand < CR or j = jrand, else x_ij
//! selection  the trial replaces the target if MF(trial) <= MF(target)
//! ```
//!
//! One step is one generation of `NP` merit evaluations. The population is seeded with the
//! starting design (member 0), so the search cannot end worse than it started; the rest are the
//! design with each free thickness scaled by `1 +/- 0.5 u`, held to the box. Selection is
//! generational: a generation's trials are all built from the old population, then scored, then
//! selected. The numbers are mulberry32's, so a seed replays a run.

use crate::engine::Engine;
use crate::error::RefineError;
use crate::rng::Rng;

/// The differential weight `F`.
const WEIGHT: f64 = 0.7;
/// The crossover probability `CR`.
const CROSSOVER: f64 = 0.9;
/// The fractional spread of the starting population.
const SPREAD: f64 = 0.5;
/// Generations without improvement that end the run.
const STALL_LIMIT: usize = 60;

pub(crate) struct Differential {
    rng: Rng,
    seed: u32,
    population: Vec<Vec<f64>>,
    merits: Vec<f64>,
    best_index: usize,
    stall: usize,
}

fn score_population(engine: &Engine, candidates: &[Vec<f64>]) -> Vec<f64> {
    let score = |index: usize| engine.merit_of(&candidates[index]);
    engine
        .context
        .workers()
        .map(candidates.len(), 2, score)
        .unwrap_or_else(|| (0..candidates.len()).map(score).collect())
}

impl Differential {
    /// The starting population, scored. At least `max(10, 5 n)` members for `n` free layers, the
    /// low end of the `5 n` to `10 n` range Storn and Price recommend: with fewer members than
    /// variables the difference vectors span only part of the thickness space.
    pub(crate) fn new(engine: &mut Engine) -> Differential {
        let free = engine.free_positions();
        let size = 4.max(10.max(5 * free.len()));
        let seed = engine.options.seed.unwrap_or_else(Rng::clock_seed);
        let mut de = Differential {
            rng: Rng::new(seed),
            seed,
            population: Vec::new(),
            merits: Vec::new(),
            best_index: 0,
            stall: 0,
        };
        de.population = de.draw_population(engine, &free, size);
        let mut merits = vec![engine.merit];
        merits.extend(score_population(engine, &de.population[1..]));
        de.ingest_population(engine, merits);
        de
    }

    pub(crate) fn seed(&self) -> u32 {
        self.seed
    }

    /// Member 0 is the design as it is; the others are it with each free coordinate scaled by
    /// `1 + SPREAD (2 u - 1)`, held to the box, a layer of no thickness spread about the mean of
    /// the others.
    fn draw_population(&mut self, engine: &Engine, free: &[usize], size: usize) -> Vec<Vec<f64>> {
        let x0 = &engine.start_nm;
        let positive: Vec<f64> = free.iter().map(|&j| x0[j]).filter(|&d| d > 0.0).collect();
        let fallback = if positive.is_empty() {
            engine.options.min_thickness_nm
        } else {
            positive.iter().sum::<f64>() / positive.len() as f64
        };
        let mut population = vec![x0.clone()];
        for _ in 1..size {
            let mut member = x0.clone();
            for &j in free {
                let base = if x0[j] > 0.0 { x0[j] } else { fallback };
                member[j] = base * (1.0 + SPREAD * (2.0 * self.rng.next() - 1.0));
            }
            population.push(engine.clamp(&member));
        }
        population
    }

    /// The merits of the starting population: the best member becomes the current point and the
    /// best one.
    fn ingest_population(&mut self, engine: &mut Engine, merits: Vec<f64>) {
        engine.merit = merits[0];
        engine.best_merit = merits[0];
        engine.thicknesses_nm = engine.start_nm.clone();
        engine.best_thicknesses_nm = engine.start_nm.clone();
        let mut best = 0;
        for p in 1..merits.len() {
            if merits[p] < merits[best] {
                best = p;
            }
        }
        self.best_index = best;
        engine.adopt(self.population[best].clone(), merits[best]);
        self.merits = merits;
    }

    /// Distinct members other than `exclude`, drawn at random.
    fn pick_distinct(&mut self, count: usize, exclude: usize) -> Vec<usize> {
        let mut picks = Vec::new();
        let mut guard = 0;
        while picks.len() < count && guard < 1000 {
            guard += 1;
            let r = (self.rng.next() * self.population.len() as f64).floor() as usize;
            if r == exclude || picks.contains(&r) {
                continue;
            }
            picks.push(r);
        }
        picks
    }

    /// The trial of member `i`, from the current population.
    fn make_trial(&mut self, engine: &Engine, free: &[usize], i: usize) -> Vec<f64> {
        let picks = self.pick_distinct(3, i);
        let mut donor = engine.start_nm.clone();
        for &j in free {
            donor[j] = self.population[picks[0]][j]
                + WEIGHT * (self.population[picks[1]][j] - self.population[picks[2]][j]);
        }
        let mut trial = self.population[i].clone();
        let forced = free[(self.rng.next() * free.len() as f64).floor() as usize];
        for &j in free {
            if self.rng.next() < CROSSOVER || j == forced {
                trial[j] = donor[j];
            }
        }
        engine.clamp(&trial)
    }

    pub(crate) fn step(&mut self, engine: &mut Engine) -> Result<(), RefineError> {
        let free = engine.free_positions();
        if free.is_empty() {
            engine.iterations += 1;
            return Ok(());
        }
        let size = self.population.len();
        let trials: Vec<Vec<f64>> = (0..size)
            .map(|i| self.make_trial(engine, &free, i))
            .collect();
        let merits = score_population(engine, &trials);
        let previous_best = engine.best_merit;
        for (i, trial) in trials.into_iter().enumerate() {
            if merits[i] <= self.merits[i] {
                self.population[i] = trial;
                self.merits[i] = merits[i];
            }
        }
        let mut best = 0;
        for p in 1..size {
            if self.merits[p] < self.merits[best] {
                best = p;
            }
        }
        self.best_index = best;
        engine.adopt(self.population[best].clone(), self.merits[best]);
        self.stall = if engine.best_merit < previous_best - 1e-15 {
            0
        } else {
            self.stall + 1
        };
        engine.iterations += 1;
        Ok(())
    }

    pub(crate) fn is_converged(&self, engine: &Engine) -> bool {
        engine.best_merit < engine.options.tolerance || self.stall >= STALL_LIMIT
    }
}
