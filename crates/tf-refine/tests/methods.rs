//! The other refinement methods against the JavaScript app's, on the designs of its test corpus
//! (recorded by `tools/reference/methods.mjs`): Newton, trust-region Newton, Newton-CG, SQP,
//! conjugate gradients, differential evolution and simulated annealing, each from the engine's
//! start, the merit after every step and the point it ends at. Differential evolution and
//! simulated annealing run on the same seed as the JavaScript app's, whose generator they share,
//! and so make the same draws.

use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use tf_design::{Design, Layer};
use tf_merit::{Kind, Operand};
use tf_refine::{Engine, Method, Options};

#[derive(Deserialize)]
struct File {
    seed: u32,
    methods: BTreeMap<String, Budget>,
    lists: BTreeMap<String, Vec<Value>>,
    designs: Vec<RecordedDesign>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Budget {
    budget: usize,
    max_iter: usize,
}

#[derive(Deserialize)]
struct RecordedDesign {
    name: String,
    runs: Vec<Run>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackLayer {
    material: String,
    thickness: f64,
    locked: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Run {
    method: String,
    list: String,
    surface_mode: String,
    mf_eval_mode: String,
    back_layers: Vec<BackLayer>,
    rows: Option<Vec<Value>>,
    error: Option<String>,
    #[serde(default)]
    start: Vec<f64>,
    #[serde(default)]
    trajectory: Vec<Option<f64>>,
    #[serde(default)]
    thicknesses: Vec<f64>,
    merit: Option<f64>,
    #[serde(default)]
    iterations: usize,
    #[serde(default)]
    converged: bool,
}

/// A kind of difference with its tolerance and the worst one seen.
struct Worst {
    kind: &'static str,
    tolerance: f64,
    worst: f64,
    at: String,
}

impl Worst {
    fn new(kind: &'static str, tolerance: f64) -> Worst {
        Worst {
            kind,
            tolerance,
            worst: 0.0,
            at: String::new(),
        }
    }

    /// Fails when `difference` exceeds the tolerance or is NaN.
    fn check(&mut self, difference: f64, at: impl FnOnce() -> String) {
        assert!(
            difference <= self.tolerance,
            "{}: {} off by {difference:e}, tolerance {:e}",
            at(),
            self.kind,
            self.tolerance
        );
        if difference > self.worst {
            self.worst = difference;
            self.at = at();
        }
    }

    fn report(&self) {
        println!(
            "  worst {:<44} {:.1e} of {:.0e}  (at {})",
            self.kind, self.worst, self.tolerance, self.at
        );
    }
}

fn data() -> File {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join("methods.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap()
}

fn design_of(name: &str, run: &Run) -> Design {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("tf-design")
        .join("tests")
        .join("data")
        .join("designs")
        .join(format!("{name}.tfs"));
    let mut design = Design::read(&path).unwrap();
    design.surface_mode = Some(run.surface_mode.clone());
    design.mf_eval_mode = Some(run.mf_eval_mode.clone());
    design.back_layers = run
        .back_layers
        .iter()
        .map(|l| {
            let mut layer = Layer::new(&l.material, l.thickness);
            layer.locked = l.locked.then_some(true);
            layer
        })
        .collect();
    design
}

fn rows_of(file: &File, run: &Run) -> Vec<Operand> {
    match run.list.as_str() {
        "own" => run.rows.as_ref().unwrap().iter(),
        other => file.lists[other].iter(),
    }
    .map(Operand::from_value)
    .collect()
}

/// `|a - b|` as a fraction of the reference `b`, which is not taken under `floor`.
fn miss(a: f64, b: f64, floor: f64) -> f64 {
    (a - b).abs() / b.abs().max(floor)
}

/// Whether a list holds a row whose merit is not smooth in the thicknesses, so that two runs from
/// the same start part ways after a few steps: one that looks for the extremum of a band (found to
/// about 1e-6 nm), a phase or delay row, an ellipsometric row, or the peak field, whose Jacobian
/// is taken by differences.
fn is_sensitive(rows: &[Operand]) -> bool {
    rows.iter().any(|r| {
        r.kind.is_extremum_row()
            || matches!(
                r.kind,
                Kind::Phase(_) | Kind::Ellipsometric(_) | Kind::FieldPeak
            )
    })
}

/// The steps the run of the window takes: until the engine converges or the budget is used.
fn run_loop(engine: &mut Engine, budget: usize) -> Vec<f64> {
    let mut trajectory = vec![engine.merit()];
    while trajectory.len() <= budget && !engine.is_converged() {
        engine.step().unwrap();
        trajectory.push(engine.merit());
    }
    trajectory
}

/// The run the file holds, as the engine of this crate runs it: the merit after each step, the
/// engine at the end with its best point restored.
struct Replay {
    at: String,
    trajectory: Vec<f64>,
    engine: Engine,
}

fn replay(file: &File, name: &str, run: &Run, rows: &[Operand]) -> Replay {
    let at = format!(
        "{name} {} {} {}+{}",
        run.method, run.list, run.surface_mode, run.mf_eval_mode
    );
    let plain = run.method == "cg-plain";
    let method = Method::from_name(if plain { "cg" } else { &run.method }).unwrap();
    let budget = &file.methods[&run.method];
    let options = Options {
        method,
        cg_persistent: !plain,
        cg_half_wave_probe: !plain,
        seed: Some(file.seed),
        max_iterations: budget.max_iter,
        ..Options::default()
    };
    let design = design_of(name, run);
    let mut engine = Engine::new(&design, rows, options).unwrap();
    assert_eq!(engine.thicknesses_nm(), run.start, "{at}: start");
    let trajectory = run_loop(&mut engine, budget.budget);
    engine.restore_best();
    Replay {
        at,
        trajectory,
        engine,
    }
}

fn usable(run: &Run, rows: &[Operand]) -> bool {
    run.error.is_none() && !rows.iter().any(|r| matches!(r.kind, Kind::NotEvaluatedYet))
}

/// The methods that draw random numbers, which the generator of the two programs makes the same.
fn random(method: &str) -> bool {
    ["de", "sa"].contains(&method)
}

/// How many of the first steps of a method are compared one for one on a smooth merit, and to
/// what. The systems and the steps they give agree to 1e-15, and the two runs make the same
/// accept and reject decisions, but a refinement is an iteration: a difference of 1e-14 grows
/// along the run. Newton, SQP and conjugate gradients keep their steps for the eight compared.
/// Newton-CG takes its curvature from a forward difference of the gradient with a step of
/// 1.5e-8, which turns a rounding difference of 1e-16 into 1e-8 in a product. Trust-region Newton
/// puts layers on the bounds in a search whose branches a difference of 1e-11 in a point can
/// change: after the fourth step of one run two programs part by 1e-4 nm, though from the same
/// point they take the same step to the last bit (`linalg.rs` holds that). The random methods are
/// compared whole.
fn policy(method: &str) -> (usize, f64) {
    match method {
        "newton-cg" => (EARLY, 1e-4),
        "trust-region" => (3, 1e-8),
        "de" | "sa" => (usize::MAX, 1e-8),
        "cg-plain" => (usize::MAX, 1e-10),
        _ => (EARLY, 1e-8),
    }
}

/// The steps compared one for one before a long run's rounding grows.
const EARLY: usize = 8;

/// A smooth merit: the runs of one method are compared step by step as far as its policy says,
/// and a random method's runs whole, down to their end.
fn on_smooth_merits(method: &str) {
    let file = data();
    let mut early = Worst::new("merit after one of the first steps", 1e-4);
    let mut random_merit = Worst::new("merit of a random method, any step", 1e-8);
    let mut random_end = Worst::new("thicknesses a random method ends at", 1e-7);
    let (mut runs, mut steps) = (0, 0);
    let (compared, tolerance) = policy(method);
    for recorded in &file.designs {
        for run in recorded.runs.iter().filter(|run| run.method == method) {
            let rows = rows_of(&file, run);
            if !usable(run, &rows)
                || is_sensitive(&rows)
                || !["ar", "flat", "own", "limits"].contains(&run.list.as_str())
            {
                continue;
            }
            let replayed = replay(&file, &recorded.name, run, &rows);
            let (at, trajectory) = (&replayed.at, &replayed.trajectory);
            let checker = if random(method) {
                &mut random_merit
            } else {
                &mut early
            };
            for (i, (got, want)) in trajectory
                .iter()
                .zip(&run.trajectory)
                .enumerate()
                .take(compared)
            {
                let difference = miss(*got, want.unwrap(), 1e-12);
                assert!(
                    difference <= tolerance,
                    "{at}: step {i} off by {difference:e}, tolerance {tolerance:e}"
                );
                checker.check(difference, || format!("{at}: step {i}"));
                steps += 1;
            }
            if random(method) {
                assert_eq!(trajectory.len(), run.trajectory.len(), "{at}: steps taken");
                assert_eq!(
                    replayed.engine.iterations(),
                    run.iterations,
                    "{at}: iterations"
                );
                assert_eq!(
                    replayed.engine.is_converged(),
                    run.converged,
                    "{at}: converged"
                );
                random_merit.check(
                    miss(replayed.engine.best_merit(), run.merit.unwrap(), 1e-12),
                    || format!("{at}: best merit"),
                );
                for (k, (got, want)) in replayed
                    .engine
                    .thicknesses_nm()
                    .iter()
                    .zip(&run.thicknesses)
                    .enumerate()
                {
                    random_end.check(miss(*got, *want, 1.0), || format!("{at}: layer {k}"));
                }
            }
            runs += 1;
        }
    }
    early.report();
    random_merit.report();
    random_end.report();
    println!("  {method}: {runs} runs, {steps} steps");
    assert!(runs >= 40 && steps >= 200);
}

#[test]
fn newton_takes_the_javascript_apps_steps() {
    on_smooth_merits("newton");
}

#[test]
fn trust_region_newton_takes_the_javascript_apps_first_steps() {
    on_smooth_merits("trust-region");
}

#[test]
fn newton_cg_takes_the_javascript_apps_steps() {
    on_smooth_merits("newton-cg");
}

#[test]
fn sqp_takes_the_javascript_apps_steps() {
    on_smooth_merits("sqp");
}

#[test]
fn conjugate_gradients_take_the_javascript_apps_steps() {
    on_smooth_merits("cg");
}

#[test]
fn conjugate_gradients_as_a_synthesis_runs_them_take_the_javascript_apps_steps() {
    on_smooth_merits("cg-plain");
}

#[test]
fn differential_evolution_replays_the_javascript_apps_run_from_the_seed() {
    on_smooth_merits("de");
}

#[test]
fn simulated_annealing_replays_the_javascript_apps_run_from_the_seed() {
    on_smooth_merits("sa");
}
/// Rows that are not smooth in the thicknesses, where the first steps agree to the 1e-6 nm an
/// extremum is found to.
#[test]
fn on_rows_that_are_not_smooth_the_first_steps_agree() {
    let file = data();
    let mut step = Worst::new("merit after one of the first steps", 1e-3);
    let (mut runs, mut steps) = (0, 0);
    for recorded in &file.designs {
        for run in &recorded.runs {
            let rows = rows_of(&file, run);
            let sensitive = run.list == "worst" || (run.list == "own" && is_sensitive(&rows));
            if !usable(run, &rows) || !sensitive || random(&run.method) {
                continue;
            }
            let replayed = replay(&file, &recorded.name, run, &rows);
            let at = &replayed.at;
            for (i, (got, want)) in replayed
                .trajectory
                .iter()
                .zip(&run.trajectory)
                .enumerate()
                .take(FIRST_STEPS)
            {
                step.check(miss(*got, want.unwrap(), 1e-12), || {
                    format!("{at}: step {i}")
                });
                steps += 1;
            }
            runs += 1;
        }
    }
    step.report();
    println!("  {runs} runs, {steps} steps");
    assert!(runs >= 30);
}

/// The merit after the first step is compared; a second one already differs by what a row that
/// is not smooth gives.
const FIRST_STEPS: usize = 2;
