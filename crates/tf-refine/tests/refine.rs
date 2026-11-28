//! The refiner against the JavaScript app's, on every design of its test corpus (recorded by
//! `tools/reference/refine.mjs`): the start the engine scores, the merit after every step, the
//! thicknesses and merit it ends at and the test that ended it. A few designs are refined in
//! each surface mode and way of scoring.

use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use tf_design::{Design, Layer};
use tf_merit::{Kind, Operand};
use tf_refine::{Engine, Options};

#[derive(Deserialize)]
struct File {
    budget: usize,
    lists: std::collections::BTreeMap<String, Vec<Value>>,
    designs: Vec<RecordedDesign>,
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
    stopped_by: Option<String>,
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
            "  worst {:<36} {:.1e} of {:.0e}  (at {})",
            self.kind, self.worst, self.tolerance, self.at
        );
    }
}

fn data() -> File {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join("refine.json");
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

/// A run of the Refinement window's loop: the merit before the first step and after each, and
/// the engine at the end, with its best point restored.
fn run_loop(engine: &mut Engine, budget: usize) -> Vec<f64> {
    let mut trajectory = vec![engine.merit()];
    while trajectory.len() <= budget && !engine.is_converged() {
        engine.step().unwrap();
        trajectory.push(engine.merit());
    }
    engine.restore_best();
    trajectory
}

/// `|a - b|` as a fraction of the reference `b`, which is not taken under `floor`.
fn miss(a: f64, b: f64, floor: f64) -> f64 {
    (a - b).abs() / b.abs().max(floor)
}

fn rows_of(file: &File, run: &Run) -> Vec<Operand> {
    match run.list.as_str() {
        "own" => run.rows.as_ref().unwrap().iter(),
        other => file.lists[other].iter(),
    }
    .map(Operand::from_value)
    .collect()
}

/// Whether a list holds a row whose merit is not smooth in the thicknesses, so that two runs from
/// the same start part ways after a few steps: one that looks for the extremum of a band (found to
/// about 1e-6 nm), a phase or delay row (which oscillates with every half wave of a layer and
/// has a derivative that grows with the stack), an ellipsometric row, or the peak field, whose
/// Jacobian is taken by differences.
fn is_sensitive(rows: &[Operand]) -> bool {
    rows.iter().any(|r| {
        r.kind.is_extremum_row()
            || matches!(
                r.kind,
                Kind::Phase(_) | Kind::Ellipsometric(_) | Kind::FieldPeak
            )
    })
}

/// The lists whose rows are smooth in the thicknesses: the refiner takes the same steps as the
/// JavaScript app's, one for one, and ends on the same test at the same point.
#[test]
fn on_smooth_merits_the_refiner_takes_the_javascript_apps_steps() {
    let file = data();
    // The residuals and Jacobian agree to 1e-9 or better row by row, and the two runs take the
    // same accept and reject decisions, but a refinement is an iteration: a difference of 1e-13
    // in a step grows along a run that creeps for dozens of steps through a narrow valley.
    let mut step = Worst::new("merit after one of the first steps", 1e-8);
    let mut merit = Worst::new("final merit", 1e-9);
    let mut thickness = Worst::new("final thickness, of 1 nm or itself", 1e-7);
    let (mut runs, mut steps, mut ended) = (0, 0, 0);
    for recorded in &file.designs {
        for run in &recorded.runs {
            let at = format!(
                "{} {} {}+{}",
                recorded.name, run.list, run.surface_mode, run.mf_eval_mode
            );
            let rows = rows_of(&file, run);
            if !["ar", "flat", "own"].contains(&run.list.as_str()) || is_sensitive(&rows) {
                continue;
            }
            if run.error.is_some() || rows.iter().any(|r| matches!(r.kind, Kind::NotEvaluatedYet)) {
                continue;
            }
            let design = design_of(&recorded.name, run);
            let mut engine = Engine::new(&design, &rows, Options::default()).unwrap();
            assert_eq!(engine.thicknesses_nm(), run.start, "{at}: start");
            let trajectory = run_loop(&mut engine, file.budget);
            assert_eq!(trajectory.len(), run.trajectory.len(), "{at}: steps taken");
            assert_eq!(engine.iterations(), run.iterations, "{at}: iterations");
            assert_eq!(
                engine.stopped_by().map(|r| r.name()),
                run.stopped_by.as_deref(),
                "{at}: stopped by"
            );
            for (i, (got, want)) in trajectory
                .iter()
                .zip(&run.trajectory)
                .enumerate()
                .take(EARLY)
            {
                step.check(miss(*got, want.unwrap(), 1e-12), || {
                    format!("{at}: step {i}")
                });
                steps += 1;
            }
            // A run that used up its steps was still creeping, and its end is as sensitive to
            // rounding as its late steps; the ones a stopping test ended are compared at the end.
            if run.stopped_by.is_some() {
                merit.check(miss(engine.best_merit(), run.merit.unwrap(), 1e-12), || {
                    at.clone()
                });
                for (k, (got, want)) in engine
                    .thicknesses_nm()
                    .iter()
                    .zip(&run.thicknesses)
                    .enumerate()
                {
                    thickness.check(miss(*got, *want, 1.0), || format!("{at}: layer {k}"));
                }
                ended += 1;
            }
            runs += 1;
        }
    }
    step.report();
    merit.report();
    thickness.report();
    println!("  {runs} runs, {steps} steps, {ended} ended by a stopping test");
    assert!(runs >= 80 && steps > 1500 && ended >= 60);
}

/// The steps compared one for one before a long run's rounding grows.
const EARLY: usize = 20;

fn antireflection_rows() -> Vec<Operand> {
    [serde_json::json!({
        "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
        "aoi": 0, "pol": "avg", "target": 0, "weight": 1
    })]
    .iter()
    .map(Operand::from_value)
    .collect()
}

#[test]
fn refine_writes_the_best_point_into_the_design_and_leaves_a_locked_layer_alone() {
    // One MgF2 film on BK7 reflects least over 450 to 650 nm near a quarter wave of the band's
    // middle, 550 / (4 * 1.38) = 100 nm.
    let mut design = Design::new("antireflection");
    design.front_layers = vec![Layer::new("builtin:MgF2", 60.0)];
    let result =
        tf_refine::refine(&design, &antireflection_rows(), Options::default(), 60).unwrap();
    // Bare glass reflects 4 %, a film of 60 nm 2.3 % on average, and the best film 1.4 %.
    assert!(result.merit < 0.7 * result.initial_merit, "{result:?}");
    assert!(
        result.merit < 0.02 && result.initial_merit > 0.02,
        "{result:?}"
    );
    let thickness = result.design.front_layers[0].thickness_nm();
    assert!((90.0..110.0).contains(&thickness), "{thickness}");
    assert_eq!(result.trajectory.len(), result.iterations + 1);
    assert!(
        result.stopped_by.is_some(),
        "a single film converges in 60 steps"
    );
    // The design handed in is not changed.
    assert_eq!(design.front_layers[0].thickness_nm(), 60.0);

    // A locked layer is not a variable.
    let mut two = Design::new("two films");
    two.front_layers = vec![
        Layer::new("builtin:MgF2", 60.0),
        Layer::new("builtin:SiO2", 40.0),
    ];
    two.front_layers[1].locked = Some(true);
    let result = tf_refine::refine(&two, &antireflection_rows(), Options::default(), 60).unwrap();
    assert_eq!(result.design.front_layers[1].thickness_nm(), 40.0);
    assert_ne!(result.design.front_layers[0].thickness_nm(), 60.0);
}

#[test]
fn a_row_that_cannot_be_scored_or_a_material_that_does_not_resolve_is_an_error() {
    let mut design = Design::new("d");
    design.front_layers = vec![Layer::new("builtin:MgF2", 60.0)];
    let unknown = [Operand::from_value(&serde_json::json!({
        "id": "x", "type": "QQQ", "enabled": true, "weight": 1
    }))];
    let error = Engine::new(&design, &unknown, Options::default())
        .err()
        .unwrap();
    assert!(error.to_string().starts_with("row 1 QQQ"), "{error}");
    design.front_layers[0].material = Some("user:Gone".into());
    assert!(Engine::new(&design, &antireflection_rows(), Options::default()).is_err());
}

#[test]
fn nothing_free_is_converged_from_the_start() {
    let mut design = Design::new("d");
    design.front_layers = vec![Layer::new("builtin:MgF2", 60.0)];
    design.front_layers[0].locked = Some(true);
    let mut engine = Engine::new(&design, &antireflection_rows(), Options::default()).unwrap();
    assert!(engine.is_converged());
    let before = engine.merit();
    engine.step().unwrap();
    assert_eq!((engine.merit(), engine.iterations()), (before, 0));
}

/// The lists with worst-case rows, wavelength rows and phase rows, the design's own among them where
/// it holds one. The wavelength of an extremum is found
/// to about 1e-6 nm, which moves a Jacobian row by 6e-5 of its size, and the merit of such a
/// row is not smooth, so two runs from the same start part ways after a few steps. The first
/// steps, which differ only by that, are compared.
#[test]
fn on_rows_that_are_not_smooth_the_first_steps_agree() {
    let file = data();
    let mut step = Worst::new("merit after one of the first steps", 1e-4);
    let (mut runs, mut steps) = (0, 0);
    for recorded in &file.designs {
        for run in &recorded.runs {
            let at = format!(
                "{} {} {}+{}",
                recorded.name, run.list, run.surface_mode, run.mf_eval_mode
            );
            let rows = rows_of(&file, run);
            let sensitive = ["worst", "wave", "decibel"].contains(&run.list.as_str())
                || (run.list == "own" && is_sensitive(&rows));
            let unevaluated = rows.iter().any(|r| matches!(r.kind, Kind::NotEvaluatedYet));
            if !sensitive || unevaluated || run.error.is_some() {
                continue;
            }
            let design = design_of(&recorded.name, run);
            let mut engine = Engine::new(&design, &rows, Options::default()).unwrap();
            assert_eq!(engine.thicknesses_nm(), run.start, "{at}: start");
            let trajectory = run_loop(&mut engine, FIRST_STEPS);
            for (i, got) in trajectory.iter().enumerate().take(run.trajectory.len()) {
                step.check(miss(*got, run.trajectory[i].unwrap(), 1e-12), || {
                    format!("{at}: step {i}")
                });
                steps += 1;
            }
            runs += 1;
        }
    }
    step.report();
    println!("  {runs} runs, {steps} steps");
    assert!(runs >= 80);
}

const FIRST_STEPS: usize = 3;
