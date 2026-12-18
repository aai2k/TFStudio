//! Needle optimization: a design grown by needle insertion against its merit rows (Tikhonravov,
//! Trubetskov and DeBell, Appl. Opt. 35, 5493 (1996); Sullivan and Dobrowolski, Appl. Opt. 35, 5484
//! (1996)).
//!
//! Each cycle scans every place a needle could go, in every material of the pool, for the needles
//! that lower the merit, refines the best few (a batch) with a needle put in at its best
//! thickness, and keeps the best refined design of the first batch that beats the design so far
//! by at least [`MIN_GAIN`](crate::MIN_GAIN) of its merit. A run ends on the layer limit, the
//! target merit, or when no needle helps, which is first met with one thicker restart before it
//! is taken at face value: a needle goes inside existing film, so a stack with next to no
//! material in it has nowhere to put one, and the run would report itself needle-optimal when it
//! is out of room. The restart refines a ladder of thicker copies of the design and goes on from
//! the best of them, keeping the design it stalled on to return if the continued run never
//! beats it.

use crate::candidate::{Tried, try_candidate};
use crate::candidate_merit::CandidateMerit;
use crate::error::SynthError;
use crate::grid::{merit_of, regrid_for};
use crate::hooks::{Activity, Observer, Restart, Seeded, Silent, Stop};
use crate::parallel::map_parallel;
use crate::parked::{refine_without_parked, without_wins};
use crate::refine::{MIN_GAIN, Refiner, Scored};
use crate::scan::{
    Candidate, EnvironmentScan, Scan, cull_marginal, order_candidates, scan_on_environments,
    scan_on_threads,
};
use tf_design::{Design, Layer, Side};
use tf_merit::{Kind, NeedleScanSpec, Operand, densify_for_run};
use tf_refine::Method;

/// Interior places per layer that a synthesis scans for a needle, evenly spaced: the needle
/// function repeats every half wave of depth, which is 105 nm in TiO2 at 500 nm, so four places
/// in a layer of 300 nm can step over a minimum and sixteen land 18 nm apart.
pub const INTRA_SAMPLES: usize = 16;

/// The thicknesses, as multiples, of the copies a thin-start restart tries.
const SCALE_LADDER: [f64; 4] = [2.0, 4.0, 8.0, 16.0];

/// A starting design a run may begin from: the layers of both coatings.
#[derive(Clone, Debug, PartialEq)]
pub struct Seed {
    pub name: String,
    pub front_layers: Vec<Layer>,
    pub back_layers: Vec<Layer>,
}

/// The settings of a needle run.
#[derive(Clone, Debug, PartialEq)]
pub struct NeedleSettings {
    /// The most layers a side may grow to.
    pub max_layers: usize,
    /// The merit at which the run stops; infinity stops it at its first accepted generation.
    pub target_merit: f64,
    /// The thickness step that probes each position, nm.
    pub delta_nm: f64,
    /// The thinnest a needle goes in, and the thinnest the refinement lets any layer get, nm.
    pub d_min_nm: f64,
    /// The refinement iterations after each insertion.
    pub refine_iterations: usize,
    /// The method that refines the stack after each insertion.
    pub inner_method: Method,
    /// How many batches of candidates a cycle refines before it moves on: 1 is fast, 2
    /// balanced, `usize::MAX` thorough.
    pub max_batches: usize,
    /// How many candidates are refined as one batch. The answer depends on it.
    pub batch_size: usize,
    /// How many threads the jobs of a cycle are spread over: the scans of the sides and slices of
    /// the pool, the candidates of a batch, the rungs of a restart and the seeds. The answer does
    /// not depend on it.
    pub threads: usize,
    /// How weak a candidate may be, beside the strongest of its scan, and still be tried: the
    /// fraction of the strongest predicted fall below which it is dropped. 0 tries every one.
    pub sensitivity_floor: f64,
    /// The best merit of the generations a run carries on from, which the first change of merit
    /// it reports is measured from; infinity for a run of its own.
    pub merit_before: f64,
    /// Starting designs to refine first, the run beginning from the best of them. Without any, it
    /// begins from the design it is given.
    pub seeds: Vec<Seed>,
}

impl Default for NeedleSettings {
    fn default() -> NeedleSettings {
        NeedleSettings {
            max_layers: 60,
            target_merit: 5e-4,
            delta_nm: 0.5,
            d_min_nm: 1.0,
            refine_iterations: 60,
            inner_method: Method::TrustRegionNewton,
            max_batches: 2,
            batch_size: 4,
            threads: 4,
            sensitivity_floor: 0.0,
            merit_before: f64::INFINITY,
            seeds: Vec::new(),
        }
    }
}

impl NeedleSettings {
    pub(crate) fn check(&self) -> Result<(), SynthError> {
        let bad = |what: &str| Err(SynthError::Settings(what.to_string()));
        if self.max_layers == 0 {
            return bad("maxLayers is a whole number of 1 or more");
        }
        if self.refine_iterations == 0 || self.batch_size == 0 || self.max_batches == 0 {
            return bad("the refinement iterations, batch size and batches are 1 or more");
        }
        if self.threads == 0 {
            return bad("threads is a whole number of 1 or more");
        }
        if !(self.delta_nm > 0.0 && self.d_min_nm > 0.0) {
            return bad("deltaNm and dMin are thicknesses in nm above 0");
        }
        if self.target_merit.is_nan() || self.target_merit < 0.0 {
            return bad("targetMF is a merit of 0 or more, or infinity");
        }
        if self.merit_before.is_nan() {
            return bad("the merit a run carries on from is a number, or infinity");
        }
        Ok(())
    }
}

/// How a needle run ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NeedleEnd {
    /// Every scanned side is at the limit, or the winning insertion would exceed it.
    MaxLayers,
    /// No needle lowers the merit, after the thicker restart.
    NeedleOptimal,
    /// The merit fell under the target.
    Target,
}

impl NeedleEnd {
    /// The name the app uses: `maxLayers`, `needleOptimal` or `target`.
    pub fn name(self) -> &'static str {
        match self {
            NeedleEnd::MaxLayers => "maxLayers",
            NeedleEnd::NeedleOptimal => "needleOptimal",
            NeedleEnd::Target => "target",
        }
    }
}

/// One accepted generation of a run.
#[derive(Clone, Debug)]
pub struct Generation {
    /// The generation's number in the run, from 1.
    pub number: usize,
    pub merit: f64,
    pub optical_merit: Option<f64>,
    /// The change of the merit from the best so far, none for the first.
    pub d_merit: Option<f64>,
    /// Whether this is the first generation after a thin-start restart, which can read worse
    /// than the one before it.
    pub rescued: bool,
    /// Whether this is the closing row of a final winner no accepted generation shows.
    pub closing: bool,
    /// The side of the needle that made it.
    pub side: Side,
    /// The layers on that side.
    pub layer_count: usize,
    /// The total thickness of both coatings, nm.
    pub total_nm: f64,
    /// The material of the needle, none for a closing row.
    pub inserted: Option<String>,
    pub front_layers: Vec<Layer>,
    pub back_layers: Vec<Layer>,
}

/// What a needle run came to.
#[derive(Clone, Debug)]
pub struct NeedleOutcome {
    pub end: NeedleEnd,
    /// The design the run ends on, none where it ended at once with nothing grown.
    pub design: Option<Design>,
    pub merit: Option<f64>,
    pub optical_merit: Option<f64>,
    pub generations: Vec<Generation>,
}

/// A design with the merit of the rows on the grid the run is on.
#[derive(Clone, Debug)]
struct Held {
    merit: f64,
    optical_merit: Option<f64>,
    front: Vec<Layer>,
    back: Vec<Layer>,
}

/// Scores the recipe-side positions of one material slice in every environment.
pub type EnvironmentNeedleProfile<'a> = dyn Fn(&Design, &[Operand], &NeedleScanSpec, f64, Stop<'_>) -> Result<Scan, SynthError>
    + Sync
    + 'a;

/// Environment calculations shared by a grouped needle run.
#[derive(Clone, Copy)]
pub struct NeedleEnvironments<'a> {
    pub merit: CandidateMerit<'a>,
    pub profile: &'a EnvironmentNeedleProfile<'a>,
}

/// The state a run carries from cycle to cycle.
struct Run<'a> {
    start: &'a Design,
    settings: &'a NeedleSettings,
    pool: &'a [String],
    rows: Vec<Operand>,
    environments: Option<NeedleEnvironments<'a>>,
    sides: Vec<Side>,
    best: Option<Held>,
    rescued: bool,
    pre_rescue: Option<Held>,
    mark_rescue: bool,
    number: usize,
    previous_best: f64,
    generations: Vec<Generation>,
    stop: Stop<'a>,
    observer: &'a mut dyn Observer,
}

fn side_of(design: &Design) -> Side {
    match design.surface_mode() {
        "back_only" => Side::Back,
        _ => Side::Front,
    }
}

pub(crate) fn layers_on(design: &Design, side: Side) -> &[Layer] {
    match side {
        Side::Front => &design.front_layers,
        Side::Back => &design.back_layers,
    }
}

pub(crate) fn total_nm(layers: &[Layer]) -> f64 {
    layers.iter().map(Layer::thickness_nm).sum()
}

/// The layers as a snapshot keeps them: id, material, thickness and lock.
pub(crate) fn snapshot(layers: &[Layer]) -> Vec<Layer> {
    layers
        .iter()
        .map(|l| {
            let mut copy = l.clone();
            copy.thickness_nm = Some(l.thickness_nm());
            copy.locked = Some(l.locked == Some(true));
            copy
        })
        .collect()
}

/// Whether two stacks are the same layers: ids, materials, thicknesses and locks.
fn same_layers(a: &[Layer], b: &[Layer]) -> bool {
    let key = |l: &Layer| {
        (
            l.id.clone(),
            l.material.clone(),
            l.thickness_nm(),
            l.locked == Some(true),
        )
    };
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| key(x) == key(y))
}

impl Run<'_> {
    /// The design of the starting design's media with the given layers.
    fn snap(&self, front: &[Layer], back: &[Layer]) -> Design {
        let mut design = self.start.clone();
        design.front_layers = snapshot(front);
        design.back_layers = snapshot(back);
        design
    }

    fn refiner(&self) -> Refiner<'_> {
        Refiner {
            rows: &self.rows,
            candidate_merit: self.environments.map(|env| env.merit),
            preview: None,
            method: self.settings.inner_method,
            d_min_nm: self.settings.d_min_nm,
            stop: self.stop,
        }
    }

    /// Ends the run where it has been asked to stop.
    fn check_stop(&self) -> Result<(), SynthError> {
        if self.stop.requested() {
            Err(SynthError::Stopped)
        } else {
            Ok(())
        }
    }

    /// The layers the run goes on from: the best design's, or the starting design's before a
    /// scan has set one.
    fn base_layers(&self) -> (Vec<Layer>, Vec<Layer>) {
        match &self.best {
            Some(best) => (best.front.clone(), best.back.clone()),
            None => (
                snapshot(&self.start.front_layers),
                snapshot(&self.start.back_layers),
            ),
        }
    }

    /// Moves the run onto `rows`: the best design, the design kept aside by a restart and the
    /// change of merit are scored again on it, so every later comparison is made on one grid.
    fn use_grid(&mut self, rows: Vec<Operand>) -> Result<(), SynthError> {
        self.rows = rows;
        let rescore = |design: &Design, held: &mut Held| -> Result<(), SynthError> {
            let (merit, optical) = score(&self.rows, design, self.environments, self.stop)?;
            held.merit = merit;
            if optical.is_some() {
                held.optical_merit = optical;
            }
            Ok(())
        };
        if let Some(best) = self.best.as_mut() {
            let design = {
                let mut d = self.start.clone();
                d.front_layers = snapshot(&best.front);
                d.back_layers = snapshot(&best.back);
                d
            };
            rescore(&design, best)?;
            self.previous_best = best.merit;
        }
        if let Some(kept) = self.pre_rescue.as_mut() {
            let mut d = self.start.clone();
            d.front_layers = snapshot(&kept.front);
            d.back_layers = snapshot(&kept.back);
            rescore(&d, kept)?;
        }
        Ok(())
    }

    /// Moves the run onto a finer grid where the design about to be worked on has outgrown the
    /// one it samples on.
    fn regrid_if_grown(&mut self, front: &[Layer], back: &[Layer]) -> Result<(), SynthError> {
        let design = self.snap(front, back);
        if let Some(rows) = regrid_for(&self.rows, &design) {
            self.use_grid(rows)?;
        }
        Ok(())
    }

    /// Moves the run onto the grid `front` and `back` need, grown from `base`: a grid the run
    /// held before it sampled for a thicker design than the one it goes on with. Unlike
    /// [`Run::regrid_if_grown`] this can lower the sample counts.
    fn regrid_from(
        &mut self,
        base: Vec<Operand>,
        front: &[Layer],
        back: &[Layer],
    ) -> Result<(), SynthError> {
        let design = self.snap(front, back);
        let rows = regrid_for(&base, &design).unwrap_or(base);
        if rows != self.rows {
            self.use_grid(rows)?;
        }
        Ok(())
    }

    /// The change of the merit from the best so far, which then follows the new merit down.
    fn step_from_best(&mut self, merit: f64) -> Option<f64> {
        let d = (self.previous_best != f64::INFINITY).then_some(merit - self.previous_best);
        self.previous_best = self.previous_best.min(merit);
        d
    }

    /// Records the generation `best` now holds.
    fn record_generation(&mut self, optical_merit: Option<f64>, side: Side, inserted: String) {
        let best = self.best.clone().expect("a best design");
        self.number += 1;
        let active = match side {
            Side::Front => best.front.len(),
            Side::Back => best.back.len(),
        };
        let d_merit = self.step_from_best(best.merit);
        self.generations.push(Generation {
            number: self.number,
            merit: best.merit,
            optical_merit,
            d_merit,
            rescued: self.mark_rescue,
            closing: false,
            side,
            layer_count: active,
            total_nm: total_nm(&best.front) + total_nm(&best.back),
            inserted: Some(inserted),
            front_layers: snapshot(&best.front),
            back_layers: snapshot(&best.back),
        });
        self.mark_rescue = false;
        self.report_last_generation();
    }

    /// Tells the observer of the generation just recorded.
    fn report_last_generation(&mut self) {
        if let Some(last) = self.generations.last() {
            self.observer.generation(last);
        }
    }

    /// A smart seed or the design a restart kept aside can be the run's final winner with no
    /// accepted generation showing it: such a winner is recorded as the closing row, so a
    /// history, its best row and the design the run ends on all agree. One a row already shows
    /// is not recorded twice.
    fn record_final_winner(&mut self, winner: &Held, rescued_return: bool) {
        let represented = self.generations.iter().any(|g| {
            (g.merit - winner.merit).abs() < 1e-12
                && same_layers(&g.front_layers, &snapshot(&winner.front))
                && same_layers(&g.back_layers, &snapshot(&winner.back))
        });
        if represented {
            return;
        }
        self.number += 1;
        let side = self.sides.first().copied().unwrap_or(Side::Front);
        let (front, back) = (snapshot(&winner.front), snapshot(&winner.back));
        let d_merit = self.step_from_best(winner.merit);
        self.generations.push(Generation {
            number: self.number,
            merit: winner.merit,
            optical_merit: winner.optical_merit,
            d_merit,
            rescued: rescued_return,
            closing: true,
            side,
            layer_count: match side {
                Side::Front => front.len(),
                Side::Back => back.len(),
            },
            total_nm: total_nm(&front) + total_nm(&back),
            inserted: None,
            front_layers: front,
            back_layers: back,
        });
        self.report_last_generation();
    }
}

fn score(
    rows: &[Operand],
    design: &Design,
    environments: Option<NeedleEnvironments<'_>>,
    stop: Stop<'_>,
) -> Result<(f64, Option<f64>), SynthError> {
    match environments {
        Some(env) => env
            .merit
            .score(design, rows, stop)
            .map(|(mf, omf)| (mf, Some(omf))),
        None => merit_of(rows, design).map(|mf| (mf, None)),
    }
}

fn scan_candidates(
    run: &Run<'_>,
    design: &Design,
    sides: &[Side],
) -> Result<Vec<Candidate>, SynthError> {
    let settings = run.settings;
    let base_scan = |rows: &[Operand]| {
        scan_on_threads(
            rows,
            design,
            sides,
            run.pool,
            settings.delta_nm,
            settings.d_min_nm,
            settings.threads,
        )
    };
    let Some(env) = run.environments else {
        return base_scan(&run.rows);
    };
    scan_on_environments(
        &run.rows,
        design,
        sides,
        run.pool,
        EnvironmentScan {
            profile: env.profile,
            delta_nm: settings.delta_nm,
            d_min_nm: settings.d_min_nm,
            threads: settings.threads,
            stop: run.stop,
        },
    )
}

/// The scan of every side that has room, the improving needles best first.
enum Scanned {
    Done(NeedleEnd),
    Queue(Vec<Candidate>),
}

fn scan_cycle(run: &mut Run<'_>) -> Result<Scanned, SynthError> {
    let (front, back) = run.base_layers();
    let remaining: Vec<Side> = run
        .sides
        .iter()
        .copied()
        .filter(|side| {
            let held = match side {
                Side::Front => front.len(),
                Side::Back => back.len(),
            };
            held < run.settings.max_layers
        })
        .collect();
    if remaining.is_empty() {
        return Ok(Scanned::Done(NeedleEnd::MaxLayers));
    }
    run.observer.activity(&Activity::Scanning { side: None });
    let snap = run.snap(&front, &back);
    run.check_stop()?;
    let candidates = scan_candidates(run, &snap, &remaining)?;
    run.check_stop()?;
    if run.best.is_none() {
        // The start's full merit, thickness rows included: candidates are accepted on full
        // merits, while the scan's own merit leaves those rows out.
        let (merit, optical_merit) = score(&run.rows, &snap, run.environments, run.stop)?;
        run.best = Some(Held {
            merit,
            optical_merit,
            front,
            back,
        });
    }
    let mut queue: Vec<Candidate> = candidates
        .into_iter()
        .filter(|c| c.d_merit < 0.0 && c.can_insert(layers_on(&snap, c.side)))
        .collect();
    order_candidates(&mut queue);
    let queue = cull_marginal(queue, run.settings.sensitivity_floor);
    if queue.is_empty() {
        return Ok(Scanned::Done(NeedleEnd::NeedleOptimal));
    }
    Ok(Scanned::Queue(queue))
}

/// What the refine phase of a cycle came to.
enum Phase {
    Accepted,
    NoneAccepted,
    Ended(NeedleEnd),
}

/// Takes the batch's best candidate as the new best design when it beats the best so far.
fn accept_best(
    run: &mut Run<'_>,
    batch: &[Candidate],
    results: Vec<Tried>,
) -> Result<Option<Phase>, SynthError> {
    let best_merit = run.best.as_ref().map_or(f64::INFINITY, |b| b.merit);
    let mut pick: Option<usize> = None;
    for (i, r) in results.iter().enumerate() {
        let after = r.scored.merit;
        if !after.is_nan() && pick.is_none_or(|p| after < results[p].scored.merit) {
            pick = Some(i);
        }
    }
    let Some(pick) = pick else { return Ok(None) };
    let beats = results[pick].scored.merit < best_merit * (1.0 - MIN_GAIN);
    if !beats {
        return Ok(None);
    }
    let mut chosen = results.into_iter().nth(pick).expect("a result");
    // Tried without the layers its refinement parked on the floor, with half the iterations: one
    // such job per generation, not one per candidate.
    let design = run.snap(
        &chosen.scored.design.front_layers,
        &chosen.scored.design.back_layers,
    );
    let half = (run.settings.refine_iterations / 2).max(1);
    if let Some(without) = refine_without_parked(&run.refiner(), &design, chosen.side, half)?
        && without_wins(chosen.scored.merit, without.scored.merit)
    {
        chosen.scored = without.scored;
    }
    let scored = chosen.scored;
    let candidate_side = batch[pick].side;
    if layers_on(&scored.design, candidate_side).len() > run.settings.max_layers {
        // Near the cap, weaker needles can repeat insertions that cleanup removes.
        return Ok(Some(Phase::Ended(NeedleEnd::MaxLayers)));
    }
    run.best = Some(Held {
        merit: scored.merit,
        optical_merit: Some(scored.optical_merit),
        front: scored.design.front_layers.clone(),
        back: scored.design.back_layers.clone(),
    });
    run.record_generation(
        Some(scored.optical_merit),
        candidate_side,
        batch[pick].material.clone(),
    );
    let merit = run.best.as_ref().map(|b| b.merit).unwrap_or(f64::INFINITY);
    if merit < run.settings.target_merit {
        return Ok(Some(Phase::Ended(NeedleEnd::Target)));
    }
    Ok(Some(Phase::Accepted))
}

/// Refines up to `max_batches` batches of the top candidates, accepting the first batch whose
/// best beats the design so far. Keeping the best of the top few, rather than the first that
/// improves in the order of predicted fall, is not the answer a one-at-a-time run gives.
fn refine_batches(run: &mut Run<'_>, queue: &[Candidate]) -> Result<Phase, SynthError> {
    let mut batches = 0;
    let mut i = 0;
    while i < queue.len() && batches < run.settings.max_batches {
        let batch = &queue[i..queue.len().min(i + run.settings.batch_size)];
        run.check_stop()?;
        run.observer.activity(&Activity::RefiningCandidates {
            count: batch.len(),
            side: None,
        });
        let best = run.best.as_ref().expect("a best design");
        let snap = run.snap(&best.front, &best.back);
        let refiner = Refiner {
            preview: run.observer.candidate_preview(),
            ..run.refiner()
        };
        let iterations = run.settings.refine_iterations;
        let results = map_parallel(batch, run.settings.threads, |candidate| {
            try_candidate(&refiner, &snap, candidate, iterations, 0)
        })
        .into_iter()
        .collect::<Result<Vec<_>, _>>()?;
        if let Some(outcome) = accept_best(run, batch, results)? {
            return Ok(outcome);
        }
        i += run.settings.batch_size;
        batches += 1;
    }
    Ok(Phase::NoneAccepted)
}

fn thicker_starts(run: &Run<'_>, front: &[Layer], back: &[Layer]) -> Vec<(f64, Design)> {
    let adjust_front = run.sides.contains(&Side::Front);
    let adjust_back = run.sides.contains(&Side::Back) || run.start.surface_mode() == "symmetric";
    let growable = |layers: &[Layer]| {
        layers
            .iter()
            .any(|l| l.locked != Some(true) && l.thickness_nm() > 0.0)
    };
    if !(adjust_front && growable(front) || adjust_back && growable(back)) {
        return Vec::new();
    }
    SCALE_LADDER
        .into_iter()
        .map(|factor| {
            let mut trial = run.snap(front, back);
            for (layers, adjust) in [
                (&mut trial.front_layers, adjust_front),
                (&mut trial.back_layers, adjust_back),
            ] {
                if adjust {
                    for layer in layers.iter_mut().filter(|l| l.locked != Some(true)) {
                        layer.thickness_nm = Some(layer.thickness_nm() * factor);
                    }
                }
            }
            (factor, trial)
        })
        .collect()
}

/// Tries one thicker start the first time the run gives up. Whether the loop goes on from the
/// thickened design.
///
/// The ladder of copies is refined and the best taken even where its merit is worse than the
/// design the run stalled on: the point is the room it has to grow, not the merit it starts at.
/// The design held when the restart starts is kept aside, so the run can only match or improve
/// the answer it was called on.
fn thin_start_rescue(run: &mut Run<'_>) -> Result<bool, SynthError> {
    if run.rescued {
        return Ok(false);
    }
    run.rescued = true;
    let (front, back) = run.base_layers();
    let rungs = thicker_starts(run, &front, &back);
    let Some((_, thickest)) = rungs.last() else {
        return Ok(false);
    };
    // Every rung is scored on a grid fine enough for the thickest one, so a thick rung cannot
    // win on fringes that fall between samples. The run then goes on with the grid the design it
    // keeps needs.
    let before = run.rows.clone();
    run.regrid_if_grown(&thickest.front_layers, &thickest.back_layers)?;
    let mut picked: Option<(Scored, f64)> = None;
    run.observer.activity(&Activity::RescueTrying {
        count: SCALE_LADDER.len(),
    });
    run.check_stop()?;
    let refiner = run.refiner();
    let iterations = run.settings.refine_iterations;
    let refined = map_parallel(&rungs, run.settings.threads, |(_, design)| {
        refiner.engine(design, iterations).map(|engine| Scored {
            design: engine.design(design),
            merit: engine.merit(),
            optical_merit: engine.optical_merit(),
        })
    });
    for ((factor, _), scored) in rungs.iter().zip(refined) {
        let scored = scored?;
        if picked.as_ref().is_none_or(|(p, _)| scored.merit < p.merit) {
            picked = Some((scored, *factor));
        }
    }
    let Some((result, factor)) = picked else {
        run.regrid_from(before, &front, &back)?;
        return Ok(false);
    };
    let best = run.best.clone().expect("a best design");
    run.pre_rescue = Some(Held {
        merit: best.merit,
        optical_merit: best.optical_merit,
        front: front.clone(),
        back: back.clone(),
    });
    let held = Held {
        merit: result.merit,
        optical_merit: Some(result.optical_merit),
        front: result.design.front_layers.clone(),
        back: result.design.back_layers.clone(),
    };
    run.best = Some(held.clone());
    run.regrid_from(before, &held.front, &held.back)?;
    // The accept rule compares against `best`, so the baseline of the change follows it to the
    // design the run now continues from; the next accepted generation is the first from the
    // thicker start and can read worse than the one before it, which its row says.
    let merit = run.best.as_ref().map_or(f64::INFINITY, |b| b.merit);
    run.previous_best = merit;
    run.mark_rescue = true;
    run.observer.restarted(&Restart {
        factor,
        total_nm: total_nm(&held.front) + total_nm(&held.back),
        merit,
        front_layers: snapshot(&held.front),
        back_layers: snapshot(&held.back),
    });
    Ok(true)
}

/// Grows `design` by needle insertion against `rows` (the merit rows: disabled rows and the rows
/// of thickness limits MNT and MXT are left out, for a refinement run afterwards).
///
/// The pool is the ids of the materials a needle may be made of. Needles are scanned on the
/// coating the surface mode optimizes, both coatings of a design with independent sides.
pub fn run_needle(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &NeedleSettings,
) -> Result<NeedleOutcome, SynthError> {
    run_needle_with(design, rows, pool, settings, Stop::never(), &mut Silent)
}

/// [`run_needle`] that tells `observer` what it does as it goes and ends in
/// [`SynthError::Stopped`] once `stop` is set, between the iterations of a refinement and the
/// steps of a cycle. The generations it had accepted by then were reported.
pub fn run_needle_with(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &NeedleSettings,
    stop: Stop<'_>,
    observer: &mut dyn Observer,
) -> Result<NeedleOutcome, SynthError> {
    run_needle_on(design, rows, pool, settings, None, stop, observer)
}

/// Grows a recipe by scoring needle scans, thickness searches and refinement on its environments.
pub fn run_needle_in_environments(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &NeedleSettings,
    environments: NeedleEnvironments<'_>,
    stop: Stop<'_>,
    observer: &mut dyn Observer,
) -> Result<NeedleOutcome, SynthError> {
    run_needle_on(
        design,
        rows,
        pool,
        settings,
        Some(environments),
        stop,
        observer,
    )
}

fn run_needle_on(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &NeedleSettings,
    environments: Option<NeedleEnvironments<'_>>,
    stop: Stop<'_>,
    observer: &mut dyn Observer,
) -> Result<NeedleOutcome, SynthError> {
    settings.check()?;
    // A run fits the enabled rows that are not thickness limits: an active limit can wipe out
    // every improving candidate and end the run as needle-optimal too early.
    let enabled: Vec<Operand> = rows
        .iter()
        .filter(|op| op.enabled && !matches!(op.kind, Kind::Constraint { .. }))
        .cloned()
        .collect();
    if enabled.is_empty() {
        return Err(SynthError::NoRows);
    }
    if pool.is_empty() {
        return Err(SynthError::NoMaterials);
    }
    let (enabled, environments) = match environments {
        Some(env) => match env.merit.base_rows(design, &enabled, stop)? {
            Some(base) => (base, None),
            None => (enabled, Some(env)),
        },
        None => (enabled, None),
    };
    let rows = densify_for_run(enabled, design);
    let sides = if design.surface_mode() == "both_independent" {
        vec![Side::Front, Side::Back]
    } else {
        vec![side_of(design)]
    };
    let mut run = Run {
        start: design,
        settings,
        pool,
        rows,
        environments,
        sides,
        best: None,
        rescued: false,
        pre_rescue: None,
        mark_rescue: false,
        number: 0,
        previous_best: settings.merit_before,
        generations: Vec::new(),
        stop,
        observer,
    };
    smart_seed(&mut run)?;
    let end = cycle_until_end(&mut run)?;
    Ok(finish(run, end))
}

/// Refines every seed, as the run refines each rung of a thin-start restart, and begins from the
/// best of them.
fn smart_seed(run: &mut Run<'_>) -> Result<(), SynthError> {
    let settings = run.settings;
    let designs: Vec<Design> = settings
        .seeds
        .iter()
        .filter(|seed| seed.preserves_locked_layers(run.start))
        .map(|seed| run.snap(&seed.front_layers, &seed.back_layers))
        .collect();
    if designs.is_empty() {
        return Ok(());
    }
    run.observer.activity(&Activity::SmartSeeding {
        count: designs.len(),
    });
    run.check_stop()?;
    let mut picked: Option<Scored> = None;
    let refiner = run.refiner();
    let refined = map_parallel(&designs, settings.threads, |design| {
        refiner
            .engine(design, settings.refine_iterations)
            .map(|engine| Scored {
                design: engine.design(design),
                merit: engine.merit(),
                optical_merit: engine.optical_merit(),
            })
    });
    for scored in refined {
        let scored = scored?;
        if picked.as_ref().is_none_or(|p| scored.merit < p.merit) {
            picked = Some(scored);
        }
    }
    if let Some(result) = picked {
        let held = Held {
            merit: result.merit,
            optical_merit: Some(result.optical_merit),
            front: result.design.front_layers.clone(),
            back: result.design.back_layers.clone(),
        };
        run.observer.seeded(&Seeded {
            merit: held.merit,
            front_layers: snapshot(&held.front),
            back_layers: snapshot(&held.back),
        });
        run.best = Some(held);
    }
    Ok(())
}

/// One scan and refine cycle: the end of the run, or none to keep cycling.
fn run_cycle(run: &mut Run<'_>) -> Result<Option<NeedleEnd>, SynthError> {
    let (front, back) = run.base_layers();
    run.regrid_if_grown(&front, &back)?;
    let queue = match scan_cycle(run)? {
        Scanned::Done(end) => return Ok(Some(end)),
        Scanned::Queue(queue) => queue,
    };
    Ok(match refine_batches(run, &queue)? {
        Phase::Ended(end) => Some(end),
        Phase::Accepted => None,
        Phase::NoneAccepted => Some(NeedleEnd::NeedleOptimal),
    })
}

fn cycle_until_end(run: &mut Run<'_>) -> Result<NeedleEnd, SynthError> {
    loop {
        run.check_stop()?;
        match run_cycle(run)? {
            None => continue,
            Some(NeedleEnd::NeedleOptimal) if thin_start_rescue(run)? => continue,
            Some(end) => return Ok(end),
        }
    }
}

/// The run ended on its own. A thin-start restart continues from a thicker design even when that
/// design starts out worse, so the run ends on whichever of the two is lower.
fn finish(mut run: Run<'_>, end: NeedleEnd) -> NeedleOutcome {
    let best = run.best.clone();
    let kept = run.pre_rescue.clone();
    let rescued_return = matches!((&kept, &best), (Some(k), Some(b)) if k.merit < b.merit);
    let Some(winner) = (if rescued_return { kept } else { best }) else {
        return NeedleOutcome {
            end,
            design: None,
            merit: None,
            optical_merit: None,
            generations: run.generations,
        };
    };
    run.record_final_winner(&winner, rescued_return);
    let design = {
        let mut d = run.start.clone();
        d.front_layers = winner.front.clone();
        d.back_layers = winner.back.clone();
        d
    };
    NeedleOutcome {
        end,
        design: Some(design),
        merit: Some(winner.merit),
        optical_merit: winner.optical_merit,
        generations: run.generations,
    }
}

#[cfg(test)]
mod restart_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::AtomicBool;

    fn design() -> Design {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        design
    }

    fn settings() -> NeedleSettings {
        NeedleSettings {
            max_layers: 3,
            target_merit: 1e-6,
            refine_iterations: 12,
            batch_size: 3,
            ..NeedleSettings::default()
        }
    }

    fn pool() -> Vec<String> {
        vec!["builtin:MgF2".into(), "builtin:TiO2".into()]
    }

    #[derive(Default)]
    struct Heard {
        activities: Vec<Activity>,
        generations: Vec<usize>,
    }

    impl Observer for Heard {
        fn activity(&mut self, activity: &Activity) {
            self.activities.push(activity.clone());
        }
        fn generation(&mut self, generation: &Generation) {
            self.generations.push(generation.number);
        }
    }

    #[test]
    fn an_observer_hears_every_generation_the_run_ends_with() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let mut heard = Heard::default();
        let out = run_needle_with(
            &design,
            &rows,
            &pool(),
            &settings(),
            Stop::never(),
            &mut heard,
        )
        .unwrap();
        let numbers: Vec<usize> = out.generations.iter().map(|g| g.number).collect();
        assert!(!numbers.is_empty());
        assert_eq!(heard.generations, numbers);
        assert_eq!(
            heard.activities.first(),
            Some(&Activity::Scanning { side: None })
        );
        assert!(
            heard
                .activities
                .iter()
                .any(|a| matches!(a, Activity::RefiningCandidates { count, .. } if *count >= 1))
        );
    }

    #[test]
    fn the_answer_is_the_same_for_any_number_of_threads() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let pool: Vec<String> = vec![
            "builtin:MgF2".into(),
            "builtin:TiO2".into(),
            "builtin:SiO2".into(),
        ];
        // The answer without the ids of the layers, which come from the clock.
        let stack = |layers: &[Layer]| -> Vec<(Option<String>, f64)> {
            layers
                .iter()
                .map(|l| (l.material.clone(), l.thickness_nm()))
                .collect()
        };
        let run = |threads: usize| {
            let settings = NeedleSettings {
                threads,
                ..settings()
            };
            let out = run_needle(&design, &rows, &pool, &settings).unwrap();
            let generations: Vec<_> = out
                .generations
                .iter()
                .map(|g| {
                    (
                        g.number,
                        g.merit,
                        g.inserted.clone(),
                        stack(&g.front_layers),
                    )
                })
                .collect();
            let end = out.design.map(|d| stack(&d.front_layers));
            (out.end, out.merit, generations, end)
        };
        let one = run(1);
        assert!(!one.2.is_empty());
        assert_eq!(run(2), one);
        assert_eq!(run(7), one);
    }

    #[test]
    fn a_run_carrying_on_measures_its_first_change_from_the_merit_before() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let own = run_needle(&design, &rows, &pool(), &settings()).unwrap();
        assert_eq!(own.generations[0].d_merit, None);
        let carried = NeedleSettings {
            merit_before: 0.5,
            ..settings()
        };
        let out = run_needle(&design, &rows, &pool(), &carried).unwrap();
        let first = &out.generations[0];
        assert_eq!(first.d_merit, Some(first.merit - 0.5));
    }

    #[test]
    fn a_stop_ends_the_run_without_an_answer() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let flag = AtomicBool::new(true);
        let result = run_needle_with(
            &design,
            &rows,
            &pool(),
            &settings(),
            Stop::when(&flag),
            &mut Silent,
        );
        assert!(matches!(result, Err(SynthError::Stopped)));
    }
}
