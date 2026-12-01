//! Gradual evolution: a design grown by needle insertion with forced increases of total optical
//! thickness between needle optimizations (Tikhonravov, Trubetskov and DeBell, Appl. Opt. 46, 704
//! (2007)).
//!
//! Each cycle scans every scanned side for improving needles and refines the best few; when none
//! helps, a structural step moves the design on: first the design without the layers parked on
//! the thickness floor, if that is a new best; then a forced step (a layer of the floor thickness
//! at the entrance or the exit, which raises the total optical thickness: the merit typically
//! rises, and the needle optimization that follows recovers it) or, at the layer limit, a swap
//! that takes out the layer whose removal costs least. A step that led nowhere is not taken
//! again from the same stack. The run ends on the target merit, the budget of forced steps and
//! swaps, or when no step is left, and the best design is consolidated.

use crate::candidate::{Tried, try_candidate};
use crate::error::SynthError;
use crate::grid::{merit_of, regrid_for};
use crate::hooks::{Activity, Observer, Report, RowInfo, Silent, Stop};
use crate::needle::{NeedleEnvironments, Seed, layers_on, snapshot as snapshot_layers, total_nm};
use crate::parallel::map_parallel;
use crate::parked::{refine_without_parked, remove_redundant_layers, remove_weakest_layer};
use crate::refine::{Refiner, Scored};
use crate::scan::{
    Candidate, EnvironmentScan, Place, cull_marginal, order_candidates, scan_insertions,
    scan_insertions_by, scan_on_environments, scan_on_threads,
};
use tf_design::{Design, Layer, Side, cleanup_layers};
use tf_merit::{Operand, densify_for_run};
use tf_refine::{Engine, Method, Options, Rng};

/// The settings of a gradual evolution run.
#[derive(Clone, Debug, PartialEq)]
pub struct GeSettings {
    /// The most layers a side may hold; at the limit the run frees a layer rather than stopping.
    pub max_layers: usize,
    /// How many forced steps and freed layers the run may take in all.
    pub max_steps: usize,
    /// The merit at which the run stops; infinity stops it at its first accepted step.
    pub target_merit: f64,
    /// The refinement each candidate insertion gets, in two passes, the second with half the
    /// iterations.
    pub refine_iterations: usize,
    /// The thinnest a layer goes in, and the floor every layer is held at, nm.
    pub d_min_nm: f64,
    /// The method that refines the stack between steps.
    pub inner_method: Method,
    /// How many batches of candidates a step refines before it moves on.
    pub max_batches: usize,
    /// How many candidates are refined as one batch. The answer depends on it.
    pub batch_size: usize,
    /// How many threads the jobs of a step are spread over: the scans of the slices of the pool,
    /// the candidates of a batch and the seeds. The answer does not depend on it.
    pub threads: usize,
    /// The fraction of the strongest predicted fall below which a candidate is dropped.
    pub sensitivity_floor: f64,
    /// Whether the starting design keeps its bulk: it is scored and not refined, and each step is
    /// refined gently (at most [`PRESERVE_BULK_ITERATIONS`] iterations), so the needles go into
    /// the thick design and the bulk persists. Otherwise the seed is refined in full.
    pub preserve_bulk: bool,
    /// Whether the best design is consolidated at the end.
    pub consolidate: bool,
    /// How much the merit may rise, as a share of it, when consolidation takes a layer out.
    pub consolidate_tolerance: f64,
    /// Whether, with no step left, the run starts again from the best design with its
    /// thicknesses perturbed (basin hopping), and ends only on the target merit or a stop.
    pub deep_search: bool,
    /// The forced steps and freed layers a run carries on from, which count against the budget.
    pub steps_before: usize,
    /// The best merit of the history a run carries on from, which its first change of merit is
    /// measured from; infinity for a run of its own.
    pub merit_before: f64,
    /// Whether the history the run carries on from has rows, so that the starting design is not
    /// recorded again.
    pub has_rows: bool,
    /// Starting designs to refine, the run beginning from the best of them. None where the bulk
    /// is preserved. Without any, the run begins from the design it is given.
    pub seeds: Vec<Seed>,
}

/// The refinement iterations of a step when the bulk is preserved.
pub const PRESERVE_BULK_ITERATIONS: usize = 15;

impl Default for GeSettings {
    fn default() -> GeSettings {
        GeSettings {
            max_layers: 50,
            max_steps: 16,
            target_merit: 5e-4,
            refine_iterations: 30,
            d_min_nm: 15.0,
            inner_method: Method::ConjugateGradient,
            max_batches: 2,
            batch_size: 4,
            threads: 4,
            sensitivity_floor: 0.0,
            preserve_bulk: true,
            consolidate: true,
            consolidate_tolerance: 0.05,
            deep_search: false,
            steps_before: 0,
            merit_before: f64::INFINITY,
            has_rows: false,
            seeds: Vec::new(),
        }
    }
}

impl GeSettings {
    fn check(&self) -> Result<(), SynthError> {
        let bad = |what: &str| Err(SynthError::Settings(what.to_string()));
        if self.max_layers == 0 || self.max_steps == 0 {
            return bad("maxLayers and maxGeCycles are whole numbers of 1 or more");
        }
        if self.refine_iterations == 0 || self.batch_size == 0 || self.max_batches == 0 {
            return bad("the refinement iterations, batch size and batches are 1 or more");
        }
        if self.threads == 0 {
            return bad("threads is a whole number of 1 or more");
        }
        if !(self.d_min_nm.is_finite() && self.d_min_nm > 0.0) {
            return bad("dMin is a thickness in nm above 0");
        }
        if self.target_merit.is_nan() || self.target_merit < 0.0 {
            return bad("targetMF is a merit of 0 or more, or infinity");
        }
        if !(self.consolidate_tolerance.is_finite() && self.consolidate_tolerance >= 0.0) {
            return bad("consolidateTol is a relative merit slack of 0 or more");
        }
        if self.merit_before.is_nan() {
            return bad("the merit a run carries on from is a number, or infinity");
        }
        Ok(())
    }
}

/// How a gradual evolution run ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GeEnd {
    /// The merit fell under the target.
    Target,
    /// The budget of forced steps and swaps is used.
    MaxSteps,
    /// No step is left.
    Stuck,
}

impl GeEnd {
    /// The name the app uses: `target`, `maxGeCycles` or `stuck`.
    pub fn name(self) -> &'static str {
        match self {
            GeEnd::Target => "target",
            GeEnd::MaxSteps => "maxGeCycles",
            GeEnd::Stuck => "stuck",
        }
    }
}

/// What a history row records.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RowKind {
    /// The starting design, chosen among the seeds and refined.
    Seed,
    /// The starting design, refined.
    Baseline,
    /// A needle accepted.
    Needle,
    /// An accepted step that only changed the thicknesses of the existing layers (its needle
    /// merged into a neighbour of its own material), or a refinement that gave a new best.
    Refine,
    /// A forced step.
    Forced,
    /// Layers taken out: parked ones, a freed layer, or by consolidation.
    Clean,
    /// The best design with its thicknesses perturbed and refined, by deep search.
    Perturb,
}

impl RowKind {
    /// The name the app uses: `seed`, `baseline`, `needle`, `refine`, `ge`, `clean` or
    /// `perturb`.
    pub fn name(self) -> &'static str {
        match self {
            RowKind::Seed => "seed",
            RowKind::Baseline => "baseline",
            RowKind::Needle => "needle",
            RowKind::Refine => "refine",
            RowKind::Forced => "ge",
            RowKind::Clean => "clean",
            RowKind::Perturb => "perturb",
        }
    }
}

/// One row of the history of a run.
#[derive(Clone, Debug)]
pub struct GeRow {
    pub id: usize,
    pub number: usize,
    pub kind: RowKind,
    pub merit: f64,
    pub optical_merit: Option<f64>,
    pub d_merit: Option<f64>,
    pub layer_count: usize,
    pub inserted: Option<String>,
    pub side: Side,
    /// The total thickness of both coatings, nm.
    pub total_nm: f64,
    pub front_layers: Vec<Layer>,
    pub back_layers: Vec<Layer>,
}

/// What a gradual evolution run came to.
#[derive(Clone, Debug)]
pub struct GeOutcome {
    pub end: GeEnd,
    pub design: Design,
    pub merit: f64,
    pub rows: Vec<GeRow>,
    /// The forced steps and freed layers the run took.
    pub steps: usize,
}

#[derive(Clone, Debug)]
struct Held {
    merit: f64,
    front: Vec<Layer>,
    back: Vec<Layer>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum StepKind {
    Forced,
    Swap,
}

/// A structural step, as the run remembers it.
#[derive(Clone, Debug)]
struct Step {
    side: Side,
    position: usize,
    material: String,
    /// The material sequence of the side before a forced step, or left by a swap.
    structure: String,
    /// Whether a forced layer merged into an outer layer of its own material.
    merged: bool,
}

/// The step the needle optimization is following.
struct AfterStep {
    kind: StepKind,
    step: Step,
    refines: usize,
    kept: bool,
    improved: bool,
}

/// The perturbations of deep search: a generator that replays, how many in a row found nothing
/// better, and the best merit they started from.
struct Perturbation {
    rng: Rng,
    streak: usize,
    best_merit: f64,
}

struct Run<'a> {
    start: &'a Design,
    settings: &'a GeSettings,
    pool: &'a [String],
    rows: Vec<Operand>,
    environments: Option<NeedleEnvironments<'a>>,
    sides: Vec<Side>,
    work: Held,
    best: Held,
    step_iterations: usize,
    number: usize,
    steps: usize,
    previous_best: f64,
    history: Vec<GeRow>,
    next_id: usize,
    fold_id: Option<usize>,
    undone_forced: Vec<Step>,
    after_step: Option<AfterStep>,
    swaps_taken: Vec<Step>,
    perturbation: Perturbation,
    stop: Stop<'a>,
    observer: &'a mut dyn Observer,
}

/// A structural step: a forced step, a swap or a perturbation.
type StructuralStep = fn(&mut Run<'_>) -> Result<Outcome, SynthError>;

/// What a step or a cycle came to.
enum Outcome {
    Continue,
    None,
    End(GeEnd),
}

fn structure_of(layers: &[Layer]) -> String {
    layers
        .iter()
        .map(|l| l.material.clone().unwrap_or_default())
        .collect::<Vec<_>>()
        .join("|")
}

impl Run<'_> {
    fn snap(&self, front: &[Layer], back: &[Layer]) -> Design {
        let mut design = self.start.clone();
        design.front_layers = snapshot_layers(front);
        design.back_layers = snapshot_layers(back);
        design
    }

    fn work_design(&self) -> Design {
        self.snap(&self.work.front, &self.work.back)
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

    fn merit(&self, design: &Design) -> Result<f64, SynthError> {
        match self.environments {
            Some(env) => env
                .merit
                .score(design, &self.rows, self.stop)
                .map(|(mf, _)| mf),
            None => merit_of(&self.rows, design),
        }
    }

    /// Tells the observer that the run goes on from `work`, with the readout that goes with it.
    fn report_work(
        &mut self,
        optical_merit: Option<f64>,
        best: Option<(f64, Option<f64>)>,
        layer_count: Option<usize>,
        steps: Option<usize>,
    ) {
        self.observer.reported(&Report {
            front_layers: snapshot_layers(&self.work.front),
            back_layers: snapshot_layers(&self.work.back),
            merit: self.work.merit,
            optical_merit,
            best_merit: best.map(|(merit, _)| merit),
            best_optical_merit: best.and_then(|(_, omf)| omf),
            layer_count,
            steps,
        });
    }

    /// Tells the observer of the row just recorded, or the last row again where it was refined.
    fn report_row(&mut self, replaces_last: bool, layer_count: usize, optical_merit: Option<f64>) {
        if let Some(row) = self.history.last() {
            self.observer.row(
                row,
                &RowInfo {
                    replaces_last,
                    layer_count,
                    best_merit: self.best.merit.min(self.previous_best),
                    optical_merit,
                },
            );
        }
    }

    /// The side a scan is named by in the readout: only where both coatings are scanned.
    fn scan_label(&self, side: Side) -> Option<Side> {
        (self.sides.len() > 1).then_some(side)
    }

    fn side_layers(held: &Held, side: Side) -> &[Layer] {
        match side {
            Side::Front => &held.front,
            Side::Back => &held.back,
        }
    }

    /// Moves the run onto a finer grid when `work` has outgrown the one it samples on, and
    /// scores `work`, `best` and the baseline of the change of merit again on it.
    fn regrid_if_grown(&mut self) -> Result<(), SynthError> {
        let work = self.work_design();
        let Some(rows) = regrid_for(&self.rows, &work) else {
            return Ok(());
        };
        self.rows = rows;
        self.work.merit = self.merit(&work)?;
        let best = self.snap(&self.best.front, &self.best.back);
        self.best.merit = self.merit(&best)?;
        self.previous_best = self.work.merit.min(self.best.merit);
        // Earlier rows keep the merit of the old grid.
        self.fold_id = None;
        Ok(())
    }

    /// The change of the merit from the best so far, which then follows the new merit down.
    fn step_from_best(&mut self, merit: f64) -> Option<f64> {
        let d = (self.previous_best != f64::INFINITY).then_some(merit - self.previous_best);
        self.previous_best = self.previous_best.min(merit);
        d
    }

    /// The fields of a history row that describe `work` as it stands.
    fn work_row(&self, kind: RowKind, merit: f64, omf: Option<f64>) -> GeRow {
        GeRow {
            id: 0,
            number: 0,
            kind,
            merit,
            optical_merit: omf,
            d_merit: None,
            layer_count: 0,
            inserted: None,
            side: Side::Front,
            total_nm: total_nm(&self.work.front) + total_nm(&self.work.back),
            front_layers: snapshot_layers(&self.work.front),
            back_layers: snapshot_layers(&self.work.back),
        }
    }

    /// Records a new row for `work`.
    fn record_cycle(
        &mut self,
        kind: RowKind,
        merit: f64,
        layer_count: usize,
        inserted: Option<String>,
        side: Side,
        omf: Option<f64>,
    ) {
        self.number += 1;
        let d_merit = self.step_from_best(merit);
        let mut row = self.work_row(kind, merit, omf);
        row.id = self.next_id;
        self.next_id += 1;
        row.number = self.number;
        row.d_merit = d_merit;
        row.layer_count = layer_count;
        row.inserted = inserted;
        row.side = side;
        // A refinement may fold only into a needle or refine row this run recorded.
        self.fold_id = matches!(kind, RowKind::Needle | RowKind::Refine).then_some(row.id);
        self.history.push(row);
        self.report_row(false, layer_count, omf);
    }

    /// An accepted step that only changed the thicknesses of the existing layers is not a
    /// needle row. It folds into the last row when that is the needle or refine row this run
    /// recorded just before it, on the current grid: the row then shows its design refined
    /// further. Otherwise it is a refine row when it is a new best, so the lowest merit reached
    /// is always a row, and no row when it is not.
    fn record_refine(
        &mut self,
        merit: f64,
        layer_count: usize,
        side: Side,
        omf: Option<f64>,
        new_best: bool,
    ) {
        let folds = self
            .history
            .last()
            .is_some_and(|last| Some(last.id) == self.fold_id);
        if !folds {
            if new_best {
                self.record_cycle(RowKind::Refine, merit, layer_count, None, side, omf);
            }
            return;
        }
        self.previous_best = self.previous_best.min(merit);
        let last = self.history.last().expect("a last row").clone();
        let mut row = self.work_row(last.kind, merit, omf);
        row.id = last.id;
        row.number = last.number;
        row.d_merit = last.d_merit.map(|d| d + (merit - last.merit));
        row.layer_count = last.layer_count;
        row.inserted = last.inserted.clone();
        row.side = last.side;
        *self.history.last_mut().expect("a last row") = row;
        self.report_row(true, last.layer_count, omf);
    }

    fn note_structural_step(&mut self, kind: StepKind, step: Step, new_best: bool) {
        if new_best {
            self.undone_forced.clear();
        }
        if kind == StepKind::Swap {
            self.swaps_taken.push(step.clone());
        }
        self.after_step = Some(AfterStep {
            kind,
            step,
            refines: 0,
            kept: false,
            improved: new_best,
        });
    }

    fn note_needle_step(&mut self, kept: bool, new_best: bool) {
        if new_best {
            self.undone_forced.clear();
        }
        let Some(after) = self.after_step.as_mut() else {
            return;
        };
        if kept {
            after.kept = true;
        } else {
            after.refines += 1;
        }
        if new_best {
            after.improved = true;
        }
    }

    /// Needle optimization has stalled: remembers the last forced step when it was undone, that
    /// is, when the needle optimization after it took at least one step, every step it took was
    /// a needle that merged into a neighbour, and none set a new best: the stack is back on the
    /// structure it started from, at the optimum it had there.
    fn settle_structural_step(&mut self) {
        let Some(after) = self.after_step.take() else {
            return;
        };
        if after.improved || after.kind == StepKind::Swap {
            return;
        }
        if after.step.merged && !after.kept && after.refines > 0 {
            self.undone_forced.push(after.step);
        }
    }

    /// A cleaning step set a new best: every forced insertion is open again.
    fn forget_undone(&mut self) {
        self.undone_forced.clear();
        self.after_step = None;
    }

    /// Whether a needle candidate fits the layer limit: a needle inside a layer adds two layers, a
    /// gap needle one, or none when it has the material of an unlocked neighbour and merges.
    fn fits_layer_limit(&self, c: &Candidate, layers: &[Layer]) -> bool {
        let max = self.settings.max_layers;
        match c.site {
            Place::Inside { .. } => layers.len() + 2 <= max,
            Place::Gap(position) => {
                let merges = merges_into(layers, position, &c.material);
                layers.len() + usize::from(!merges) <= max
            }
        }
    }

    fn at_layer_limit(&self) -> bool {
        self.sides
            .iter()
            .all(|&side| Self::side_layers(&self.work, side).len() >= self.settings.max_layers)
    }
}

/// Whether a layer of `material` put at gap `position` merges into an unlocked neighbour.
fn merges_into(layers: &[Layer], position: usize, material: &str) -> bool {
    let near = |i: Option<usize>| {
        i.and_then(|i| layers.get(i))
            .is_some_and(|l| l.locked != Some(true) && l.material.as_deref() == Some(material))
    };
    near(position.checked_sub(1)) || near(Some(position))
}

/// The score of a design the run does not refine: the engine's merit at its start, the thickness
/// floor included.
fn scored_as_is(run: &Run<'_>, design: &Design) -> Result<Scored, SynthError> {
    let options = Options {
        method: Method::DampedLeastSquares,
        min_thickness_nm: run.settings.d_min_nm,
        ..Options::default()
    };
    let engine = match run.environments {
        Some(env) => env.merit.engine(design, &run.rows, options, run.stop)?,
        None => Engine::new(design, &run.rows, options)?,
    };
    Ok(Scored {
        design: design.clone(),
        merit: engine.merit(),
        optical_merit: engine.optical_merit(),
    })
}

/// The refinement of the starting design: none (only its merit) where the bulk is preserved, and
/// the best of the refined seeds where there are some. The design is recorded as the first row
/// unless the history the run carries on from has rows.
fn seed_phase(run: &mut Run<'_>) -> Result<(), SynthError> {
    let settings = run.settings;
    let side = run.sides[0];
    let preserve = settings.preserve_bulk;
    let iterations = if preserve {
        0
    } else {
        settings.refine_iterations
    };
    let designs: Vec<Design> = settings
        .seeds
        .iter()
        .filter(|seed| !preserve && seed.preserves_locked_layers(run.start))
        .map(|seed| run.snap(&seed.front_layers, &seed.back_layers))
        .collect();
    let smart = !designs.is_empty();
    let refined = |run: &Run<'_>, design: &Design| -> Result<Scored, SynthError> {
        let engine = run.refiner().engine(design, iterations)?;
        Ok(Scored {
            design: engine.design(design),
            merit: engine.merit(),
            optical_merit: engine.optical_merit(),
        })
    };
    let mut chosen: Option<Scored> = None;
    if smart {
        run.observer.activity(&Activity::SmartSeeding {
            count: designs.len(),
        });
        run.check_stop()?;
        let refiner = run.refiner();
        let results = map_parallel(&designs, settings.threads, |design| {
            refiner.engine(design, iterations).map(|engine| Scored {
                design: engine.design(design),
                merit: engine.merit(),
                optical_merit: engine.optical_merit(),
            })
        });
        for scored in results {
            let scored = scored?;
            if chosen.as_ref().is_none_or(|c| scored.merit < c.merit) {
                chosen = Some(scored);
            }
        }
    }
    let seed = match chosen {
        Some(seed) => seed,
        None => {
            run.observer.activity(&if preserve {
                Activity::SeedKeptBulk
            } else {
                Activity::SeedRefining
            });
            run.check_stop()?;
            refined(
                run,
                &run.snap(&run.start.front_layers, &run.start.back_layers),
            )?
        }
    };
    run.work = Held {
        merit: seed.merit,
        front: seed.design.front_layers.clone(),
        back: seed.design.back_layers.clone(),
    };
    run.best = run.work.clone();
    let total = run.work.front.len() + run.work.back.len();
    run.report_work(
        Some(seed.optical_merit),
        Some((seed.merit, Some(seed.optical_merit))),
        Some(total),
        None,
    );
    if !settings.has_rows {
        let kind = if smart {
            RowKind::Seed
        } else {
            RowKind::Baseline
        };
        run.record_cycle(
            kind,
            seed.merit,
            total,
            None,
            side,
            Some(seed.optical_merit),
        );
    }
    Ok(())
}

/// Scans `side` of `work` and refines the improving needles that fit the layer limit, the top few
/// at a time, until one beats the working design or the queue is used up. Whether one was
/// accepted.
fn try_accept_on_side(run: &mut Run<'_>, side: Side) -> Result<bool, SynthError> {
    run.check_stop()?;
    let label = run.scan_label(side);
    run.observer.activity(&Activity::Scanning { side: label });
    let design = run.work_design();
    let candidates = match run.environments {
        Some(env) => scan_on_environments(
            &run.rows,
            &design,
            &[side],
            run.pool,
            EnvironmentScan {
                profile: env.profile,
                delta_nm: 0.5,
                d_min_nm: run.settings.d_min_nm,
                threads: run.settings.threads,
                stop: run.stop,
            },
        )?,
        None => scan_on_threads(
            &run.rows,
            &design,
            &[side],
            run.pool,
            0.5,
            run.settings.d_min_nm,
            run.settings.threads,
        )?,
    };
    let layers = Run::side_layers(&run.work, side).to_vec();
    let mut queue: Vec<Candidate> = candidates
        .into_iter()
        .filter(|c| c.d_merit < 0.0 && c.can_insert(&layers) && run.fits_layer_limit(c, &layers))
        .collect();
    order_candidates(&mut queue);
    let queue = cull_marginal(queue, run.settings.sensitivity_floor);
    if queue.is_empty() {
        return Ok(false);
    }
    let mut batches = 0;
    let mut i = 0;
    while i < queue.len() && batches < run.settings.max_batches {
        let batch = &queue[i..queue.len().min(i + run.settings.batch_size)];
        run.check_stop()?;
        run.observer.activity(&Activity::RefiningCandidates {
            count: batch.len(),
            side: label,
        });
        let snap = run.work_design();
        let refiner = Refiner {
            preview: run.observer.candidate_preview(),
            ..run.refiner()
        };
        let (iterations, extra) = (run.step_iterations, (run.step_iterations / 2).max(1));
        let mut tried = map_parallel(batch, run.settings.threads, |candidate| {
            try_candidate(&refiner, &snap, candidate, iterations, extra)
        })
        .into_iter()
        .collect::<Result<Vec<_>, _>>()?;
        // The best of the batch, which must beat the working design.
        let mut pick: Option<usize> = None;
        for (n, t) in tried.iter().enumerate() {
            let merit = t.scored.merit;
            if !merit.is_nan() && pick.is_none_or(|p| merit < tried[p].scored.merit) {
                pick = Some(n);
            }
        }
        if let Some(n) = pick
            && tried[n].scored.merit < run.work.merit - 1e-9
        {
            let winner = tried.remove(n);
            accept_winner(run, &batch[n], winner);
            return Ok(true);
        }
        i += run.settings.batch_size;
        batches += 1;
    }
    Ok(false)
}

/// Takes the batch's winner into `work` (and `best` where it is a new best) and records it. A
/// winner whose needle merged into a neighbour only refined the existing layers: it is taken the
/// same way but is not a needle row.
fn accept_winner(run: &mut Run<'_>, candidate: &Candidate, winner: Tried) {
    let merit = winner.scored.merit;
    run.work.merit = merit;
    run.work.front = winner.scored.design.front_layers.clone();
    run.work.back = winner.scored.design.back_layers.clone();
    run.report_work(Some(winner.scored.optical_merit), None, None, None);
    let new_best = merit < run.best.merit - 1e-9;
    if new_best {
        run.best = run.work.clone();
    }
    run.note_needle_step(winner.kept, new_best);
    if winner.kept {
        run.record_cycle(
            RowKind::Needle,
            merit,
            winner.layers,
            Some(candidate.material.clone()),
            winner.side,
            Some(winner.scored.optical_merit),
        );
    } else {
        run.record_refine(
            merit,
            winner.layers,
            winner.side,
            Some(winner.scored.optical_merit),
            new_best,
        );
    }
}

/// Tries every scanned side, the one with fewer layers first so growth stays balanced, for an
/// improving needle.
fn try_each_side(run: &mut Run<'_>, ordered: &[Side]) -> Result<Outcome, SynthError> {
    let mut accepted = false;
    for &side in ordered {
        if !try_accept_on_side(run, side)? {
            continue;
        }
        accepted = true;
        if run.best.merit < run.settings.target_merit {
            return Ok(Outcome::End(GeEnd::Target));
        }
    }
    Ok(if accepted {
        Outcome::Continue
    } else {
        Outcome::None
    })
}

/// A result of a structural step: the design it left and the merits.
struct Structural {
    scored: Scored,
    side: Side,
    layers: usize,
}

/// Takes `res`, a full design from a structural step, as `work` (and `best` where it is a new
/// best) and records it as a row of `kind`. Whether it set a new best.
fn apply_structural(
    run: &mut Run<'_>,
    res: &Structural,
    kind: RowKind,
    inserted: Option<String>,
) -> bool {
    run.work.merit = res.scored.merit;
    run.work.front = res.scored.design.front_layers.clone();
    run.work.back = res.scored.design.back_layers.clone();
    run.steps += 1;
    let steps = run.steps;
    run.report_work(Some(res.scored.optical_merit), None, None, Some(steps));
    let new_best = res.scored.merit < run.best.merit - 1e-9;
    if new_best {
        run.best = run.work.clone();
    }
    run.record_cycle(
        kind,
        res.scored.merit,
        res.layers,
        inserted,
        res.side,
        Some(res.scored.optical_merit),
    );
    new_best
}

/// Needle optimization has stalled: the layers parked on the floor taken out of `work` and what
/// is left refined (thin-layer removal with reoptimization, Tikhonravov, Trubetskov and DeBell
/// 2007). The result is kept only as a new global best: a forced step puts its layer on the
/// floor on purpose, and taking it out just to beat `work` would take the step back.
fn drop_parked_on_stall(run: &mut Run<'_>) -> Result<bool, SynthError> {
    let side = run.sides[0];
    let design = run.work_design();
    let Some(without) = refine_without_parked(&run.refiner(), &design, side, run.step_iterations)?
    else {
        return Ok(false);
    };
    if without.scored.merit.is_nan() || without.scored.merit >= run.best.merit - 1e-9 {
        return Ok(false);
    }
    let held = Held {
        merit: without.scored.merit,
        front: without.scored.design.front_layers.clone(),
        back: without.scored.design.back_layers.clone(),
    };
    run.work = held.clone();
    run.best = held;
    run.report_work(Some(without.scored.optical_merit), None, None, None);
    let layers = layers_on(&without.scored.design, side).len();
    run.record_cycle(
        RowKind::Clean,
        without.scored.merit,
        layers,
        None,
        side,
        Some(without.scored.optical_merit),
    );
    Ok(true)
}

/// The sides a structural step tries, in order: in a design with independent sides the side with
/// fewer layers first for a forced step, so growth stays balanced, and the side with more first
/// for a swap.
fn sides_in_order(run: &Run<'_>, fewer_first: bool) -> Vec<Side> {
    if run.sides.len() == 1 {
        return run.sides.clone();
    }
    let front_fewer = run.work.front.len() <= run.work.back.len();
    if front_fewer == fewer_first {
        vec![Side::Front, Side::Back]
    } else {
        vec![Side::Back, Side::Front]
    }
}

/// One forced step on `side` that fits the layer limit, leaving out the insertions undone on this
/// structure: the insertion at the entrance or the exit with the lowest optical merit, a layer
/// of the floor thickness, its neighbours of one material merged.
fn forced_step_on_side(run: &mut Run<'_>, side: Side) -> Result<Outcome, SynthError> {
    run.check_stop()?;
    run.observer.activity(&Activity::ForcedScanning);
    let design = run.work_design();
    let before = Run::side_layers(&run.work, side).to_vec();
    let structure = structure_of(&before);
    let d_min = run.settings.d_min_nm;
    let (insertions, _) = match run.environments {
        Some(env) => scan_insertions_by(&design, side, run.pool, d_min, |candidate| {
            env.merit
                .score(candidate, &run.rows, run.stop)
                .map(|(_, omf)| omf)
        })?,
        None => scan_insertions(&run.rows, &design, side, run.pool, d_min)?,
    };
    let limit = run.settings.max_layers;
    let candidates: Vec<_> = insertions
        .into_iter()
        .filter(|c| {
            let fits =
                limit == 0 || merges_into(&before, c.position, &c.material) || before.len() < limit;
            let undone = run.undone_forced.iter().any(|u| {
                u.side == side
                    && u.structure == structure
                    && u.position == c.position
                    && u.material == c.material
            });
            fits && !undone
        })
        .collect();
    let Some(first) = candidates.first() else {
        return Ok(Outcome::None);
    };
    let mut best = first;
    for c in &candidates {
        if c.merit_after < best.merit_after {
            best = c;
        }
    }
    let inserted = design.with_needle(side, best.position, &best.material, d_min);
    // Layers of one material next to each other are one layer: a forced layer beside a layer of
    // its own material thickens it, which is optically the same.
    let mut gedesign = inserted.clone();
    gedesign.front_layers = cleanup_layers(&inserted.front_layers, d_min);
    gedesign.back_layers = cleanup_layers(&inserted.back_layers, d_min);
    let scored = scored_as_is(run, &gedesign)?;
    let layers = layers_on(&gedesign, side).len();
    let result = Structural {
        scored,
        side,
        layers,
    };
    let new_best = apply_structural(run, &result, RowKind::Forced, Some(best.material.clone()));
    run.note_structural_step(
        StepKind::Forced,
        Step {
            side,
            position: best.position,
            material: best.material.clone(),
            structure,
            merged: layers == before.len(),
        },
        new_best,
    );
    Ok(Outcome::Continue)
}

/// At the layer limit: takes out the layer on `side` whose removal costs least, leaving out
/// removals to a structure a swap has already left this run, so the needle optimization that
/// follows can place a layer somewhere better.
fn swap_on_side(run: &mut Run<'_>, side: Side) -> Result<Outcome, SynthError> {
    run.check_stop()?;
    run.observer.activity(&Activity::Freeing);
    let design = run.work_design();
    let skip: Vec<String> = run
        .swaps_taken
        .iter()
        .filter(|s| s.side == side)
        .map(|s| s.structure.clone())
        .collect();
    let Some(removal) =
        remove_weakest_layer(&run.refiner(), &design, side, run.step_iterations, &skip)?
    else {
        return Ok(Outcome::None);
    };
    let layers = layers_on(&removal.scored.design, side).len();
    let structure = removal.structure.clone();
    let result = Structural {
        scored: removal.scored,
        side,
        layers,
    };
    let new_best = apply_structural(run, &result, RowKind::Clean, None);
    run.note_structural_step(
        StepKind::Swap,
        Step {
            side,
            position: 0,
            material: String::new(),
            structure,
            merged: false,
        },
        new_best,
    );
    Ok(Outcome::Continue)
}

fn forced_step(run: &mut Run<'_>) -> Result<Outcome, SynthError> {
    for side in sides_in_order(run, true) {
        match forced_step_on_side(run, side)? {
            Outcome::None => {}
            other => return Ok(other),
        }
    }
    Ok(Outcome::None)
}

fn swap_step(run: &mut Run<'_>) -> Result<Outcome, SynthError> {
    for side in sides_in_order(run, false) {
        match swap_on_side(run, side)? {
            Outcome::None => {}
            other => return Ok(other),
        }
    }
    Ok(Outcome::None)
}

/// How far deep search moves each thickness, as a share of it either way: the first perturbation
/// after a new best uses the first, each that found nothing better the next, and after the last
/// the series starts over.
const PERTURB_SCALES: [f64; 4] = [0.1, 0.2, 0.4, 0.8];

/// The seed of deep search, fixed so that a run replays for the same design and settings.
const PERTURB_SEED: u32 = 1;

/// Deep search, with no forced step or swap left: the best design with every unlocked thickness
/// scaled by a factor drawn uniformly from 1 ± s (none below the floor) and refined in full
/// becomes `work`, and every forced insertion and swap is open again. A basin-hopping step (Wales
/// and Doye, J. Phys. Chem. A 101, 5111 (1997)).
fn perturb_step(run: &mut Run<'_>) -> Result<Outcome, SynthError> {
    run.check_stop()?;
    run.observer.activity(&Activity::Perturbing);
    let d_min = run.settings.d_min_nm;
    let state = &mut run.perturbation;
    state.streak = if run.best.merit < state.best_merit - 1e-9 {
        0
    } else {
        state.streak + 1
    };
    state.best_merit = run.best.merit;
    let scale = PERTURB_SCALES[state.streak % PERTURB_SCALES.len()];
    let mut perturbed = |layers: &[Layer], scanned: bool| -> Vec<Layer> {
        layers
            .iter()
            .map(|layer| {
                let mut copy = layer.clone();
                if scanned && layer.locked != Some(true) {
                    let factor = 1.0 + scale * (2.0 * state.rng.uniform() - 1.0);
                    copy.thickness_nm = Some((layer.thickness_nm() * factor).max(d_min));
                }
                copy
            })
            .collect()
    };
    let front = perturbed(&run.best.front, run.sides.contains(&Side::Front));
    let back = perturbed(&run.best.back, run.sides.contains(&Side::Back));
    let side = run.sides[0];
    let design = run.snap(&front, &back);
    let engine = run
        .refiner()
        .engine(&design, run.settings.refine_iterations)?;
    let scored = Scored {
        design: engine.design(&design),
        merit: engine.merit(),
        optical_merit: engine.optical_merit(),
    };
    let layers = layers_on(&scored.design, side).len();
    let result = Structural {
        scored,
        side,
        layers,
    };
    apply_structural(run, &result, RowKind::Perturb, None);
    run.forget_undone();
    run.swaps_taken.clear();
    Ok(Outcome::Continue)
}

/// One structural step within the budget: a swap first at the layer limit and a forced step first
/// below it, then with deep search a perturbation of the best design, which has no budget. The run
/// ends on the budget, or with no step left.
fn structural_step(run: &mut Run<'_>) -> Result<Outcome, SynthError> {
    if !run.settings.deep_search && run.steps >= run.settings.max_steps {
        return Ok(Outcome::End(GeEnd::MaxSteps));
    }
    let mut order: Vec<StructuralStep> = if run.at_layer_limit() {
        vec![swap_step, forced_step]
    } else {
        vec![forced_step, swap_step]
    };
    if run.settings.deep_search {
        order.push(perturb_step);
    }
    for step in order {
        match step(run)? {
            Outcome::None => {}
            other => return Ok(other),
        }
    }
    Ok(Outcome::End(GeEnd::Stuck))
}

/// Needle optimization has stalled on every side: the design without its parked layers when that
/// is a new best; otherwise a structural step, each leaving out what led nowhere from this stack.
fn stall_step(run: &mut Run<'_>) -> Result<Outcome, SynthError> {
    run.settle_structural_step();
    let mut outcome = Outcome::Continue;
    if drop_parked_on_stall(run)? {
        run.forget_undone();
    } else {
        outcome = structural_step(run)?;
    }
    if matches!(outcome, Outcome::Continue) && run.best.merit < run.settings.target_merit {
        return Ok(Outcome::End(GeEnd::Target));
    }
    Ok(outcome)
}

/// One outer iteration: every scanned side tried for an improving needle that fits the layer
/// limit, and if none improves, a structural step.
fn run_cycle(run: &mut Run<'_>) -> Result<Outcome, SynthError> {
    let mut ordered = run.sides.clone();
    ordered.sort_by(|&a, &b| {
        let la = Run::side_layers(&run.work, a).len();
        let lb = Run::side_layers(&run.work, b).len();
        la.cmp(&lb).then_with(|| {
            if a == Side::Front {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            }
        })
    });
    run.regrid_if_grown()?;
    match try_each_side(run, &ordered)? {
        Outcome::None => stall_step(run),
        other => Ok(other),
    }
}

/// The consolidation of the best design before the run ends: on each scanned side, each layer
/// trial-deleted and the remainder re-refined, the deletions that do not worsen the merit beyond
/// the tolerance kept (Macleod, Thin-Film Optical Filters 5th ed., "Automatic Design": the thin
/// and redundant layers of a needle method "must then be processed to remove them").
fn consolidate_best(run: &mut Run<'_>) -> Result<(), SynthError> {
    let total = run.best.front.len() + run.best.back.len();
    if !run.settings.consolidate || total <= 1 {
        return Ok(());
    }
    run.observer.activity(&Activity::Consolidating);
    for side in run.sides.clone() {
        run.check_stop()?;
        let design = run.snap(&run.best.front, &run.best.back);
        let refiner = run.refiner();
        let result = remove_redundant_layers(
            &|d: &Design, n: usize| refiner.passes(d, n, 0),
            &design,
            side,
            refiner.d_min_nm,
            run.settings.consolidate_tolerance,
            1,
            run.settings.refine_iterations,
        )?;
        // The pass refines the design before it tries a removal, so with nothing removed its
        // design is still the better one when it is a new best, by the margin the run's other
        // steps use.
        let improves = result.scored.merit < run.best.merit - 1e-9;
        if result.removed == 0 && !improves {
            continue;
        }
        let held = Held {
            merit: result.scored.merit,
            front: result.scored.design.front_layers.clone(),
            back: result.scored.design.back_layers.clone(),
        };
        run.best = held.clone();
        run.work = held;
        let layers = layers_on(&result.scored.design, side).len();
        let kind = if result.removed > 0 {
            RowKind::Clean
        } else {
            RowKind::Refine
        };
        run.record_cycle(
            kind,
            result.scored.merit,
            layers,
            None,
            side,
            Some(result.scored.optical_merit),
        );
    }
    Ok(())
}

/// Grows `design` by gradual evolution against `rows` (the enabled rows; the thickness rows are
/// kept, since the forced step escapes the local minimum a floor penalty makes).
pub fn run_gradual_evolution(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &GeSettings,
) -> Result<GeOutcome, SynthError> {
    run_gradual_evolution_with(design, rows, pool, settings, Stop::never(), &mut Silent)
}

/// [`run_gradual_evolution`] that tells `observer` what it does as it goes and ends in
/// [`SynthError::Stopped`] once `stop` is set, between the iterations of a refinement and the
/// steps of a cycle. The rows it had recorded by then were reported.
pub fn run_gradual_evolution_with(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &GeSettings,
    stop: Stop<'_>,
    observer: &mut dyn Observer,
) -> Result<GeOutcome, SynthError> {
    run_gradual_evolution_on(design, rows, pool, settings, None, stop, observer)
}

/// Grows a recipe using one run grid and the merit of its enabled environments.
pub fn run_gradual_evolution_in_environments(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &GeSettings,
    environments: NeedleEnvironments<'_>,
    stop: Stop<'_>,
    observer: &mut dyn Observer,
) -> Result<GeOutcome, SynthError> {
    run_gradual_evolution_on(
        design,
        rows,
        pool,
        settings,
        Some(environments),
        stop,
        observer,
    )
}

fn run_gradual_evolution_on(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &GeSettings,
    environments: Option<NeedleEnvironments<'_>>,
    stop: Stop<'_>,
    observer: &mut dyn Observer,
) -> Result<GeOutcome, SynthError> {
    settings.check()?;
    let enabled: Vec<Operand> = rows.iter().filter(|op| op.enabled).cloned().collect();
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
    } else if design.surface_mode() == "back_only" {
        vec![Side::Back]
    } else {
        vec![Side::Front]
    };
    let step_iterations = if settings.preserve_bulk {
        settings.refine_iterations.min(PRESERVE_BULK_ITERATIONS)
    } else {
        settings.refine_iterations
    };
    let empty = Held {
        merit: f64::INFINITY,
        front: Vec::new(),
        back: Vec::new(),
    };
    let mut run = Run {
        start: design,
        settings,
        pool,
        rows,
        environments,
        sides,
        work: empty.clone(),
        best: empty,
        step_iterations,
        number: 0,
        steps: settings.steps_before,
        previous_best: settings.merit_before,
        history: Vec::new(),
        next_id: 1,
        fold_id: None,
        undone_forced: Vec::new(),
        after_step: None,
        swaps_taken: Vec::new(),
        perturbation: Perturbation {
            rng: Rng::new(PERTURB_SEED),
            streak: 0,
            best_merit: f64::INFINITY,
        },
        stop,
        observer,
    };
    seed_phase(&mut run)?;
    let end = loop {
        run.check_stop()?;
        match run_cycle(&mut run)? {
            Outcome::End(end) => break end,
            _ => continue,
        }
    };
    consolidate_best(&mut run)?;
    let mut best = run.start.clone();
    best.front_layers = run.best.front.clone();
    best.back_layers = run.best.back.clone();
    Ok(GeOutcome {
        end,
        design: best,
        merit: run.best.merit,
        rows: run.history,
        steps: run.steps,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CandidateMerit, Scan};
    use serde_json::json;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tf_merit::NeedleScanSpec;
    use tf_refine::EnvironmentGroup;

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

    fn settings() -> GeSettings {
        GeSettings {
            max_layers: 3,
            max_steps: 2,
            target_merit: 1e-9,
            refine_iterations: 12,
            batch_size: 3,
            preserve_bulk: false,
            consolidate: false,
            ..GeSettings::default()
        }
    }

    fn pool() -> Vec<String> {
        vec!["builtin:MgF2".into(), "builtin:TiO2".into()]
    }

    fn recipe() -> Design {
        let mut recipe = Design::new("Environments");
        recipe.front_layers = [24.0, 32.0, 110.0, 92.0]
            .into_iter()
            .enumerate()
            .map(|(i, thickness)| Layer::new(if i % 2 == 0 { "TiO2" } else { "SiO2" }, thickness))
            .collect();
        recipe.other.insert("meritOperands".into(), json!([
            {"id":"r480","type":"R","enabled":true,"lambdaStart":480,"aoi":0,"target":0,"weight":1},
            {"id":"r560","type":"R","enabled":true,"lambdaStart":560,"aoi":20,"target":0,"weight":2},
            {"id":"r640","type":"R","enabled":true,"lambdaStart":640,"aoi":0,"target":0,"weight":1},
            {"id":"t520","type":"T","enabled":true,"lambdaStart":520,"aoi":0,"target":0.99,"weight":1},
            {"id":"math","type":"OPVA","enabled":true,"refId":"t520","target":1,"weight":1},
            {"id":"r600","type":"R","enabled":true,"lambdaStart":600,"aoi":0,"target":0,"weight":1},
        ]));
        recipe
    }

    fn deposits(design: &Design, rows: &[Operand]) -> Vec<EnvironmentGroup> {
        let select = |local: &[&str]| -> Vec<usize> {
            rows.iter()
                .enumerate()
                .filter_map(|(index, row)| {
                    (matches!(row.id.as_str(), "r480" | "r560" | "r640")
                        || local.contains(&row.id.as_str()))
                    .then_some(index)
                })
                .collect()
        };
        let unity = vec![1.0; design.front_layers.len()];
        let mut water = design.clone();
        water.incident_medium = Some("H2O".into());
        water.substrate.material = "Al2O3".into();
        let mut edge = design.clone();
        let factors = edge
            .front_layers
            .iter_mut()
            .map(|layer| match layer.material.as_deref() {
                Some("TiO2") => {
                    layer.thickness_nm = Some(layer.thickness_nm() * 0.9);
                    0.9
                }
                Some("SiO2") => {
                    layer.material = Some("MgF2".into());
                    1.0
                }
                _ => 1.0,
            })
            .collect();
        vec![
            EnvironmentGroup {
                design: design.clone(),
                rows: select(&["r600"]),
                factors: unity.clone(),
                base: true,
            },
            EnvironmentGroup {
                design: water,
                rows: select(&["t520", "math"]),
                factors: unity,
                base: false,
            },
            EnvironmentGroup {
                design: edge,
                rows: select(&[]),
                factors,
                base: false,
            },
        ]
    }

    #[test]
    fn grouped_evolution_reduces_the_pinned_environment_merit() {
        let design = recipe();
        let rows = Operand::rows_of(&design);
        let pool = ["TiO2".into(), "SiO2".into(), "MgF2".into()];
        let project = |design: &Design, rows: &[Operand]| Ok(deposits(design, rows));
        let merit = CandidateMerit::new(&project);
        let profile = |design: &Design,
                       rows: &[Operand],
                       spec: &NeedleScanSpec,
                       step: f64,
                       stop: Stop<'_>| {
            let (_, baseline) = merit.score(design, rows, stop)?;
            let candidates = spec
                .descriptors
                .iter()
                .map(|descriptor| {
                    let (_, omf) =
                        merit.score(&spec.insert(design, descriptor, step), rows, stop)?;
                    let site = match descriptor.site {
                        tf_merit::NeedleSite::Gap(pos) => Place::Gap(pos),
                        tf_merit::NeedleSite::Inside { layer, fraction } => Place::Inside {
                            layer,
                            fraction: spec.fractions[fraction],
                        },
                    };
                    Ok(Candidate {
                        side: spec.side,
                        material: spec.candidates[descriptor.candidate].clone(),
                        site,
                        d_merit: omf - baseline,
                        gradient: (omf - baseline) / step,
                    })
                })
                .collect::<Result<Vec<_>, SynthError>>()?;
            Ok(Scan {
                candidates,
                merit: baseline,
            })
        };
        let stop = Stop::never();
        let before = merit.score(&design, &rows, stop).unwrap().0;
        // The starting merit of tests/environment_synthesis.mjs at JS 7c9762f.
        assert!((before - 0.17086202483552237).abs() < 1e-10, "{before}");
        for max_layers in [4, 6] {
            let settings = GeSettings {
                max_layers,
                max_steps: 1,
                preserve_bulk: true,
                threads: 1,
                ..settings()
            };
            let mut observer = Rows::default();
            let outcome = run_gradual_evolution_in_environments(
                &design,
                &rows,
                &pool,
                &settings,
                NeedleEnvironments {
                    merit,
                    profile: &profile,
                },
                stop,
                &mut observer,
            )
            .unwrap();
            let after = merit.score(&outcome.design, &rows, stop).unwrap().0;
            assert!(after < before, "{after} vs {before}");
            assert!((outcome.merit - after).abs() < 1e-10);
            assert_eq!(outcome.steps, 1);
            let structural = if max_layers == 4 {
                Activity::Freeing
            } else {
                Activity::ForcedScanning
            };
            assert!(observer.activities.contains(&structural));
            assert!(outcome.design.front_layers.len() <= max_layers);
            for row in &outcome.rows {
                assert!(row.front_layers.len() <= max_layers);
                let mut recipe = design.clone();
                recipe.front_layers = row.front_layers.clone();
                recipe.back_layers = row.back_layers.clone();
                let (mf, omf) = merit.score(&recipe, &rows, stop).unwrap();
                assert!((row.merit - mf).abs() < 1e-10);
                assert!((row.optical_merit.unwrap() - omf).abs() < 1e-10);
            }
        }
    }

    #[test]
    fn evolution_scoring_only_base_matches_the_single_design_run() {
        let design = recipe();
        let mut rows = Operand::rows_of(&design);
        rows[4].weight = 0.0;
        rows[3].weight = 0.0;
        let project = |design: &Design, rows: &[Operand]| {
            let mut groups = deposits(design, rows);
            groups.truncate(2);
            groups[1].rows = vec![3, 4];
            Ok(groups)
        };
        let base = deposits(&design, &rows)[0].select_rows(&rows);
        let plain = run_gradual_evolution(&design, &base, &pool(), &settings()).unwrap();
        let profile = |_: &Design, _: &[Operand], _: &NeedleScanSpec, _: f64, _: Stop<'_>| {
            panic!("base-only GE must use the plain scan")
        };
        let grouped = run_gradual_evolution_in_environments(
            &design,
            &rows,
            &pool(),
            &settings(),
            NeedleEnvironments {
                merit: CandidateMerit::new(&project),
                profile: &profile,
            },
            Stop::never(),
            &mut Silent,
        )
        .unwrap();
        assert_eq!(
            (grouped.end, grouped.steps, grouped.merit),
            (plain.end, plain.steps, plain.merit)
        );
        let stack = |outcome: GeOutcome| {
            outcome
                .design
                .front_layers
                .iter()
                .map(|layer| (layer.material.clone(), layer.thickness_nm()))
                .collect::<Vec<_>>()
        };
        assert_eq!(stack(grouped), stack(plain));
    }

    /// What a window would hold: the rows told, with a row told again replacing the last.
    #[derive(Default)]
    struct Rows<'a> {
        held: Vec<GeRow>,
        activities: Vec<Activity>,
        reports: usize,
        stop_on_perturb: Option<&'a AtomicBool>,
    }

    impl Observer for Rows<'_> {
        fn activity(&mut self, activity: &Activity) {
            self.activities.push(activity.clone());
        }
        fn row(&mut self, row: &GeRow, info: &RowInfo) {
            if info.replaces_last {
                *self.held.last_mut().expect("a row to replace") = row.clone();
            } else {
                self.held.push(row.clone());
            }
            if let (RowKind::Perturb, Some(flag)) = (row.kind, self.stop_on_perturb) {
                flag.store(true, Ordering::Relaxed);
            }
        }
        fn reported(&mut self, _report: &Report) {
            self.reports += 1;
        }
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
            let settings = GeSettings {
                threads,
                ..settings()
            };
            let out = run_gradual_evolution(&design, &rows, &pool, &settings).unwrap();
            let rows: Vec<_> = out
                .rows
                .iter()
                .map(|r| (r.kind.name(), r.merit, stack(&r.front_layers)))
                .collect();
            (
                out.end.name(),
                out.merit,
                out.steps,
                rows,
                stack(&out.design.front_layers),
            )
        };
        let one = run(1);
        assert!(one.3.len() > 1);
        assert_eq!(run(2), one);
        assert_eq!(run(7), one);
    }

    #[test]
    fn an_observer_holds_the_rows_the_run_ends_with() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let mut heard = Rows::default();
        let out = run_gradual_evolution_with(
            &design,
            &rows,
            &pool(),
            &settings(),
            Stop::never(),
            &mut heard,
        )
        .unwrap();
        let told: Vec<(usize, f64)> = heard.held.iter().map(|r| (r.id, r.merit)).collect();
        let kept: Vec<(usize, f64)> = out.rows.iter().map(|r| (r.id, r.merit)).collect();
        assert_eq!(told, kept);
        assert!(heard.reports >= 2);
        assert_eq!(heard.held[0].kind, RowKind::Baseline);
        assert!(
            heard
                .activities
                .iter()
                .any(|a| matches!(a, Activity::SeedRefining))
        );
    }

    #[test]
    fn a_run_carrying_on_skips_the_baseline_and_counts_its_steps() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let carried = GeSettings {
            has_rows: true,
            merit_before: 0.5,
            steps_before: 1,
            ..settings()
        };
        let mut heard = Rows::default();
        let out = run_gradual_evolution_with(
            &design,
            &rows,
            &pool(),
            &carried,
            Stop::never(),
            &mut heard,
        )
        .unwrap();
        assert!(out.rows.iter().all(|r| r.kind != RowKind::Baseline));
        assert!(out.steps <= 2, "{}", out.steps);
        assert_eq!(out.rows[0].d_merit, Some(out.rows[0].merit - 0.5));
    }

    #[test]
    fn seeds_are_refined_and_the_best_is_the_first_row() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let seeded = GeSettings {
            seeds: vec![
                Seed {
                    name: "current".into(),
                    front_layers: vec![Layer::new("builtin:MgF2", 100.0)],
                    back_layers: Vec::new(),
                },
                Seed {
                    name: "quarter wave".into(),
                    front_layers: vec![Layer::new("builtin:MgF2", 99.0)],
                    back_layers: Vec::new(),
                },
            ],
            ..settings()
        };
        let mut heard = Rows::default();
        let out =
            run_gradual_evolution_with(&design, &rows, &pool(), &seeded, Stop::never(), &mut heard)
                .unwrap();
        assert_eq!(out.rows[0].kind, RowKind::Seed);
        assert!(
            heard
                .activities
                .iter()
                .any(|a| matches!(a, Activity::SmartSeeding { count: 2 }))
        );
    }

    #[test]
    fn deep_search_perturbs_the_best_design_and_a_stop_ends_it() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let flag = AtomicBool::new(false);
        let deep = GeSettings {
            deep_search: true,
            max_steps: 1,
            ..settings()
        };
        let mut heard = Rows {
            stop_on_perturb: Some(&flag),
            ..Rows::default()
        };
        let result = run_gradual_evolution_with(
            &design,
            &rows,
            &pool(),
            &deep,
            Stop::when(&flag),
            &mut heard,
        );
        assert!(matches!(result, Err(SynthError::Stopped)));
        assert!(heard.held.iter().any(|r| r.kind == RowKind::Perturb));
        assert!(
            heard
                .activities
                .iter()
                .any(|a| matches!(a, Activity::Perturbing))
        );
    }

    #[test]
    fn a_stop_before_the_run_ends_it_at_once() {
        let design = design();
        let rows = Operand::rows_of(&design);
        let flag = AtomicBool::new(true);
        let result = run_gradual_evolution_with(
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
