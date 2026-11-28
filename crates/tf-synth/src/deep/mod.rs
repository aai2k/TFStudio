//! Deep synthesis: the synthesis lab's giga4 method on TFStudio's merit and engines.
//!
//! The start is gradual evolution with the deep needle, floor-thick pairs and raced refinements,
//! after a coupled-cavity comb where the targets are pass and stop bands, or the given design
//! refined. A search over the layer structure then opens a window of the design, rebuilds it, and
//! accepts by record-to-record travel with adaptive operator weights. Every random draw is made on
//! the calling thread from the run's stream and every refinement is a job on the runner, so the
//! result does not depend on the thread count.
//!
//! References: Tikhonravov, Trubetskov and DeBell, Appl. Opt. 35, 5493 (1996) and Appl. Opt. 46,
//! 704 (2007); Trubetskov, Appl. Opt. 59, A75 (2020); Dueck, J. Comput. Phys. 104, 86 (1993);
//! Ropke and Pisinger, Transp. Sci. 40, 455 (2006); Jamieson and Talwalkar, AISTATS 2016.
//!
//! Units: thicknesses in nm, merit dimensionless.

mod accept;
mod children;
mod comb;
mod cycle;
mod evaluator;
mod evolution;
mod film;
mod moves;
mod needle;
mod points;
mod prep;
mod race;
#[cfg(test)]
mod reference_tests;
mod run;
mod runner;
mod search;
mod start;
mod steps;
mod trace;

pub use comb::{Seed as CombSeed, build_seed};
pub use evaluator::{RefineOpts, Spec, SpecInput};
pub use evolution::{GeOpts, GeStop};
pub use film::{Film, Held, Stack};
pub use moves::{DESTROYS, REPAIRS};
pub use race::RaceOpts;
pub use run::{DeepEvent, DeepObserver, Mute, Phase};
pub use search::{SearchOpts, SearchStats};
pub use start::StartKind;
pub use trace::{DEFAULT_TARGET_MF, Trace};

use crate::error::SynthError;
use crate::hooks::Stop;
use crate::{CandidateMerit, NeedleEnvironments};
use evaluator::rows_difference;
use run::Run;
use runner::Runner;
use search::{SearchStart, run_search};
use start::run_start;
use tf_design::{Design, Side};
use tf_merit::{
    Context, Kind, Operand, analytic_scan_available, densify_for_run, full_newton_supported,
};

/// The method's constants by part: the comb is on or off, and gradual evolution, the race, the
/// search and the refinement have their own.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DeepMethod {
    pub comb: bool,
    pub ge: GeOpts,
    pub race: RaceOpts,
    pub search: SearchOpts,
    pub refine: RefineOpts,
}

impl DeepMethod {
    pub const DEFAULT: DeepMethod = DeepMethod {
        comb: true,
        ge: GeOpts::DEFAULT,
        race: RaceOpts::DEFAULT,
        search: SearchOpts::DEFAULT,
        refine: RefineOpts::DEFAULT,
    };
}

impl Default for DeepMethod {
    fn default() -> DeepMethod {
        DeepMethod::DEFAULT
    }
}

/// The conditions the method was measured under in the synthesis lab: a 20 nm floor and a cap of 40
/// layers.
pub const DEFAULT_FLOOR_NM: f64 = 20.0;
pub const DEFAULT_MAX_LAYERS: usize = 40;

/// What a deep synthesis run is given.
#[derive(Clone, Debug)]
pub struct DeepSettings {
    /// The thinnest a layer may be, nm; 0 is a run without a floor, which turns the pair moves off.
    pub d_min_nm: f64,
    /// The thickest a layer may be, nm.
    pub d_max_nm: f64,
    pub max_layers: usize,
    /// The seed of the run's random stream; with the same design and settings the run repeats,
    /// whatever the thread count.
    pub seed: u32,
    /// The jobs that run side by side.
    pub threads: usize,
    pub method: DeepMethod,
    /// The merit the run stops at.
    pub target_merit: f64,
}

impl Default for DeepSettings {
    fn default() -> DeepSettings {
        DeepSettings {
            d_min_nm: DEFAULT_FLOOR_NM,
            d_max_nm: f64::INFINITY,
            max_layers: DEFAULT_MAX_LAYERS,
            seed: 1,
            threads: 1,
            method: DeepMethod::DEFAULT,
            target_merit: DEFAULT_TARGET_MF,
        }
    }
}

/// How the run refines: with the exact Hessian (`newton`) or Gauss-Newton, and why not exact.
#[derive(Clone, Debug, PartialEq)]
pub struct RefineParts {
    pub newton: bool,
    /// `environments`, `surface`, `cone` or `operands` where Gauss-Newton stands in.
    pub why: Option<&'static str>,
}

/// Which parts of the method a run uses, and why the others are off. The method assumes its own case
/// (one surface, T and R targets, pass points, a floor); on any other merit function the run falls
/// back part by part: the refinement to Gauss-Newton, the half-wave moves without pass points, the
/// comb without pass and stop bands, the pair moves without a floor.
#[derive(Clone, Debug, PartialEq)]
pub struct Parts {
    pub refine: RefineParts,
    pub half_wave_on: bool,
    pub half_wave_why: Option<&'static str>,
    pub pass_points: usize,
    pub comb_on: bool,
    pub comb_why: Option<&'static str>,
    pub pass_runs: usize,
    pub pairs_on: bool,
    pub pairs_why: Option<&'static str>,
}

fn parts_of(spec: &Spec, grouped: bool) -> Parts {
    let applies = comb::comb_applies(spec);
    let pass_points = points::pass_indices(&applies.points).len();
    let why = gauss_newton_reason(spec, grouped);
    Parts {
        refine: RefineParts {
            newton: why.is_none(),
            why,
        },
        half_wave_on: pass_points > 0,
        half_wave_why: (pass_points == 0).then_some("noPassPoints"),
        pass_points,
        comb_on: applies.on,
        comb_why: applies.why,
        pass_runs: applies.pass_runs,
        pairs_on: spec.floor > 0.0,
        pairs_why: (spec.floor <= 0.0).then_some("noFloor"),
    }
}

fn gauss_newton_reason(spec: &Spec, grouped: bool) -> Option<&'static str> {
    if grouped {
        return Some("environments");
    }
    let Ok(context) = Context::new(&spec.design_of(&[])) else {
        return Some("operands");
    };
    let single = matches!(context.surface_mode(), "front_only" | "back_only");
    if !single || context.is_full_system() {
        Some("surface")
    } else if context.cone_active() {
        Some("cone")
    } else {
        (!full_newton_supported(&context, &spec.rows)).then_some("operands")
    }
}

/// What the start did, for the window.
#[derive(Clone, Debug)]
pub struct StartSummary {
    pub kind: StartKind,
    pub mf: f64,
    pub layers: usize,
    pub steps: usize,
    pub reason: Option<GeStop>,
    pub comb: Option<(f64, usize)>,
    pub trimmed_from: Option<usize>,
}

/// What a deep synthesis run ends with.
#[derive(Clone, Debug)]
pub struct DeepOutcome {
    /// The best design within the layer cap, none when there is none.
    pub best: Option<Held>,
    /// The run was stopped, or a job was lost; the design is then the best so far.
    pub stopped: bool,
    pub parts: Parts,
    pub start: Option<StartSummary>,
    pub search: Option<SearchStats>,
    pub trace: Trace,
    pub seed: u32,
    /// Which coating the layers belong to.
    pub side: Side,
}

fn active_side(design: &Design) -> Side {
    if design.surface_mode() == "back_only" {
        Side::Back
    } else {
        Side::Front
    }
}

fn start_layers(design: &Design, side: Side) -> Vec<Film> {
    let layers = if side == Side::Back {
        &design.back_layers
    } else {
        &design.front_layers
    };
    layers
        .iter()
        .map(|l| Film::new(l.material.as_deref().unwrap_or(""), l.thickness_nm()))
        .collect()
}

fn summary(started: &start::Started, spec: &Spec) -> StartSummary {
    let _ = spec;
    StartSummary {
        kind: started.kind,
        mf: started.x.mf,
        layers: started.x.layers.len(),
        steps: started.ge.map_or(0, |g| g.0),
        reason: started.ge.map(|g| g.1),
        comb: started.comb.as_ref().map(|c| (c.mf, c.layers.len())),
        trimmed_from: started.trimmed_from,
    }
}

/// Synthesizes the active coating of `design` against `rows` from the layers it holds, or from
/// nothing when it holds none. The thickness rows and the rows that are off are left out of the
/// fit: the floor and ceiling of `settings` stand for them. The design carries the definitions of
/// the materials of `pool`.
///
/// A Stop, or a job lost, ends the run on the best design so far, reported in the outcome with
/// `stopped` set.
pub fn run_deep_synthesis_with(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &DeepSettings,
    stop: Stop<'_>,
    observer: &mut dyn DeepObserver,
) -> Result<DeepOutcome, SynthError> {
    let runner = Runner::new(settings.threads, stop, None);
    run_deep(design, rows, pool, settings, runner, observer)
}

/// Synthesizes the active coating on the environments that count in the merit.
/// The environments and needle profile are built from each candidate recipe and its current rows.
/// When only the base environment counts, the run uses the same path as [`run_deep_synthesis_with`].
pub fn run_deep_synthesis_in_environments(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &DeepSettings,
    environments: NeedleEnvironments<'_>,
    stop: Stop<'_>,
    observer: &mut dyn DeepObserver,
) -> Result<DeepOutcome, SynthError> {
    let runner = Runner::new(settings.threads, stop, Some(environments));
    run_deep(design, rows, pool, settings, runner, observer)
}

fn environment_rows(
    merit: CandidateMerit<'_>,
    design: &Design,
    rows: Vec<Operand>,
) -> Result<(Vec<Operand>, bool), SynthError> {
    let groups = merit.groups(design, &rows, Stop::never())?;
    let mut counted = groups.iter().filter(|group| group.has_weighted_rows(&rows));
    if let (Some(base), None) = (counted.next(), counted.next())
        && base.base
    {
        return Ok((
            base.select_rows(&rows)
                .into_iter()
                .filter(|row| row.enabled)
                .collect(),
            false,
        ));
    }

    let mut assigned = vec![false; rows.len()];
    for index in groups.into_iter().flat_map(|group| group.rows) {
        if let Some(active) = assigned.get_mut(index) {
            *active = true;
        }
    }
    Ok((
        rows.into_iter()
            .zip(assigned)
            .filter_map(|(row, active)| active.then_some(row))
            .collect(),
        true,
    ))
}

fn cap_environment_scan(merit: CandidateMerit<'_>, spec: &Spec) -> Result<bool, SynthError> {
    let probe = spec.design_of(&[Film::new(&spec.pool[0], 100.0)]);
    for group in merit.groups(&probe, &spec.rows, Stop::never())? {
        let rows = group.select_rows(&spec.rows);
        if !rows.iter().any(points::counts_optically) {
            continue;
        }
        let context = Context::new(&group.design)?;
        if !analytic_scan_available(&context) || rows_difference(&context, &rows) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn run_deep(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &DeepSettings,
    mut runner: Runner<'_>,
    observer: &mut dyn DeepObserver,
) -> Result<DeepOutcome, SynthError> {
    let mut enabled: Vec<Operand> = rows
        .iter()
        .filter(|op| op.enabled && !matches!(op.kind, Kind::Constraint { .. }))
        .cloned()
        .collect();
    if let Some(source) = runner.environments {
        let (rows, grouped) = environment_rows(source.merit, design, enabled)?;
        enabled = rows;
        runner.environments = grouped.then_some(source);
    }
    if !enabled.iter().any(points::counts_optically) {
        return Err(SynthError::NoRows);
    }
    if pool.is_empty() {
        return Err(SynthError::NoMaterials);
    }
    let side = active_side(design);
    let layers = if side == Side::Back {
        &design.back_layers
    } else {
        &design.front_layers
    };
    if layers.iter().any(|l| l.locked == Some(true)) {
        return Err(SynthError::Locked);
    }
    let method = settings.method;
    let mut spec = Spec::new(SpecInput {
        design,
        rows: densify_for_run(enabled, design),
        pool: pool.to_vec(),
        floor_nm: settings.d_min_nm,
        ceiling_nm: settings.d_max_nm.max(settings.d_min_nm + 1.0),
        max_layers: settings.max_layers,
        refine: method.refine,
        target_mf: settings.target_merit,
    })?;
    if let Some(source) = runner.environments {
        spec.capped_scan = cap_environment_scan(source.merit, &spec)?;
    }
    let mut parts = parts_of(&spec, runner.environments.is_some());
    observer.started(&parts);
    let start = start_layers(design, side);
    let mut run = Run::new(spec, runner, settings.seed, method.race, observer);
    let mut out = DeepOutcome {
        best: None,
        stopped: false,
        parts: parts.clone(),
        start: None,
        search: None,
        trace: Trace::default(),
        seed: settings.seed,
        side,
    };
    let result = start_and_search(&mut run, &start, &method, &mut out, &mut parts);
    out.stopped = match result {
        Ok(()) => run.stopped(),
        Err(SynthError::Stopped) => true,
        Err(other) => return Err(other),
    };
    out.parts = parts;
    out.best = run.best.take();
    out.trace = std::mem::take(&mut run.log.trace);
    Ok(out)
}

/// The start, then the search unless Stop came first. `out` gathers what the result reports as each
/// phase ends, so a lost job still returns it.
fn start_and_search(
    run: &mut Run<'_>,
    layers: &[Film],
    method: &DeepMethod,
    out: &mut DeepOutcome,
    parts: &mut Parts,
) -> Result<(), SynthError> {
    let started = run_start(run, layers, method.comb, method.ge)?;
    out.start = Some(summary(&started, run.ev.spec()));
    if started.comb_why == Some("noPeriod") {
        parts.comb_on = false;
        parts.comb_why = Some("noPeriod");
    }
    if run.stopped() {
        return Ok(());
    }
    run.emit(DeepEvent::Phase(Phase::Search));
    let from = SearchStart {
        x: started.x,
        comb: started.comb,
        grow_comb: started.grow_comb,
    };
    let (_, stats) = run_search(run, &from, method.search)?;
    out.search = Some(stats);
    Ok(())
}
