//! The synthesis of the optimizer benchmark against the JavaScript app's, on cases of the
//! benchmark (recorded by `tools/reference/benchmark.mjs`): its needle and gradual evolution loop
//! with every new best it found, and its ranking of the quarter- and half-wave seeds.

use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use std::time::Duration;
use tf_design::{Design, Layer};
use tf_merit::Operand;
use tf_refine::Method;
use tf_synth::{BenchSettings, BenchTick, Stop, rank_bench_seeds, run_bench_synthesis};

type LayerRec = (String, Option<f64>, bool);

#[derive(Deserialize)]
struct File {
    synth: Vec<SynthRec>,
    seed: Vec<SeedRec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SynthCfg {
    max_layers: usize,
    inner_iter: usize,
    max_steps: usize,
    engine: String,
    consolidate: bool,
    consolidate_tol: f64,
}

#[derive(Deserialize)]
struct TickRec {
    mf: Option<f64>,
    layers: usize,
    steps: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SynthRec {
    name: String,
    forced: bool,
    start: Value,
    ops: Vec<Value>,
    pool: Vec<String>,
    d_min: f64,
    cfg: SynthCfg,
    ticks: Vec<TickRec>,
    mf: Option<f64>,
    layers: usize,
    steps: usize,
    front: Vec<LayerRec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SeedCfg {
    engine: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SeedRec {
    name: String,
    ops: Vec<Value>,
    d_min: f64,
    cfg: SeedCfg,
    iterations: usize,
    seeds: Vec<Value>,
    mf: Option<f64>,
    layers: usize,
    front: Vec<LayerRec>,
}

fn data() -> File {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join("benchmark.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap()
}

fn design_of(value: &Value) -> Design {
    Design::from_json(&value.to_string()).unwrap()
}

fn rows_of(ops: &[Value]) -> Vec<Operand> {
    ops.iter().map(Operand::from_value).collect()
}

fn method_of(name: &str) -> Method {
    Method::from_name(name).unwrap_or_else(|| panic!("no method {name}"))
}

fn miss(a: f64, b: f64) -> f64 {
    (a - b).abs() / b.abs().max(1e-12)
}

// The runs are the same arithmetic on the same numbers, with sums and products in another order:
// a difference of a few units in the last place grows over the refinements of a run, to 1e-9 of
// the merit by the end of the longest of these cases.
const MERIT_TOLERANCE: f64 = 1e-7;

// A thickness may differ by this share of itself, or by THICKNESS_FLOOR_NM where that is more.
// The merit fixes the thickness of a thin layer weakly, and Newton-CG ends on a gradient test:
// in ge-shortpass two layers under 7 nm end 3e-6 nm (5e-7 of themselves) apart while the merits
// agree to 1e-15.
const THICKNESS_TOLERANCE: f64 = 1e-7;
const THICKNESS_FLOOR_NM: f64 = 1e-5;

/// The largest difference of the thicknesses of two stacks as a share of the difference allowed,
/// or infinity where they are not the same sequence of materials.
fn stack_miss(got: &[Layer], want: &[LayerRec]) -> f64 {
    if got.len() != want.len() {
        return f64::INFINITY;
    }
    let mut worst = 0.0_f64;
    for (g, w) in got.iter().zip(want) {
        if g.material.as_deref() != Some(w.0.as_str()) {
            return f64::INFINITY;
        }
        let want_nm = w.1.unwrap_or(0.0);
        let allowed = (THICKNESS_TOLERANCE * want_nm.abs()).max(THICKNESS_FLOOR_NM);
        worst = worst.max((g.thickness_nm() - want_nm).abs() / allowed);
    }
    worst
}

#[test]
fn the_benchmark_synthesis_is_the_javascript_apps() {
    let file = data();
    let mut worst = 0.0_f64;
    for run in &file.synth {
        let start = design_of(&run.start);
        let rows = rows_of(&run.ops);
        let settings = BenchSettings {
            forced: run.forced,
            d_min_nm: run.d_min,
            method: method_of(&run.cfg.engine),
            refine_iterations: run.cfg.inner_iter,
            budget: Duration::MAX,
            max_layers: run.cfg.max_layers,
            max_steps: run.cfg.max_steps,
            consolidate: run.cfg.consolidate,
            consolidate_tolerance: run.cfg.consolidate_tol,
        };
        let mut ticks: Vec<BenchTick> = Vec::new();
        let outcome = run_bench_synthesis(
            &start,
            &rows,
            &run.pool,
            &settings,
            Stop::never(),
            &mut |tick| ticks.push(*tick),
        )
        .unwrap_or_else(|e| panic!("{}: {e}", run.name));
        assert_eq!(ticks.len(), run.ticks.len(), "{}: new bests", run.name);
        for (i, (got, want)) in ticks.iter().zip(&run.ticks).enumerate() {
            assert_eq!(got.layers, want.layers, "{} best {i}: layers", run.name);
            assert_eq!(got.steps, want.steps, "{} best {i}: steps", run.name);
            let m = miss(got.merit, want.mf.unwrap());
            worst = worst.max(m);
            assert!(
                m < MERIT_TOLERANCE,
                "{} best {i}: merit {} against {:?}",
                run.name,
                got.merit,
                want.mf
            );
        }
        assert_eq!(outcome.steps, run.steps, "{}: steps", run.name);
        assert_eq!(
            outcome.design.front_layers.len(),
            run.layers,
            "{}: layers",
            run.name
        );
        let m = miss(outcome.merit, run.mf.unwrap());
        let s = stack_miss(&outcome.design.front_layers, &run.front);
        worst = worst.max(m);
        assert!(
            m < MERIT_TOLERANCE,
            "{}: merit {} against {:?}",
            run.name,
            outcome.merit,
            run.mf
        );
        assert!(
            s <= 1.0,
            "{}: thicknesses miss by {s} times the allowed",
            run.name
        );
    }
    eprintln!("benchmark synthesis: worst relative merit difference {worst:e}");
}

#[test]
fn the_benchmark_seed_ranking_is_the_javascript_apps() {
    let file = data();
    let mut worst = 0.0_f64;
    for run in &file.seed {
        let seeds: Vec<Design> = run.seeds.iter().map(design_of).collect();
        let rows = rows_of(&run.ops);
        let best = rank_bench_seeds(
            &seeds,
            &rows,
            run.d_min,
            method_of(&run.cfg.engine),
            run.iterations,
            Stop::never(),
        )
        .unwrap_or_else(|e| panic!("{}: {e}", run.name))
        .unwrap_or_else(|| panic!("{}: no seed", run.name));
        assert_eq!(
            best.design.front_layers.len(),
            run.layers,
            "{}: layers",
            run.name
        );
        let m = miss(best.merit, run.mf.unwrap());
        let s = stack_miss(&best.design.front_layers, &run.front);
        worst = worst.max(m);
        assert!(
            m < MERIT_TOLERANCE,
            "{}: merit {} against {:?}",
            run.name,
            best.merit,
            run.mf
        );
        assert!(
            s <= 1.0,
            "{}: thicknesses miss by {s} times the allowed",
            run.name
        );
    }
    eprintln!("benchmark seeds: worst relative merit difference {worst:e}");
}
