//! The synthesis of the optimizer benchmark: a needle loop and a gradual evolution loop of its own,
//! simpler than the windows' runs, and the ranking of the quarter- and half-wave seeds the
//! benchmark sets beside them.
//!
//! Each step scans the front coating for needles that lower the optical merit (the analytic
//! needle function, Tikhonravov, Trubetskov and DeBell, Appl. Opt. 35, 5493 (1996)), and tries
//! them strongest first: each is put in at the thickness that lowers the merit most near the
//! floor, the design refined for a fixed number of iterations and its layers under the floor
//! dropped, and the first that lowers the merit is kept. Where none does, needle optimization
//! ends; gradual evolution instead puts a layer of the floor thickness at the entrance or the exit
//! of the coating, wherever it raises the merit least (Sullivan and Dobrowolski, Appl. Opt. 35,
//! 5484 (1996)), and ends after [`FORCED_PATIENCE`] such steps in a row bring no new best.
//!
//! Units: thicknesses in nm, merit dimensionless.

use crate::error::SynthError;
use crate::hooks::Stop;
use crate::parked::remove_redundant_layers;
use crate::refine::Scored;
use crate::scan::{
    needle_profile, optical_merit, optimal_needle_thickness_within, scan_insertions,
};
use std::cmp::Ordering;
use std::time::{Duration, Instant};
use tf_design::{Design, Side, cleanup_layers};
use tf_merit::Operand;
use tf_refine::{Engine, Method, Options};

/// The needle the scan differences with, nm.
const SCAN_DELTA_NM: f64 = 0.5;

/// The places the scan tries inside each layer.
const SCAN_INSIDE: usize = 4;

/// The thickest needle the thickness search goes to, nm.
const NEEDLE_MAX_NM: f64 = 500.0;

/// The smallest fall of the merit that counts: a candidate is kept, and a design is a new best,
/// only if it lowers the merit by more than this.
const GAIN: f64 = 1e-9;

/// The forced steps in a row without a new best after which gradual evolution ends.
pub const FORCED_PATIENCE: usize = 6;

/// The settings of a benchmark synthesis.
#[derive(Clone, Debug, PartialEq)]
pub struct BenchSettings {
    /// Gradual evolution: a forced insertion wherever no needle improves the design. Without it
    /// the run is needle optimization and ends there.
    pub forced: bool,
    /// The thinnest layer kept, nm, and the thickness of a forced insertion and of the thinnest
    /// needle.
    pub d_min_nm: f64,
    /// The method that refines each candidate.
    pub method: Method,
    /// The iterations each refinement is given; it ends sooner where the method converges.
    pub refine_iterations: usize,
    /// The time after which the run starts no new step and tries no new candidate.
    pub budget: Duration,
    /// The run ends once the design has this many layers.
    pub max_layers: usize,
    pub max_steps: usize,
    /// Whether the best design has its redundant layers taken out at the end, a removal kept
    /// while the merit rises by no more than `consolidate_tolerance` of the best merit.
    pub consolidate: bool,
    pub consolidate_tolerance: f64,
}

/// A new best design of a benchmark synthesis, as it is found.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BenchTick {
    pub merit: f64,
    /// The layers of the front coating.
    pub layers: usize,
    /// The steps taken before this one.
    pub steps: usize,
    pub elapsed: Duration,
}

/// The end of a benchmark synthesis: the best design, its optical merit, the steps taken and the
/// time from the refined start.
#[derive(Clone, Debug)]
pub struct BenchOutcome {
    pub design: Design,
    pub merit: f64,
    pub steps: usize,
    pub elapsed: Duration,
}

/// `design` refined by `method` for at most `iterations` iterations, its front layers under the
/// floor dropped and neighbours of one material merged, with its optical merit.
fn refine_prune(
    design: &Design,
    rows: &[Operand],
    d_min_nm: f64,
    iterations: usize,
    method: Method,
    stop: Stop<'_>,
) -> Result<Scored, SynthError> {
    let options = Options {
        method,
        min_thickness_nm: d_min_nm,
        max_iterations: iterations,
        cg_persistent: false,
        cg_half_wave_probe: false,
        ..Options::default()
    };
    let mut engine = Engine::new(design, rows, options)?;
    let mut done = 0;
    while done < iterations && !engine.is_converged() {
        if stop.requested() {
            return Err(SynthError::Stopped);
        }
        engine.step()?;
        done += 1;
    }
    let mut out = engine.design(design);
    out.front_layers = cleanup_layers(&out.front_layers, d_min_nm);
    let merit = optical_merit(&out, rows)?;
    Ok(Scored {
        design: out,
        merit,
        optical_merit: merit,
    })
}

/// What a run holds between steps.
struct Run<'a> {
    rows: &'a [Operand],
    pool: &'a [String],
    settings: &'a BenchSettings,
    stop: Stop<'a>,
    started: Instant,
    work: Scored,
    best: Scored,
    forced_in_a_row: usize,
    steps: usize,
}

impl Run<'_> {
    fn out_of_time(&self) -> bool {
        self.started.elapsed() >= self.settings.budget
    }

    fn refine(&self, design: &Design, iterations: usize) -> Result<Scored, SynthError> {
        let s = self.settings;
        refine_prune(
            design, self.rows, s.d_min_nm, iterations, s.method, self.stop,
        )
    }

    /// The needles of the work design that lower the optical merit, the strongest first.
    fn queue(&self) -> Result<Vec<crate::scan::Candidate>, SynthError> {
        let scan = needle_profile(
            self.rows,
            &self.work.design,
            Side::Front,
            self.pool,
            SCAN_DELTA_NM,
            0.0,
            SCAN_INSIDE,
        )?;
        let mut queue: Vec<_> = scan
            .candidates
            .into_iter()
            .filter(|c| c.d_merit < 0.0)
            .collect();
        queue.sort_by(|a, b| a.d_merit.partial_cmp(&b.d_merit).unwrap_or(Ordering::Equal));
        Ok(queue)
    }

    /// Tries the needles of `queue` in turn and keeps the first whose refined design lowers the
    /// merit; false where none does.
    fn accept_needle(
        &mut self,
        queue: &[crate::scan::Candidate],
        on_best: &mut dyn FnMut(&BenchTick),
    ) -> Result<bool, SynthError> {
        let d_min_nm = self.settings.d_min_nm;
        for candidate in queue {
            if self.out_of_time() {
                break;
            }
            let d = optimal_needle_thickness_within(
                self.rows,
                &self.work.design,
                candidate,
                d_min_nm,
                NEEDLE_MAX_NM,
            );
            let d = if d.is_nan() || d < d_min_nm {
                d_min_nm
            } else {
                d
            };
            let design = candidate.insert(&self.work.design, d);
            let result = self.refine(&design, self.settings.refine_iterations)?;
            if result.merit < self.work.merit - GAIN {
                self.work = result;
                self.note_best(on_best);
                return Ok(true);
            }
        }
        Ok(false)
    }

    fn note_best(&mut self, on_best: &mut dyn FnMut(&BenchTick)) {
        if self.work.merit >= self.best.merit - GAIN {
            return;
        }
        self.best = self.work.clone();
        self.forced_in_a_row = 0;
        on_best(&BenchTick {
            merit: self.best.merit,
            layers: self.best.design.front_layers.len(),
            steps: self.steps,
            elapsed: self.started.elapsed(),
        });
    }

    /// The forced step: a layer of the floor thickness where it raises the merit least, the first
    /// of equals. False where there is no place for one, or where this is a forced step too many
    /// in a row without a new best.
    fn force_layer(&mut self) -> Result<bool, SynthError> {
        let d_min_nm = self.settings.d_min_nm;
        let (insertions, _) = scan_insertions(
            self.rows,
            &self.work.design,
            Side::Front,
            self.pool,
            d_min_nm,
        )?;
        let Some(first) = insertions.first() else {
            return Ok(false);
        };
        let chosen = insertions.iter().fold(first, |best, c| {
            if c.merit_after < best.merit_after {
                c
            } else {
                best
            }
        });
        let mut design =
            self.work
                .design
                .with_needle(Side::Front, chosen.position, &chosen.material, d_min_nm);
        design.front_layers = cleanup_layers(&design.front_layers, d_min_nm);
        self.work = Scored {
            design,
            merit: chosen.merit_after,
            optical_merit: chosen.merit_after,
        };
        self.forced_in_a_row += 1;
        Ok(self.forced_in_a_row <= FORCED_PATIENCE)
    }
}

/// Grows the front coating of `start` against `rows` from the materials of `pool`: needle
/// optimization, or with `settings.forced` gradual evolution. `on_best` hears each new best
/// design. The time and the budget run from the end of the refinement of the start. Ends in
/// [`SynthError::Stopped`] once `stop` is set.
pub fn run_bench_synthesis(
    start: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &BenchSettings,
    stop: Stop<'_>,
    on_best: &mut dyn FnMut(&BenchTick),
) -> Result<BenchOutcome, SynthError> {
    let s = settings;
    let first = refine_prune(start, rows, s.d_min_nm, s.refine_iterations, s.method, stop)?;
    let mut run = Run {
        rows,
        pool,
        settings,
        stop,
        started: Instant::now(),
        work: first.clone(),
        best: first,
        forced_in_a_row: 0,
        steps: 0,
    };
    while run.steps < s.max_steps && !run.out_of_time() {
        if run.work.design.front_layers.len() >= s.max_layers {
            break;
        }
        let queue = run.queue()?;
        if run.accept_needle(&queue, on_best)? {
            run.steps += 1;
            continue;
        }
        if !s.forced || !run.force_layer()? {
            break;
        }
        run.steps += 1;
    }
    if s.consolidate && run.best.design.front_layers.len() > 1 {
        let refine = |d: &Design, n: usize| run.refine(d, n);
        run.best = remove_redundant_layers(
            &refine,
            &run.best.design,
            Side::Front,
            s.d_min_nm,
            s.consolidate_tolerance,
            1,
            s.refine_iterations,
        )?
        .scored;
    }
    Ok(BenchOutcome {
        merit: run.best.merit,
        design: run.best.design,
        steps: run.steps,
        elapsed: run.started.elapsed(),
    })
}

/// The best of `seeds` against `rows`: each refined by `method` for at most `iterations`
/// iterations, with its layers under `d_min_nm` dropped, and the one of lowest optical merit
/// kept, the first of equals. None where there is no seed.
pub fn rank_bench_seeds(
    seeds: &[Design],
    rows: &[Operand],
    d_min_nm: f64,
    method: Method,
    iterations: usize,
    stop: Stop<'_>,
) -> Result<Option<Scored>, SynthError> {
    let mut ranked = seeds
        .iter()
        .map(|seed| refine_prune(seed, rows, d_min_nm, iterations, method, stop))
        .collect::<Result<Vec<_>, _>>()?;
    ranked.sort_by(|a, b| a.merit.partial_cmp(&b.merit).unwrap_or(Ordering::Equal));
    Ok(ranked.into_iter().next())
}
