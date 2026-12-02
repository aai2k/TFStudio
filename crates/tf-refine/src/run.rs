//! One refinement run as the Refinement window starts it: a method, or a list of methods tried
//! one after another from the same start with the best result kept, or the multi-start of damped
//! least squares. The tests in `tests/run.rs` compare results with the JavaScript app.
//!
//! A run is told what happens through [`Hooks`]: when it starts, the readout as it goes, a row
//! for each method that ran to its own end, and whether the user has asked it to stop. A stopped
//! run still returns the best design it had found, and its [`RunOutcome::completed`] is false.
//!
//! Restarts are reported in seed order. The first to reach the lowest merit wins a tie.
//! The iteration count of a multi-start is the sum over its restarts.

use crate::engine::{Engine, Options};
use crate::error::RefineError;
use crate::grouped::{EnvironmentGroup, Group, Grouped};
use crate::method::Method;
use crate::rng::Rng;
use crate::stopping::StopReason;
use std::sync::Arc;
use tf_design::{Design, mirror_layers};
use tf_merit::{Context, Kind, Operand, Workers, densify_for_run, evaluate_in};
use web_time::{Duration, Instant};

/// The merit under which a run is said to have reached its target (the six decimals the window
/// shows).
const TARGET_MERIT: f64 = 1e-6;

/// The minimum layer thickness after a restart perturbation, in nm.
const RESTART_FLOOR_NM: f64 = 1.0;

/// The restarts of a multi-start, and the percentage each moves a thickness by, when a run is
/// given none.
pub const DEFAULT_RESTARTS: usize = 20;
pub const DEFAULT_PERTURB_PERCENT: f64 = 30.0;

/// What a run is asked to do with each method: a [`Method`], or damped least squares from
/// perturbed starts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum RunMethod {
    Engine(Method),
    /// Damped least squares from several perturbed starts, keeping the best.
    DlsMulti,
}

impl RunMethod {
    /// The methods `all` tries, in the order it tries them: the multi-start last, being the
    /// slowest.
    pub const ALL: [RunMethod; 9] = [
        RunMethod::Engine(Method::ConjugateGradient),
        RunMethod::Engine(Method::DampedLeastSquares),
        RunMethod::Engine(Method::Newton),
        RunMethod::Engine(Method::NewtonCg),
        RunMethod::Engine(Method::Sqp),
        RunMethod::Engine(Method::TrustRegionNewton),
        RunMethod::Engine(Method::DifferentialEvolution),
        RunMethod::Engine(Method::SimulatedAnnealing),
        RunMethod::DlsMulti,
    ];

    /// The name the app uses: that of the method, or `dls-multi`.
    pub fn name(self) -> &'static str {
        match self {
            RunMethod::Engine(method) => method.name(),
            RunMethod::DlsMulti => "dls-multi",
        }
    }

    /// The method of an app name, none for a name no method has.
    pub fn from_name(name: &str) -> Option<RunMethod> {
        if name == "dls-multi" {
            return Some(RunMethod::DlsMulti);
        }
        Method::from_name(name).map(RunMethod::Engine)
    }

    /// Whether a run of the method draws random numbers, so that its seed matters.
    pub fn is_stochastic(self) -> bool {
        match self {
            RunMethod::Engine(method) => method.is_stochastic(),
            RunMethod::DlsMulti => true,
        }
    }

    /// Fixed comparison budget for Try all. Multi-start applies it to each restart.
    pub fn default_iterations(self) -> usize {
        match self {
            RunMethod::Engine(Method::ConjugateGradient) => 600,
            RunMethod::Engine(Method::DampedLeastSquares) => 500,
            RunMethod::Engine(
                Method::Newton | Method::NewtonCg | Method::Sqp | Method::TrustRegionNewton,
            ) => 200,
            RunMethod::Engine(Method::SimulatedAnnealing) => 400,
            RunMethod::Engine(Method::DifferentialEvolution) => 250,
            RunMethod::DlsMulti => 500,
        }
    }

    /// The solver can stop at convergence throughout a single-method run.
    /// Give it four comparison budgets before the automatic safety ceiling.
    pub fn automatic_iterations(self) -> usize {
        4 * self.default_iterations()
    }
}

/// The settings of one run.
#[derive(Clone, Debug, PartialEq)]
pub struct RunSettings {
    /// The methods, tried in this order from the same start. One method is a run of its own.
    pub methods: Vec<RunMethod>,
    /// Optional iteration limit for each method and each multi-start restart.
    pub max_iterations: Option<usize>,
    /// Without an explicit limit, use automatic safety ceilings for method lists too.
    pub automatic_limits: bool,
    /// Maximum native workers for this run. None selects the available CPUs.
    pub threads: Option<usize>,
    /// The restarts of a multi-start.
    pub restarts: usize,
    /// How far each restart moves each free thickness, in percent either way.
    pub perturb_percent: f64,
    /// The seed of the random numbers; none draws one, which the outcome reports.
    pub seed: Option<u32>,
    /// The thinnest any layer may get, nm; none keeps the engine's own floor.
    pub min_thickness_nm: Option<f64>,
}

impl RunSettings {
    /// A run of `methods` with the default restarts and no seed.
    pub fn new(methods: Vec<RunMethod>) -> RunSettings {
        RunSettings {
            methods,
            max_iterations: None,
            automatic_limits: false,
            threads: None,
            restarts: DEFAULT_RESTARTS,
            perturb_percent: DEFAULT_PERTURB_PERCENT,
            seed: None,
            min_thickness_nm: None,
        }
    }

    fn iteration_limit(&self, method: RunMethod) -> usize {
        self.max_iterations.unwrap_or_else(|| {
            if self.automatic_limits || self.methods.len() == 1 {
                method.automatic_iterations()
            } else {
                method.default_iterations()
            }
        })
    }

    /// Whether the settings are ones a run can take, and if not, which is not.
    pub fn check(&self) -> Result<(), RefineError> {
        if self.methods.is_empty() {
            return Err(RefineError::Settings(
                "a run takes a method or a non-empty list of methods".into(),
            ));
        }
        for (i, method) in self.methods.iter().enumerate() {
            if self.methods[..i].contains(method) {
                return Err(RefineError::Settings(format!(
                    "the method {} appears twice in the list",
                    method.name()
                )));
            }
        }
        if self.max_iterations == Some(0) {
            return Err(RefineError::Settings(
                "the iterations are a whole number of 1 or more".into(),
            ));
        }
        if self.threads == Some(0) {
            return Err(RefineError::Settings("threads must be at least one".into()));
        }
        if self.restarts == 0 {
            return Err(RefineError::Settings(
                "the restarts are a whole number of 1 or more".into(),
            ));
        }
        if !(self.perturb_percent.is_finite() && self.perturb_percent >= 0.0) {
            return Err(RefineError::Settings(
                "the perturbation is a number of 0 or more".into(),
            ));
        }
        if self.seed == Some(0) {
            return Err(RefineError::Settings(
                "the seed is a whole number from 1 to 2^32 - 1".into(),
            ));
        }
        Ok(())
    }
}

/// How a run ended, in the words of the window's badge.
#[derive(Clone, Debug, PartialEq)]
pub enum RunEnd {
    /// The merit reached the target.
    Target,
    /// The iterations ran out.
    MaxIterations,
    /// The merit stopped falling.
    Stalled,
    /// Of the methods of a list, this one gave the best result.
    BestOf(RunMethod),
    /// A multi-start ran its last restart.
    RestartsDone,
    /// The user stopped the run.
    Stopped,
    /// No enabled row to score.
    NoRows,
    /// A row cannot be scored: `Row N TYPE: reason`.
    InvalidRow(String),
}

impl RunEnd {
    /// The name the app uses: `target`, `maxiter`, `stalled`, `best:<method>`, `restartsDone`,
    /// `stopped`, `noOperands` or `invalidOperand`.
    pub fn name(&self) -> String {
        match self {
            RunEnd::Target => "target".into(),
            RunEnd::MaxIterations => "maxiter".into(),
            RunEnd::Stalled => "stalled".into(),
            RunEnd::BestOf(method) => format!("best:{}", method.name()),
            RunEnd::RestartsDone => "restartsDone".into(),
            RunEnd::Stopped => "stopped".into(),
            RunEnd::NoRows => "noOperands".into(),
            RunEnd::InvalidRow(_) => "invalidOperand".into(),
        }
    }
}

/// A method that ran to its own end: a row of the Design History.
#[derive(Clone, Debug)]
pub struct MethodRecord {
    pub method: RunMethod,
    /// The restarts of a multi-start.
    pub restarts: Option<usize>,
    pub iterations: usize,
    pub merit: f64,
    pub optical_merit: f64,
    /// The design at the best point.
    pub design: Design,
    /// The merit after each iteration, as `(iteration, merit)`.
    pub history: Vec<(usize, f64)>,
    pub seed: Option<u32>,
}

/// The readout as a run goes.
#[derive(Clone, Debug)]
pub struct Progress<'a> {
    /// Which method of the list is running, and where it stands in the list.
    pub method: RunMethod,
    pub method_index: usize,
    /// The restarts of a multi-start that have ended.
    pub restarts_done: usize,
    /// The iterations of the whole run so far.
    pub iteration: usize,
    /// The lowest merit the running method has reached.
    pub merit: f64,
    /// The optical merit at that point.
    pub optical_merit: f64,
    /// The lowest merit of the run so far.
    pub best_merit: f64,
    /// The design at the best point of the running method.
    pub design: &'a Design,
}

/// What a run tells, and asks of, whoever started it.
pub trait Hooks {
    /// Whether the user has asked the run to stop. It is asked between iterations.
    fn cancelled(&self) -> bool {
        false
    }

    /// The run has started. `seed` is the seed of its random numbers, none for a run that draws
    /// none.
    fn started(&mut self, _seed: Option<u32>) {}

    /// The merit and optical merit of the design the run starts from.
    fn start_values(&mut self, _merit: f64, _optical_merit: f64) {}

    /// A method of the run is about to start, at its zero-based index in the list.
    fn method_started(&mut self, _method: RunMethod, _index: usize) {}

    /// The shortest time between two [`Hooks::progress`] calls of one method; none asks for one
    /// after every iteration.
    fn progress_interval(&self) -> Option<Duration> {
        None
    }

    /// The readout changed.
    fn progress(&mut self, _progress: &Progress<'_>) {}

    /// A method ran to its own end.
    fn record(&mut self, _record: &MethodRecord) {}
}

/// Hooks that ask nothing and tell nobody.
pub struct Quiet;

impl Hooks for Quiet {}

/// What a run came to.
#[derive(Clone, Debug)]
pub struct RunOutcome {
    /// Whether the run got to its end and was not stopped. Only a completed run's design is its
    /// answer.
    pub completed: bool,
    pub end: RunEnd,
    /// The lowest merit and its optical merit, none where no design was scored.
    pub merit: Option<f64>,
    pub optical_merit: Option<f64>,
    /// The merit and optical merit of the design the run started from.
    pub initial_merit: Option<f64>,
    pub initial_optical_merit: Option<f64>,
    /// The iterations of every method of the run.
    pub iterations: usize,
    /// The design at the best point: the start where no method improved on it. None for a run
    /// that ended before it started.
    pub design: Option<Design>,
    /// The seed of the random numbers, none for a run that drew none.
    pub seed: Option<u32>,
    /// The rows of the Design History, one for each method that ran to its own end.
    pub records: Vec<MethodRecord>,
}

impl RunOutcome {
    fn ended(end: RunEnd) -> RunOutcome {
        RunOutcome {
            completed: false,
            end,
            merit: None,
            optical_merit: None,
            initial_merit: None,
            initial_optical_merit: None,
            iterations: 0,
            design: None,
            seed: None,
            records: Vec::new(),
        }
    }
}

/// What one engine run gave: the best point it reached.
struct EngineRun {
    merit: f64,
    optical_merit: f64,
    design: Design,
    iterations: usize,
    /// Whether the iteration cap, and not the engine's own end, stopped it.
    hit_cap: bool,
    history: Vec<(usize, f64)>,
}

/// The best design of a run so far.
struct Best {
    merit: f64,
    optical_merit: Option<f64>,
    design: Design,
    method: Option<RunMethod>,
}

impl Best {
    fn at_engine(engine: &Engine, design: &Design) -> Self {
        Self {
            merit: engine.merit(),
            optical_merit: Some(engine.optical_merit()),
            design: engine.design(design),
            method: None,
        }
    }
}

struct Flow<'h> {
    base: Design,
    rows: Vec<Operand>,
    groups: Option<Arc<Grouped>>,
    workers: Workers,
    settings: RunSettings,
    seed: Option<u32>,
    hooks: &'h mut dyn Hooks,
    best: Best,
    iteration_offset: usize,
    last_emit: Option<Instant>,
}

impl Flow<'_> {
    fn single(&self) -> bool {
        self.settings.methods.len() == 1
    }

    fn options(&self, method: Method, max_iterations: usize) -> Options {
        Options {
            method,
            max_iterations,
            seed: if method.is_stochastic() {
                self.seed
            } else {
                None
            },
            min_thickness_nm: self
                .settings
                .min_thickness_nm
                .unwrap_or(Options::default().min_thickness_nm),
            ..Options::default()
        }
    }

    /// The projected design and merit that the damped least squares engine starts from.
    fn score_start(&self, design: &Design) -> Result<Best, RefineError> {
        let engine = Engine::with_groups(
            design,
            &self.rows,
            self.options(Method::DampedLeastSquares, 1),
            self.groups.clone(),
            self.workers.clone(),
        )?;
        Ok(Best::at_engine(&engine, design))
    }

    fn emit(&mut self, run: &RunProgress, engine: &Engine, force: bool) {
        let interval = self.hooks.progress_interval();
        let due = force
            || match (interval, self.last_emit) {
                (None, _) | (_, None) => true,
                (Some(gap), Some(at)) => at.elapsed() >= gap,
            };
        if !due {
            return;
        }
        self.last_emit = Some(Instant::now());
        let mut design = self.base.clone();
        design.set_variable_thicknesses(engine.best_thicknesses_nm());
        let merit = engine.best_merit();
        self.hooks.progress(&Progress {
            method: run.method,
            method_index: run.method_index,
            restarts_done: run.restarts_done,
            iteration: run.offset + engine.iterations(),
            merit,
            optical_merit: engine.best_optical_merit(),
            best_merit: self.best.merit.min(merit),
            design: &design,
        });
    }

    /// One engine from `start` to its end or to `max_iterations`, and the best point it reached.
    /// With `run`, it tells the hooks how it goes.
    fn engine_run(
        &mut self,
        start: &Design,
        method: Method,
        max_iterations: usize,
        run: Option<&RunProgress>,
    ) -> Result<EngineRun, RefineError> {
        let engine = Engine::with_groups(
            start,
            &self.rows,
            self.options(method, max_iterations),
            self.groups.clone(),
            self.workers.clone(),
        )?;
        // A single SQP run compares feasible designs within its own thickness box.
        if self.single() && method == Method::Sqp {
            self.best = Best::at_engine(&engine, start);
        }
        iterate(engine, start, max_iterations, |engine, force| {
            if let Some(run) = run {
                self.emit(run, engine, force);
            }
            self.hooks.cancelled()
        })
    }

    fn multi_start(
        &mut self,
        count: usize,
        max_iterations: usize,
        run: &RunProgress,
    ) -> Result<Option<EngineRun>, RefineError> {
        let options = self.options(Method::DampedLeastSquares, max_iterations);
        let inputs = restarts::Starts {
            design: &self.base,
            rows: &self.rows,
            groups: self.groups.clone(),
            workers: &self.workers,
            options,
            percent: self.settings.perturb_percent,
            seed: self.seed.unwrap_or(1),
        };
        inputs.run(count, run, self.best.merit, self.hooks)
    }
}

mod restarts;

/// Drive the same solver for interactive runs and independent restarts. Observe is called
/// on the starting point, after each cycle and on the final point. It also checks Stop.
fn iterate(
    mut engine: Engine,
    start: &Design,
    limit: usize,
    mut observe: impl FnMut(&Engine, bool) -> bool,
) -> Result<EngineRun, RefineError> {
    let mut history = vec![(0, engine.merit())];
    let mut stopped = observe(&engine, true);
    while !stopped && !engine.is_converged() && engine.iterations() < limit {
        engine.step()?;
        history.push((engine.iterations(), engine.best_merit()));
        stopped = observe(&engine, false);
    }
    let hit_cap = !engine.is_converged() || engine.stopped_by() == Some(StopReason::Iterations);
    observe(&engine, true);
    engine.restore_best();
    Ok(EngineRun {
        merit: engine.best_merit(),
        optical_merit: engine.optical_merit(),
        design: engine.design(start),
        iterations: engine.iterations(),
        hit_cap,
        history,
    })
}

/// Where a method stands in the run, for its progress.
#[derive(Clone, Copy)]
struct RunProgress {
    method: RunMethod,
    method_index: usize,
    restarts_done: usize,
    /// The iterations of the methods before it.
    offset: usize,
}
/// The random stream of restart `restart` of a run seeded with `seed`: each restart has one of
/// its own, so it draws the same perturbation in whatever order the restarts run.
fn restart_rng(seed: u32, restart: usize) -> Rng {
    Rng::new(seed.wrapping_add((restart as u32).wrapping_mul(0x9E37_79B9)))
}

/// `design` with the thickness of each free layer the surface mode optimizes scaled by a factor
/// in `[1 - f, 1 + f]`, `f` the percentage as a fraction, drawing in the order front then back;
/// locked layers keep theirs. The range is relative to each layer, so a thick layer stays thick;
/// only the 1 nm floor applies.
fn perturbed(design: &Design, percent: f64, rng: &mut Rng) -> Design {
    let f = percent.max(0.0) / 100.0;
    let jitter = |layers: &[tf_design::Layer], rng: &mut Rng| -> Vec<tf_design::Layer> {
        layers
            .iter()
            .map(|layer| {
                let mut layer = layer.clone();
                if layer.locked != Some(true) {
                    let scaled = layer.thickness_nm() * (1.0 + f * (rng.next() * 2.0 - 1.0));
                    layer.thickness_nm = Some(scaled.max(RESTART_FLOOR_NM));
                }
                layer
            })
            .collect()
    };
    let mut out = design.clone();
    match design.surface_mode() {
        "both_independent" => {
            out.front_layers = jitter(&design.front_layers, rng);
            out.back_layers = jitter(&design.back_layers, rng);
        }
        "back_only" => out.back_layers = jitter(&design.back_layers, rng),
        "symmetric" => {
            out.front_layers = jitter(&design.front_layers, rng);
            out.back_layers = mirror_layers(&out.front_layers);
        }
        _ => out.front_layers = jitter(&design.front_layers, rng),
    }
    out
}

/// The rows of `rows` that are on, as the run scores them: the sample counts of the design's
/// fringes, and the densified grid of a range target with a narrow feature.
fn rows_of_run(design: &Design, rows: &[Operand]) -> Vec<Operand> {
    densify_for_run(
        rows.iter().filter(|op| op.enabled).cloned().collect(),
        design,
    )
}

/// The first row that cannot be scored, as `Row N TYPE: reason`. The rows are read at their
/// default steps, since all the check asks is whether each can be evaluated and a fine step over
/// a wide band takes seconds.
fn first_row_error(design: &Design, rows: &[Operand]) -> Option<String> {
    let context = Context::new(design).ok()?;
    first_row_error_in(&context, rows).map(|(_, message)| message)
}

fn first_row_error_in(context: &Context, rows: &[Operand]) -> Option<(usize, String)> {
    let at_default: Vec<Operand> = rows
        .iter()
        .map(|op| Operand {
            flag: None,
            ..op.clone()
        })
        .collect();
    let sampled = tf_merit::with_fringe_sample_counts(&at_default, context);
    let evaluation = evaluate_in(context, &sampled);
    evaluation.errors.iter().enumerate().find_map(|(i, error)| {
        error
            .as_ref()
            .map(|e| (i, format!("Row {} {}: {e}", i + 1, rows[i].type_code)))
    })
}

/// How a run of one method ended: the target, the iteration cap, or the merit no longer falling.
fn end_of(merit: f64, hit_cap: bool) -> RunEnd {
    if merit < TARGET_MERIT {
        RunEnd::Target
    } else if hit_cap {
        RunEnd::MaxIterations
    } else {
        RunEnd::Stalled
    }
}

/// Refines `design` against `rows` as the Refinement window runs it: each method of the
/// settings from the start of the design, the best result kept. Rows that are off are left out,
/// and a row that cannot be scored refuses the run.
pub fn run_refinement(
    design: &Design,
    rows: &[Operand],
    settings: &RunSettings,
    hooks: &mut dyn Hooks,
) -> Result<RunOutcome, RefineError> {
    settings.check()?;
    if hooks.cancelled() {
        return Ok(RunOutcome::ended(RunEnd::Stopped));
    }
    if !rows.iter().any(|op| op.enabled) {
        return Ok(RunOutcome::ended(RunEnd::NoRows));
    }
    if let Some(message) = first_row_error(design, rows) {
        return Ok(RunOutcome::ended(RunEnd::InvalidRow(message)));
    }
    let merit = PreparedMerit::base(
        rows_of_run(design, rows),
        Workers::for_run(settings.threads),
    );
    run_prepared(design, merit, settings, hooks)
}

fn rows_for_group(rows: &[Operand], selected: &[usize]) -> Vec<Operand> {
    let mut out = rows.to_vec();
    for (i, row) in out.iter_mut().enumerate() {
        row.enabled &= selected.contains(&i);
    }
    out
}

/// Refines a shared recipe on the mean squared merit of the selected environments. Each group
/// names its rows in the input list and supplies the materials and thickness scale it sees.
pub fn run_refinement_in_environments(
    design: &Design,
    rows: &[Operand],
    environments: Vec<EnvironmentGroup>,
    settings: &RunSettings,
    hooks: &mut dyn Hooks,
) -> Result<RunOutcome, RefineError> {
    settings.check()?;
    if hooks.cancelled() {
        return Ok(RunOutcome::ended(RunEnd::Stopped));
    }
    if environments.is_empty() {
        return Ok(RunOutcome::ended(RunEnd::NoRows));
    }
    let base = Context::new(design)?;
    let variables = base.thicknesses_nm().len();
    let sampled = densify_for_run(rows.to_vec(), design);
    let mut first_error = None;
    let workers = Workers::for_run(settings.threads);
    let mut groups = Vec::new();
    let mut uses_base = false;
    for env in environments {
        if hooks.cancelled() {
            return Ok(RunOutcome::ended(RunEnd::Stopped));
        }
        let context = Context::with_workers(&env.design, workers.clone())?;
        if context.thicknesses_nm().len() != variables
            || context.surface_mode() != base.surface_mode()
            || context.front_layer_count() != base.front_layer_count()
            || env.factors.len() != variables
            || env.factors.iter().any(|&f| !f.is_finite() || f <= 0.0)
        {
            return Err(RefineError::Settings(
                "invalid environment layer mapping".into(),
            ));
        }
        let group_rows = rows_for_group(rows, &env.rows);
        if let Some((index, message)) = first_row_error_in(&context, &group_rows)
            && first_error
                .as_ref()
                .is_none_or(|(previous, _)| index < *previous)
        {
            first_error = Some((index, message));
        }
        let counted = group_rows.iter().filter(|op| {
            let has_residual = !matches!(op.kind, Kind::Blank | Kind::Dmfs | Kind::Constant);
            has_residual && op.enabled && op.weight > 0.0
        });
        if counted.clone().next().is_some() {
            uses_base |= env.base;
            groups.push(Group {
                context,
                factors: env.factors,
                rows: rows_for_group(&sampled, &env.rows),
                optical: counted
                    .into_iter()
                    .any(|op| !op.kind.is_manufacturability(&op.type_code)),
            });
        }
    }
    if let Some((_, message)) = first_error {
        return Ok(RunOutcome::ended(RunEnd::InvalidRow(message)));
    }
    let merit = PreparedMerit::environments(groups, uses_base, workers);
    run_prepared(design, merit, settings, hooks)
}

struct PreparedMerit {
    rows: Vec<Operand>,
    groups: Option<Arc<Grouped>>,
    workers: Workers,
}

impl PreparedMerit {
    fn base(rows: Vec<Operand>, workers: Workers) -> Self {
        Self {
            rows,
            groups: None,
            workers,
        }
    }

    fn environments(mut groups: Vec<Group>, uses_base: bool, workers: Workers) -> Self {
        if uses_base && groups.len() == 1 {
            let group = groups.pop().expect("one base environment");
            return Self::base(group.rows, workers);
        }
        Self {
            rows: Vec::new(),
            groups: Some(Arc::new(Grouped(groups))),
            workers,
        }
    }
}

fn run_prepared(
    design: &Design,
    merit: PreparedMerit,
    settings: &RunSettings,
    hooks: &mut dyn Hooks,
) -> Result<RunOutcome, RefineError> {
    if hooks.cancelled() {
        return Ok(RunOutcome::ended(RunEnd::Stopped));
    }
    let methods = settings.methods.clone();
    // A multi-start of one restart is a plain run of damped least squares, which draws nothing.
    let multi_alone =
        methods == [RunMethod::DlsMulti] && restarts_for(design, settings.restarts) > 1;
    let draws = methods.iter().any(|m| {
        m.is_stochastic() && (*m != RunMethod::DlsMulti || methods.len() > 1 || multi_alone)
    });
    let seed = draws.then(|| settings.seed.unwrap_or_else(|| Rng::clock_seed().max(1)));
    let mut flow = Flow {
        base: design.clone(),
        rows: merit.rows,
        groups: merit.groups,
        workers: merit.workers,
        settings: settings.clone(),
        seed,
        hooks,
        best: Best {
            merit: f64::INFINITY,
            optical_merit: None,
            design: design.clone(),
            method: None,
        },
        iteration_offset: 0,
        last_emit: None,
    };
    flow.hooks.started(seed);
    let mut initial = None;
    if let Ok(start) = flow.score_start(design) {
        let optical = start
            .optical_merit
            .expect("the engine scored the optical merit");
        flow.hooks.start_values(start.merit, optical);
        initial = Some((start.merit, optical));
        flow.best = start;
    }
    let mut records = Vec::new();
    let mut last_hit_cap = false;
    for (index, &method) in methods.iter().enumerate() {
        if flow.hooks.cancelled() {
            break;
        }
        let limit = settings.iteration_limit(method);
        let run = RunProgress {
            method,
            method_index: index,
            restarts_done: 0,
            offset: flow.iteration_offset,
        };
        let reported_method = if method == RunMethod::DlsMulti && flow.single() && !multi_alone {
            RunMethod::Engine(Method::DampedLeastSquares)
        } else {
            method
        };
        flow.hooks.method_started(reported_method, index);
        let found = match method {
            RunMethod::Engine(engine_method) => {
                let start_design = flow.base.clone();
                Some(flow.engine_run(&start_design, engine_method, limit, Some(&run))?)
            }
            RunMethod::DlsMulti if flow.single() && !multi_alone => {
                let start_design = flow.base.clone();
                Some(flow.engine_run(
                    &start_design,
                    Method::DampedLeastSquares,
                    limit,
                    Some(&run),
                )?)
            }
            RunMethod::DlsMulti => {
                let count = if flow.single() {
                    restarts_for(&flow.base, flow.settings.restarts)
                } else {
                    flow.settings.restarts
                };
                flow.multi_start(count, limit, &run)?
            }
        };
        let Some(found) = found else { continue };
        last_hit_cap = found.hit_cap;
        flow.iteration_offset += found.iterations;
        if found.merit < flow.best.merit {
            flow.best = Best {
                merit: found.merit,
                optical_merit: Some(found.optical_merit),
                design: found.design.clone(),
                method: Some(method),
            };
        }
        if !flow.hooks.cancelled() {
            let record = MethodRecord {
                method: reported_method,
                restarts: multi_alone.then(|| restarts_for(&flow.base, flow.settings.restarts)),
                iterations: found.iterations,
                merit: found.merit,
                optical_merit: found.optical_merit,
                design: found.design,
                history: found.history,
                seed: if method == RunMethod::DlsMulti && flow.single() && !multi_alone {
                    None
                } else {
                    method.is_stochastic().then_some(seed).flatten()
                },
            };
            flow.hooks.record(&record);
            records.push(record);
        }
    }
    let completed = !flow.hooks.cancelled();
    let best = flow.best;
    let merit = best.merit.is_finite().then_some(best.merit);
    let end = if !completed {
        RunEnd::Stopped
    } else if methods.len() == 1 {
        if multi_alone {
            RunEnd::RestartsDone
        } else {
            end_of(best.merit, last_hit_cap)
        }
    } else if best.merit < TARGET_MERIT {
        RunEnd::Target
    } else {
        best.method.map_or(RunEnd::Stalled, RunEnd::BestOf)
    };
    Ok(RunOutcome {
        completed,
        end,
        merit,
        optical_merit: best.optical_merit,
        initial_merit: initial.map(|(m, _)| m),
        initial_optical_merit: initial.map(|(_, o)| o),
        iterations: flow.iteration_offset,
        design: Some(best.design),
        seed,
        records,
    })
}

/// The restarts a multi-start makes on `design`: the number asked for where the surface mode has
/// layers to perturb, and one (a single start) otherwise.
fn restarts_for(design: &Design, asked: usize) -> usize {
    let eligible = match design.surface_mode() {
        "back_only" => !design.back_layers.is_empty(),
        "both_independent" => !design.front_layers.is_empty() || !design.back_layers.is_empty(),
        _ => !design.front_layers.is_empty(),
    };
    if eligible { asked.max(1) } else { 1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn method_lists_can_use_automatic_ceilings() {
        let mut settings = RunSettings::new(RunMethod::ALL.to_vec());
        for method in RunMethod::ALL {
            assert_eq!(
                settings.iteration_limit(method),
                method.default_iterations()
            );
        }
        settings.automatic_limits = true;
        for method in RunMethod::ALL {
            assert_eq!(
                settings.iteration_limit(method),
                method.automatic_iterations()
            );
        }
        settings.max_iterations = Some(50);
        assert_eq!(settings.iteration_limit(RunMethod::DlsMulti), 50);
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn base_only_environment_keeps_its_validation_pool() {
        let workers = Workers::for_run(Some(4));
        let context = Context::with_workers(&Design::new("base"), workers.clone()).unwrap();
        let validation = context.workers().clone();
        let group = Group {
            context,
            rows: Vec::new(),
            factors: Vec::new(),
            optical: true,
        };
        let prepared = PreparedMerit::environments(vec![group], true, workers);
        assert!(prepared.groups.is_none());
        assert_eq!(
            validation.pool().map(std::ptr::from_ref),
            prepared.workers.pool().map(std::ptr::from_ref)
        );
    }
    use serde_json::json;
    use tf_design::Layer;
    use tf_merit::{calc_mf, evaluate};

    fn reflectance_target() -> Operand {
        Operand::from_value(&json!({"id":"r", "type":"R", "enabled":true,
            "lambdaStart":530, "aoi":0, "pol":"avg", "target":1, "weight":1}))
    }

    fn assert_scored_answer(
        thickness: f64,
        expected: f64,
        rows: &[Operand],
        settings: &RunSettings,
    ) {
        let mut design = Design::new("Thickness floor");
        design.front_layers = vec![Layer::new("builtin:MgF2", thickness)];
        let answer = run_refinement(&design, rows, settings, &mut Quiet).unwrap();
        assert!(answer.completed);
        let result = answer.design.unwrap();
        assert_eq!(result.front_layers[0].thickness_nm(), expected);
        assert_eq!(
            answer.records[0].design.front_layers[0].thickness_nm(),
            expected
        );
        let merit = calc_mf(rows, &evaluate(&result, rows).unwrap(), false);
        assert!((merit - answer.merit.unwrap()).abs() < 1e-12);
    }

    #[test]
    fn a_tied_dls_finish_returns_the_projected_start() {
        let rows = [reflectance_target()];
        let mut settings = RunSettings::new(vec![RunMethod::Engine(Method::DampedLeastSquares)]);
        settings.max_iterations = Some(3);
        assert_scored_answer(0.1, 1.0, &rows, &settings);
        settings.min_thickness_nm = Some(30.0);
        assert_scored_answer(0.1, 30.0, &rows, &settings);
    }

    #[test]
    fn a_single_sqp_finish_keeps_its_hard_bound_even_when_the_start_scores_lower() {
        let rows = [
            reflectance_target(),
            Operand::from_value(&json!({"id":"m", "type":"MNT",
            "enabled":true, "lambdaStart":1, "lambdaEnd":1, "target":30, "weight":1e-6})),
        ];
        let mut settings = RunSettings::new(vec![RunMethod::Engine(Method::Sqp)]);
        settings.max_iterations = Some(5);
        assert_scored_answer(10.0, 30.0, &rows, &settings);
    }

    #[test]
    fn the_names_of_the_methods_round_trip() {
        for method in RunMethod::ALL {
            assert_eq!(RunMethod::from_name(method.name()), Some(method));
        }
        assert_eq!(RunMethod::from_name("all"), None);
    }

    #[test]
    fn a_restart_perturbs_the_free_layers_and_the_same_restart_the_same_way() {
        let mut design = Design::new("x");
        design.front_layers = vec![
            tf_design::Layer::new("builtin:SiO2", 100.0),
            tf_design::Layer::new("builtin:TiO2", 50.0),
            tf_design::Layer::new("builtin:SiO2", 80.0),
        ];
        design.front_layers[1].locked = Some(true);
        let thicknesses = |d: &Design| -> Vec<f64> {
            d.front_layers
                .iter()
                .map(tf_design::Layer::thickness_nm)
                .collect()
        };
        let a = perturbed(&design, 30.0, &mut restart_rng(5, 2));
        let b = perturbed(&design, 30.0, &mut restart_rng(5, 2));
        assert_eq!(thicknesses(&a), thicknesses(&b));
        // The locked layer stays; the others move by at most 30 percent, and do move.
        assert_eq!(a.front_layers[1].thickness_nm(), 50.0);
        for (i, was) in [(0, 100.0), (2, 80.0)] {
            let ratio = a.front_layers[i].thickness_nm() / was;
            assert!((0.7..=1.3).contains(&ratio) && ratio != 1.0, "{ratio}");
        }
        let c = perturbed(&design, 30.0, &mut restart_rng(5, 3));
        assert_ne!(thicknesses(&a), thicknesses(&c));
    }
}
