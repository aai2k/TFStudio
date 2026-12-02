//! A refinement run as the Refinement window starts it, against the JavaScript app's
//! `runRefinement` (recorded by `tools/reference/run.mjs`): one method, a list of methods tried
//! from the same start with the best kept, and the multi-start of damped least squares, each with
//! how it ended, its merits, its iteration count and the layers it returns; and the parts of a
//! run that have no JavaScript twin to compare with: stopping it, the progress it reports, the
//! seed it draws and the settings it refuses.

use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;
use tf_design::{Design, Layer};
use tf_merit::Operand;
use tf_refine::{
    Hooks, MethodRecord, Progress, Quiet, RunEnd, RunMethod, RunSettings, run_refinement,
};

type LayerRec = (String, Option<f64>, bool);

#[derive(Deserialize)]
struct File {
    lists: BTreeMap<String, Vec<Value>>,
    designs: Vec<RecordedDesign>,
    refused: Vec<Refused>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordedDesign {
    name: String,
    corpus: bool,
    surface_mode: String,
    mf_eval_mode: String,
    front_layers: Vec<LayerRec>,
    back_layers: Vec<LayerRec>,
    runs: Vec<Run>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsRec {
    method: Value,
    max_iter: Option<usize>,
    n_restarts: Option<usize>,
    perturb_pct: Option<f64>,
    seed: Option<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RowRec {
    method: String,
    restarts: Option<usize>,
    mf: Option<f64>,
    seed: Option<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Run {
    list: String,
    label: String,
    settings: SettingsRec,
    error: Option<String>,
    completed: bool,
    stop_reason: Option<String>,
    mf: Option<f64>,
    omf: Option<f64>,
    mf_initial: Option<f64>,
    omf_initial: Option<f64>,
    iter: Option<usize>,
    front_layers: Option<Vec<LayerRec>>,
    back_layers: Option<Vec<LayerRec>>,
    seed: Option<u32>,
    rows: Vec<RowRec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Refused {
    label: String,
    stop_reason: Option<String>,
    message: Option<String>,
    completed: bool,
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
            "  worst {:<46} {:.1e} of {:.0e}  (at {})",
            self.kind, self.worst, self.tolerance, self.at
        );
    }
}

fn data() -> File {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join("run.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap()
}

fn layers_of(records: &[LayerRec]) -> Vec<Layer> {
    records
        .iter()
        .enumerate()
        .map(|(i, (material, thickness, locked))| {
            let mut layer = Layer::new(material, thickness.unwrap_or(0.0));
            layer.id = Some(format!("S{i}"));
            layer.locked = Some(*locked);
            layer
        })
        .collect()
}

fn design_of(recorded: &RecordedDesign) -> Design {
    let mut design = if recorded.corpus {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("tf-design")
            .join("tests")
            .join("data")
            .join("designs")
            .join(format!("{}.tfs", recorded.name));
        let mut d = Design::read(&path).unwrap();
        d.other.remove("meritOperands");
        d
    } else {
        Design::new(&recorded.name)
    };
    design.surface_mode = Some(recorded.surface_mode.clone());
    design.mf_eval_mode = Some(recorded.mf_eval_mode.clone());
    design.front_layers = layers_of(&recorded.front_layers);
    design.back_layers = layers_of(&recorded.back_layers);
    design
}

fn settings_of(rec: &SettingsRec) -> RunSettings {
    let names: Vec<String> = match &rec.method {
        Value::String(name) => vec![name.clone()],
        Value::Array(list) => list
            .iter()
            .map(|v| v.as_str().unwrap().to_string())
            .collect(),
        other => panic!("method {other}"),
    };
    let methods = names
        .iter()
        .map(|n| RunMethod::from_name(n).unwrap())
        .collect();
    let mut settings = RunSettings::new(methods);
    settings.max_iterations = rec.max_iter;
    if let Some(n) = rec.n_restarts {
        settings.restarts = n;
    }
    if let Some(p) = rec.perturb_pct {
        settings.perturb_percent = p;
    }
    settings.seed = rec.seed;
    settings
}

/// `|a - b|` as a fraction of the reference `b`, which is not taken under `floor`.
fn miss(a: f64, b: f64, floor: f64) -> f64 {
    (a - b).abs() / b.abs().max(floor)
}

/// How far apart two stacks of the same layers are: the largest difference of a thickness, as a
/// fraction of the reference thickness or 1 nm.
fn stack_miss(got: &[Layer], want: &[LayerRec]) -> f64 {
    assert_eq!(got.len(), want.len());
    got.iter()
        .zip(want)
        .map(|(g, (_, w, _))| miss(g.thickness_nm(), w.unwrap(), 1.0))
        .fold(0.0, f64::max)
}

/// Whether a run is one whose iteration is chaotic: a rounding difference of 1e-15 in a line
/// search or in the end of a restart grows to a different stopping point, as it does between two
/// runs of the JavaScript app on two machines. These are the persistent conjugate gradients of the
/// window (restarts from steepest descent, relaunches on a plateau) and the multi-start of a
/// list, whose restarts each run a full 500 iterations of damped least squares. The other runs
/// follow the JavaScript app's step for step.
fn chaotic(settings: &RunSettings) -> bool {
    let cg = RunMethod::Engine(tf_refine::Method::ConjugateGradient);
    settings.methods.contains(&cg)
        || (settings.methods.contains(&RunMethod::DlsMulti) && settings.methods.len() > 1)
}

#[test]
fn a_run_comes_to_what_the_javascript_apps_run_comes_to() {
    let file = data();
    // The runs that follow the JavaScript app's step for step agree to 1e-6 of the merit, which
    // Newton-CG sets: its curvature comes from a forward difference of the gradient with a step of
    // 1.5e-8, which turns a rounding difference of 1e-16 into 1e-8 in a product.
    let mut exact_merit = Worst::new("merit of a run that follows the app", 1e-6);
    let mut exact_optical = Worst::new("optical merit of such a run", 1e-6);
    let mut exact_layers = Worst::new("layer thickness of such a run", 1e-5);
    let mut start = Worst::new("merit at the start", 1e-9);
    // A chaotic run ends at a point of its own, in the same valley: its merit is within a tenth.
    let mut chaotic_merit = Worst::new("merit of a chaotic run", 1e-1);
    let (mut compared, mut same_end, mut chaotic_runs, mut rows_compared) = (0, 0, 0, 0);
    for recorded in &file.designs {
        let design = design_of(recorded);
        for run in &recorded.runs {
            let at = format!("{} {} {}", recorded.name, run.list, run.label);
            assert!(run.error.is_none(), "{at}: {:?}", run.error);
            let rows: Vec<Operand> = file.lists[&run.list]
                .iter()
                .map(Operand::from_value)
                .collect();
            let settings = settings_of(&run.settings);
            let outcome = run_refinement(&design, &rows, &settings, &mut Quiet)
                .unwrap_or_else(|e| panic!("{at}: {e}"));
            compared += 1;
            assert!(outcome.completed && run.completed, "{at}");
            start.check(
                miss(
                    outcome.initial_merit.unwrap(),
                    run.mf_initial.unwrap(),
                    1e-12,
                ),
                || at.clone(),
            );
            start.check(
                miss(
                    outcome.initial_optical_merit.unwrap(),
                    run.omf_initial.unwrap(),
                    1e-12,
                ),
                || at.clone(),
            );
            let single = settings.methods.len() == 1;
            let end = outcome.end.name();
            let want_end = run.stop_reason.clone().unwrap();
            if single || !chaotic(&settings) {
                assert_eq!(end, want_end, "{at}: how the run ended");
                same_end += 1;
            }
            assert_eq!(outcome.seed.is_some(), run.seed.is_some(), "{at}: seed");
            if let (Some(got), Some(want)) = (outcome.seed, run.seed) {
                assert_eq!(got, want, "{at}: the seed of the run");
            }
            let merit = miss(outcome.merit.unwrap(), run.mf.unwrap(), 1e-12);
            if chaotic(&settings) {
                chaotic_runs += 1;
                chaotic_merit.check(merit, || at.clone());
            } else {
                exact_merit.check(merit, || at.clone());
                exact_optical.check(
                    miss(outcome.optical_merit.unwrap(), run.omf.unwrap(), 1e-12),
                    || at.clone(),
                );
                let best = outcome.design.as_ref().unwrap();
                exact_layers.check(
                    stack_miss(&best.front_layers, run.front_layers.as_ref().unwrap()).max(
                        stack_miss(&best.back_layers, run.back_layers.as_ref().unwrap()),
                    ),
                    || at.clone(),
                );
                // The iterations of a method are counted as the JavaScript app counts them, except
                // for SQP, whose count differs by a few where it ends on the same point.
                if single && settings.methods[0] != RunMethod::Engine(tf_refine::Method::Sqp) {
                    assert_eq!(Some(outcome.iterations), run.iter, "{at}: iterations");
                }
                // A row for each method that ran to its own end, in the order they ran.
                assert_eq!(outcome.records.len(), run.rows.len(), "{at}: rows");
                for (got, want) in outcome.records.iter().zip(&run.rows) {
                    rows_compared += 1;
                    assert_eq!(got.method.name(), want.method, "{at}: row method");
                    assert_eq!(got.restarts, want.restarts, "{at}: row restarts");
                    assert_eq!(got.seed.is_some(), want.seed.is_some(), "{at}: row seed");
                    exact_merit.check(miss(got.merit, want.mf.unwrap(), 1e-12), || at.clone());
                }
            }
        }
    }
    for worst in [
        &start,
        &exact_merit,
        &exact_optical,
        &exact_layers,
        &chaotic_merit,
    ] {
        worst.report();
    }
    println!(
        "  {compared} runs, {same_end} compared on how they ended, {chaotic_runs} chaotic, {rows_compared} history rows"
    );
    assert!(compared >= 75 && chaotic_runs >= 20);
}

#[test]
fn a_run_that_cannot_start_says_why() {
    let file = data();
    let recorded = &file.designs[0];
    let design = design_of(recorded);
    let rows: Vec<Operand> = file.lists["ar"].iter().map(Operand::from_value).collect();
    let off: Vec<Operand> = rows
        .iter()
        .map(|op| Operand {
            enabled: false,
            ..op.clone()
        })
        .collect();
    let settings = RunSettings::new(vec![RunMethod::from_name("dls").unwrap()]);
    let outcome = run_refinement(&design, &off, &settings, &mut Quiet).unwrap();
    let want = &file.refused[0];
    assert_eq!(want.label, "no enabled row");
    assert_eq!(outcome.end.name(), want.stop_reason.clone().unwrap());
    assert!(!outcome.completed && !want.completed && outcome.design.is_none());

    let unknown = vec![Operand::from_value(&serde_json::json!({
        "id": "bad", "type": "ZZZ", "enabled": true, "lambdaStart": 500, "weight": 1
    }))];
    let outcome = run_refinement(&design, &unknown, &settings, &mut Quiet).unwrap();
    let want = &file.refused[1];
    assert_eq!(outcome.end.name(), want.stop_reason.clone().unwrap());
    let RunEnd::InvalidRow(message) = &outcome.end else {
        panic!("{:?}", outcome.end)
    };
    assert!(message.starts_with("Row 1 ZZZ: "), "{message}");
    assert!(want.message.as_deref().unwrap().starts_with("Row 1 ZZZ: "));
}

/// Hooks that stop the run after a number of progress reports, and keep what they were told.
#[derive(Default)]
struct Watcher {
    stop_after: Option<usize>,
    seen: usize,
    seed: Option<Option<u32>>,
    start: Option<(f64, f64)>,
    iterations: Vec<usize>,
    records: Vec<String>,
}

impl Hooks for Watcher {
    fn cancelled(&self) -> bool {
        self.stop_after.is_some_and(|n| self.seen >= n)
    }
    fn started(&mut self, seed: Option<u32>) {
        self.seed = Some(seed);
    }
    fn start_values(&mut self, merit: f64, optical_merit: f64) {
        self.start = Some((merit, optical_merit));
    }
    fn progress_interval(&self) -> Option<Duration> {
        None
    }
    fn progress(&mut self, progress: &Progress<'_>) {
        self.seen += 1;
        self.iterations.push(progress.iteration);
    }
    fn record(&mut self, record: &MethodRecord) {
        self.records.push(record.method.name().to_string());
    }
}

fn ar_design(file: &File) -> (Design, Vec<Operand>) {
    let design = design_of(&file.designs[0]);
    let rows = file.lists["ar"].iter().map(Operand::from_value).collect();
    (design, rows)
}

#[test]
fn thread_limits_preserve_seeded_designs_and_histories() {
    let (design, _) = ar_design(&data());
    let rows = [Operand::from_value(&serde_json::json!({
        "id":"pass", "type":"TGT", "enabled":true, "lambdaStart":460, "lambdaEnd":620,
        "rampPoints":129, "aoi":12, "pol":"avg", "target":0.97, "weight":1
    }))];
    for method in ["dls", "sqp", "de", "dls-multi", "sa"] {
        let run = |threads| {
            let mut settings = RunSettings::new(named(&[method]));
            settings.max_iterations = Some(6);
            settings.threads = Some(threads);
            settings.restarts = 5;
            settings.seed = Some(17);
            run_refinement(&design, &rows, &settings, &mut Quiet).unwrap()
        };
        let one = run(1);
        let four = run(4);
        assert!(one.completed && four.completed, "{method}");
        assert_eq!(
            (one.end, one.iterations, one.merit, one.optical_merit),
            (four.end, four.iterations, four.merit, four.optical_merit),
            "{method}"
        );
        assert_eq!(one.records[0].history, four.records[0].history, "{method}");
        assert_eq!(
            serde_json::to_value(one.design.unwrap().front_layers).unwrap(),
            serde_json::to_value(four.design.unwrap().front_layers).unwrap(),
            "{method}"
        );
    }
}

fn named(names: &[&str]) -> Vec<RunMethod> {
    names
        .iter()
        .map(|n| RunMethod::from_name(n).unwrap())
        .collect()
}

#[test]
fn automatic_cycles_stop_at_convergence_and_an_explicit_cap_is_honored() {
    let (design, rows) = ar_design(&data());
    let mut settings = RunSettings::new(named(&["dls"]));
    settings.threads = Some(1);
    let automatic = run_refinement(&design, &rows, &settings, &mut Quiet).unwrap();
    let method = settings.methods[0];
    assert_eq!(method.automatic_iterations(), 2_000);
    assert_eq!(method.default_iterations(), 500);
    assert!(automatic.completed && automatic.iterations > 1);
    assert!(automatic.iterations < method.automatic_iterations());
    assert_ne!(automatic.end, RunEnd::MaxIterations);
    settings.max_iterations = Some(1);
    let one = run_refinement(&design, &rows, &settings, &mut Quiet).unwrap();
    assert_eq!((one.iterations, one.end), (1, RunEnd::MaxIterations));
    assert!(automatic.merit.unwrap() <= one.merit.unwrap());
}

#[test]
fn try_all_applies_the_cycle_limit_to_each_method_and_each_restart() {
    let (design, rows) = ar_design(&data());
    let mut settings = RunSettings::new(RunMethod::ALL.to_vec());
    settings.max_iterations = Some(1);
    settings.threads = Some(1);
    settings.restarts = 3;
    settings.seed = Some(17);
    let outcome = run_refinement(&design, &rows, &settings, &mut Quiet).unwrap();

    assert!(outcome.completed);
    assert_eq!(outcome.records.len(), RunMethod::ALL.len());
    for (record, method) in outcome.records.iter().zip(RunMethod::ALL) {
        assert_eq!(record.method, method);
        let expected = if method == RunMethod::DlsMulti { 3 } else { 1 };
        assert_eq!(record.iterations, expected, "{}", method.name());
    }
}

#[test]
fn stopping_parallel_restarts_retains_the_best_and_skips_later_starts() {
    let (design, rows) = ar_design(&data());
    let mut settings = RunSettings::new(named(&["dls-multi"]));
    settings.restarts = 12;
    settings.threads = Some(2);
    settings.max_iterations = Some(10);
    settings.seed = Some(74);
    let mut watcher = Watcher {
        stop_after: Some(1),
        ..Watcher::default()
    };
    let stopped = run_refinement(&design, &rows, &settings, &mut watcher).unwrap();
    assert_eq!(stopped.end, RunEnd::Stopped);
    assert!(!stopped.completed && stopped.records.is_empty() && watcher.records.is_empty());
    assert!(stopped.design.is_some() && stopped.merit.is_some());
    assert!((1..=2).contains(&watcher.seen));
    assert!(stopped.iterations <= 20);
}

#[test]
fn a_stopped_run_returns_the_best_it_had_and_records_nothing() {
    let file = data();
    let (design, rows) = ar_design(&file);
    let mut settings = RunSettings::new(named(&["dls"]));
    settings.max_iterations = Some(60);
    let full = run_refinement(&design, &rows, &settings, &mut Quiet).unwrap();

    let mut watcher = Watcher {
        stop_after: Some(12),
        ..Watcher::default()
    };
    let stopped = run_refinement(&design, &rows, &settings, &mut watcher).unwrap();
    assert!(!stopped.completed);
    assert_eq!(stopped.end.name(), "stopped");
    assert!(stopped.records.is_empty() && watcher.records.is_empty());
    assert!(stopped.iterations < full.iterations);
    // It still offers the best design it reached, which beats the start and is no better than a
    // run to the end.
    assert!(stopped.merit.unwrap() < stopped.initial_merit.unwrap());
    assert!(stopped.merit.unwrap() >= full.merit.unwrap());
    assert!(stopped.design.is_some());

    // Asked before it starts, a run does not start.
    let mut before = Watcher {
        stop_after: Some(0),
        ..Watcher::default()
    };
    let none = run_refinement(&design, &rows, &settings, &mut before).unwrap();
    assert_eq!(none.end.name(), "stopped");
    assert!(none.design.is_none() && before.start.is_none());
}

#[test]
fn a_run_reports_its_start_its_progress_and_each_method_that_ends() {
    let file = data();
    let (design, rows) = ar_design(&file);
    let mut settings = RunSettings::new(named(&["dls", "cg"]));
    settings.seed = Some(7);
    let mut watcher = Watcher::default();
    let outcome = run_refinement(&design, &rows, &settings, &mut watcher).unwrap();
    assert_eq!(
        watcher.start,
        Some((
            outcome.initial_merit.unwrap(),
            outcome.initial_optical_merit.unwrap()
        ))
    );
    // Neither damped least squares nor conjugate gradients draws a number.
    assert_eq!(watcher.seed, Some(None));
    assert_eq!(watcher.records, ["dls", "cg"]);
    assert!(watcher.iterations.windows(2).all(|w| w[0] <= w[1]));
    assert_eq!(*watcher.iterations.last().unwrap(), outcome.iterations);
}

#[test]
fn a_run_that_draws_numbers_reports_its_seed_and_a_seed_replays_it() {
    let file = data();
    let (design, rows) = ar_design(&file);
    let mut settings = RunSettings::new(named(&["sa"]));
    settings.max_iterations = Some(30);
    let mut watcher = Watcher::default();
    let drawn = run_refinement(&design, &rows, &settings, &mut watcher).unwrap();
    let seed = drawn.seed.expect("a seed is drawn");
    assert_eq!(watcher.seed, Some(Some(seed)));
    settings.seed = Some(seed);
    let replay = run_refinement(&design, &rows, &settings, &mut Quiet).unwrap();
    assert_eq!(replay.merit, drawn.merit);
    assert_eq!(replay.iterations, drawn.iterations);
}

#[test]
fn settings_a_run_cannot_take_are_refused_by_name() {
    let file = data();
    let (design, rows) = ar_design(&file);
    let refused = |settings: RunSettings| {
        run_refinement(&design, &rows, &settings, &mut Quiet)
            .err()
            .map(|e| e.to_string())
            .expect("the settings are refused")
    };
    assert!(refused(RunSettings::new(Vec::new())).contains("non-empty list"));
    assert!(refused(RunSettings::new(named(&["dls", "dls"]))).contains("appears twice"));
    let mut zero = RunSettings::new(named(&["dls"]));
    zero.max_iterations = Some(0);
    assert!(refused(zero).contains("1 or more"));
    let mut restarts = RunSettings::new(named(&["dls-multi"]));
    restarts.restarts = 0;
    assert!(refused(restarts).contains("restarts"));
    let mut perturb = RunSettings::new(named(&["dls-multi"]));
    perturb.perturb_percent = -1.0;
    assert!(refused(perturb).contains("perturbation"));
    let mut seed = RunSettings::new(named(&["sa"]));
    seed.seed = Some(0);
    assert!(refused(seed).contains("seed"));
}
