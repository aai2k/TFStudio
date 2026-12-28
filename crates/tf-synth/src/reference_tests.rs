//! The synthesis against the JavaScript app's, on designs of its test corpus and two built
//! there (recorded by `tools/reference/synth.mjs`): the needle scan of a design, a needle run and
//! a gradual evolution run, each with every generation it accepted.

use crate::candidate::try_candidate;
use crate::ge::{GeSettings, run_gradual_evolution};
use crate::hooks::Stop;
use crate::needle::{NeedleSettings, run_needle};
use crate::refine::Refiner;
use crate::scan::{Candidate, Place, scan_needles};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use tf_design::{Design, Layer, Side};
use tf_merit::{Kind, Operand, densify_for_run};
use tf_refine::Method;

#[derive(Deserialize)]
struct File {
    needle: Value,
    ge: Value,
    scan: ScanCfg,
    lists: BTreeMap<String, Vec<Value>>,
    runs: Vec<Run>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanCfg {
    delta_nm: f64,
    d_min: f64,
    n_intra: usize,
}

type LayerRec = (String, Option<f64>, bool);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Run {
    design: String,
    corpus: bool,
    surface_mode: String,
    mf_eval_mode: String,
    list: String,
    pool: Vec<String>,
    front_layers: Vec<LayerRec>,
    back_layers: Vec<LayerRec>,
    scan: Vec<ScanSide>,
    candidates: Vec<TriedRec>,
    needle: NeedleRec,
    ge: GeRec,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TriedRec {
    pos: f64,
    material_id: String,
    intra: bool,
    layer_k: Option<usize>,
    frac: Option<f64>,
    side: String,
    needle: JobRec,
    ge: JobRec,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JobRec {
    d_opt: Option<f64>,
    mf: Option<f64>,
    kept: bool,
    front: Vec<LayerRec>,
    back: Vec<LayerRec>,
}

#[derive(Deserialize)]
struct ScanSide {
    side: String,
    mf0: Option<f64>,
    candidates: Vec<CandidateRec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CandidateRec {
    pos: f64,
    material_id: String,
    d_m_f: Option<f64>,
    intra: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GenerationRec {
    mf: Option<f64>,
    side: String,
    layer_count: usize,
    insert_mat: Option<String>,
    rescued: bool,
    #[serde(rename = "final")]
    closing: bool,
    front: Vec<LayerRec>,
    back: Vec<LayerRec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NeedleRec {
    error: Option<String>,
    stop_reason: Option<String>,
    #[serde(default)]
    generations: Vec<GenerationRec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RowRec {
    #[serde(rename = "type")]
    kind: String,
    mf: Option<f64>,
    layer_count: usize,
    insert_mat: Option<String>,
    front: Vec<LayerRec>,
    back: Vec<LayerRec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeRec {
    error: Option<String>,
    stop_reason: Option<String>,
    ge_steps: Option<usize>,
    #[serde(default)]
    history: Vec<RowRec>,
}

fn data() -> File {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join("synth.json");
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

fn design_of(run: &Run) -> Design {
    let mut design = if run.corpus {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("tf-design")
            .join("tests")
            .join("data")
            .join("designs")
            .join(format!("{}.tfs", run.design));
        let mut d = Design::read(&path).unwrap();
        d.other.remove("meritOperands");
        d
    } else {
        Design::new(&run.design)
    };
    design.surface_mode = Some(run.surface_mode.clone());
    design.mf_eval_mode = Some(run.mf_eval_mode.clone());
    design.front_layers = layers_of(&run.front_layers);
    design.back_layers = layers_of(&run.back_layers);
    design
}

fn rows_of(file: &File, run: &Run) -> Vec<Operand> {
    file.lists[&run.list]
        .iter()
        .map(Operand::from_value)
        .collect()
}

fn side_of(name: &str) -> Side {
    if name == "back" {
        Side::Back
    } else {
        Side::Front
    }
}

fn needle_settings(file: &File) -> NeedleSettings {
    let n = &file.needle;
    NeedleSettings {
        max_layers: n["maxLayers"].as_u64().unwrap() as usize,
        delta_nm: n["deltaNm"].as_f64().unwrap(),
        d_min_nm: n["dMin"].as_f64().unwrap(),
        refine_iterations: n["refineIter"].as_u64().unwrap() as usize,
        target_merit: n["targetMF"].as_f64().unwrap(),
        batch_size: n["threads"].as_u64().unwrap() as usize,
        ..NeedleSettings::default()
    }
}

fn ge_settings(file: &File) -> GeSettings {
    let g = &file.ge;
    GeSettings {
        max_layers: g["maxLayers"].as_u64().unwrap() as usize,
        max_steps: g["maxGeCycles"].as_u64().unwrap() as usize,
        target_merit: g["targetMF"].as_f64().unwrap(),
        refine_iterations: g["refineIter"].as_u64().unwrap() as usize,
        d_min_nm: g["dMin"].as_f64().unwrap(),
        batch_size: g["threads"].as_u64().unwrap() as usize,
        ..GeSettings::default()
    }
}

fn miss(a: f64, b: f64) -> f64 {
    (a - b).abs() / b.abs().max(1e-12)
}

/// The largest relative difference of the thicknesses of two stacks, or infinity where they are
/// not the same sequence of materials.
fn stack_miss(got: &[Layer], want: &[LayerRec]) -> f64 {
    if got.len() != want.len() {
        return f64::INFINITY;
    }
    let mut worst = 0.0_f64;
    for (g, w) in got.iter().zip(want) {
        if g.material.as_deref() != Some(w.0.as_str()) {
            return f64::INFINITY;
        }
        worst = worst.max(miss(g.thickness_nm(), w.1.unwrap_or(0.0)));
    }
    worst
}

#[test]
fn the_needle_scan_is_the_javascript_apps() {
    let file = data();
    let mut worst = 0.0_f64;
    let (mut runs, mut candidates) = (0, 0);
    for run in &file.runs {
        let design = design_of(run);
        let rows = rows_of(&file, run);
        for recorded in &run.scan {
            let at = format!(
                "{} {}+{} {} {}",
                run.design, run.surface_mode, run.mf_eval_mode, run.list, recorded.side
            );
            let scan = scan_needles(
                &rows,
                &design,
                side_of(&recorded.side),
                &run.pool,
                file.scan.delta_nm,
                file.scan.d_min,
                file.scan.n_intra,
            )
            .unwrap();
            assert!(
                miss(scan.merit, recorded.mf0.unwrap()) < 1e-9,
                "{at}: optical merit {} against {:?}",
                scan.merit,
                recorded.mf0
            );
            assert_eq!(scan.candidates.len(), recorded.candidates.len(), "{at}");
            let scale = recorded
                .candidates
                .iter()
                .filter_map(|c| c.d_m_f)
                .fold(1e-12_f64, |m, d| m.max(d.abs()));
            for (got, want) in scan.candidates.iter().zip(&recorded.candidates) {
                assert_eq!(got.material, want.material_id, "{at}");
                assert_eq!(got.is_inside(), want.intra, "{at}");
                assert!(
                    (got.position() - want.pos).abs() < 1e-12,
                    "{at}: {got:?} against position {} {} {}",
                    want.pos,
                    want.material_id,
                    want.intra
                );
                let d = (got.d_merit - want.d_m_f.unwrap()).abs() / scale;
                worst = worst.max(d);
                assert!(d < 1e-6, "{at}: {got:?} against {}", want.d_m_f.unwrap());
                candidates += 1;
            }
        }
        runs += 1;
    }
    println!("  {runs} designs, {candidates} candidates, worst {worst:.1e} of the largest");
    assert!(runs >= 20 && candidates > 300);
}

/// Whether a generation of this crate's needle run is the JavaScript app's: the side, the layers
/// and the material of the needle, the merit and the thicknesses.
fn same_generation(g: &crate::needle::Generation, w: &GenerationRec) -> bool {
    g.layer_count == w.layer_count
        && g.inserted == w.insert_mat
        && g.rescued == w.rescued
        && g.closing == w.closing
        && miss(g.merit, w.mf.unwrap()) <= 1e-6
        && stack_miss(&g.front_layers, &w.front) < 1e-4
        && stack_miss(&g.back_layers, &w.back) < 1e-4
}

/// A needle run is the iteration of a refinement that stops on a gain of 1e-4 over six steps, and
/// a refinement of the Newton or conjugate-gradient kind that two programs agree on to 1e-3 after
/// one insertion (`a_needle_put_in_and_refined...` below) parts by more after several: a needle of
/// 1e-12 nm more or less sends the Rust run itself down another branch in two of the runs here.
/// So the runs are held to the JavaScript's generation by generation where they agree and, where
/// they do not, to the first generation and the end.
#[test]
fn needle_runs_follow_the_javascript_apps() {
    let file = data();
    let settings = needle_settings(&file);
    let (mut runs, mut whole, mut generations, mut agreeing, mut same_end) = (0, 0, 0, 0, 0);
    for run in file.runs.iter().filter(|r| r.needle.error.is_none()) {
        let at = format!(
            "{} {}+{} {}",
            run.design, run.surface_mode, run.mf_eval_mode, run.list
        );
        let out = run_needle(&design_of(run), &rows_of(&file, run), &run.pool, &settings).unwrap();
        let legacy = &run.needle.generations;
        // The legacy run could accept a split that put its active side over the cap.
        let overshoot = legacy
            .iter()
            .position(|row| !row.closing && row.layer_count > settings.max_layers);
        let want = &legacy[..overshoot.unwrap_or(legacy.len())];
        let got = if overshoot == Some(0) && out.generations.iter().all(|row| row.closing) {
            &[][..]
        } else {
            &out.generations[..]
        };
        assert!(
            got.iter()
                .all(|row| row.closing || row.layer_count <= settings.max_layers),
            "{at}: layer limit"
        );
        let agree = got
            .iter()
            .zip(want)
            .take_while(|(g, w)| same_generation(g, w))
            .count();
        // The first generation is the one chosen from the same scan: the same needle, at a
        // merit within 1e-3.
        if let (Some(g), Some(w)) = (got.first(), want.first()) {
            assert_eq!(
                (g.layer_count, &g.inserted, g.side),
                (w.layer_count, &w.insert_mat, side_of(&w.side)),
                "{at}: first generation"
            );
            let expected = w.mf.unwrap();
            assert!(
                miss(g.merit, expected) < 1e-3,
                "{at}: first generation merit {} against {expected}",
                g.merit
            );
        }
        runs += 1;
        whole += usize::from(agree == want.len() && got.len() == want.len());
        generations += want.len();
        agreeing += agree;
        let end = if overshoot.is_some() {
            Some("maxLayers")
        } else {
            run.needle.stop_reason.as_deref()
        };
        same_end += usize::from(Some(out.end.name()) == end);
    }
    println!(
        "  {runs} runs: {whole} follow the JavaScript's whole, {agreeing} of {generations} generations agree, {same_end} end on the same test"
    );
    assert!(whole >= 20 && same_end >= 22 && agreeing * 10 >= generations * 8);
}

/// The history rows of a gradual evolution run, held as the needle runs are. A run takes a
/// forced step, then needles, then a freed layer, and each refinement is a place to part from
/// the JavaScript's, so the rows agree for a few steps and the share that does is the measure.
#[test]
#[ignore = "takes several minutes in a debug build; run with --ignored"]
fn gradual_evolution_runs_follow_the_javascript_apps() {
    let file = data();
    let settings = ge_settings(&file);
    let (mut runs, mut rows, mut agreeing, mut same_end, mut same_steps) = (0, 0, 0, 0, 0);
    for run in file.runs.iter().filter(|r| r.ge.error.is_none()) {
        let at = format!(
            "{} {}+{} {}",
            run.design, run.surface_mode, run.mf_eval_mode, run.list
        );
        let out =
            run_gradual_evolution(&design_of(run), &rows_of(&file, run), &run.pool, &settings)
                .unwrap();
        let want = &run.ge.history;
        let agree = out
            .rows
            .iter()
            .zip(want)
            .take_while(|(g, w)| {
                g.kind.name() == w.kind
                    && g.layer_count == w.layer_count
                    && g.inserted == w.insert_mat
                    && miss(g.merit, w.mf.unwrap()) <= 1e-6
                    && stack_miss(&g.front_layers, &w.front) < 1e-4
                    && stack_miss(&g.back_layers, &w.back) < 1e-4
            })
            .count();
        assert!(agree >= 2, "{at}: the first rows agree only to {agree}");
        runs += 1;
        rows += want.len();
        agreeing += agree;
        same_end += usize::from(Some(out.end.name()) == run.ge.stop_reason.as_deref());
        same_steps += usize::from(Some(out.steps) == run.ge.ge_steps);
    }
    println!(
        "  {runs} runs: {agreeing} of {rows} rows agree, {same_end} end on the same test, {same_steps} take the same number of steps"
    );
    assert!(agreeing * 10 >= rows * 6 && same_end == runs && same_steps == runs);
}

/// Score a fixed recipe on the original grid so a scoring error is distinguishable
/// from two refinements reaching different thicknesses.
fn check_recipe_merit(rows: &[Operand], design: &Design, expected: f64, at: &str) {
    let score = crate::grid::merit_of(rows, design).unwrap();
    assert!(
        miss(score, expected) < 1e-9,
        "{at}: fixed recipe merit {score} against {expected}"
    );
}

/// What a candidate refinement came to, against the JavaScript worker's: the thickness the needle
/// went in at, the merit, whether the needle stayed a layer and the layers.
#[test]
fn a_needle_put_in_and_refined_comes_to_what_the_javascript_worker_gets() {
    let file = data();
    let (mut count, mut worst_merit, mut worst_layers, mut worst_needle) =
        (0, 0.0_f64, 0.0_f64, 0.0_f64);
    for run in &file.runs {
        let design = design_of(run);
        let all = rows_of(&file, run);
        let enabled = |rows: &[Operand]| {
            rows.iter()
                .filter(|r| r.enabled)
                .cloned()
                .collect::<Vec<_>>()
        };
        let needle_rows = densify_for_run(
            enabled(&all)
                .into_iter()
                .filter(|r| !matches!(r.kind, Kind::Constraint { .. }))
                .collect(),
            &design,
        );
        let ge_rows = densify_for_run(enabled(&all), &design);
        let needle = needle_settings(&file);
        let ge = ge_settings(&file);
        for rec in &run.candidates {
            let at = format!(
                "{} {}+{} {} {} {}",
                run.design, run.surface_mode, run.mf_eval_mode, run.list, rec.material_id, rec.pos
            );
            let site = if rec.intra {
                Place::Inside {
                    layer: rec.layer_k.unwrap(),
                    fraction: rec.frac.unwrap(),
                }
            } else {
                Place::Gap(rec.pos as usize)
            };
            let candidate = Candidate {
                side: side_of(&rec.side),
                material: rec.material_id.clone(),
                site,
                d_merit: 0.0,
                gradient: 0.0,
            };
            let step_iterations = ge.refine_iterations.min(15);
            let pipelines = [
                (
                    "needle",
                    &rec.needle,
                    Refiner {
                        rows: &needle_rows,
                        candidate_merit: None,
                        preview: None,
                        method: Method::TrustRegionNewton,
                        d_min_nm: needle.d_min_nm,
                        stop: Stop::never(),
                    },
                    needle.refine_iterations,
                    0,
                ),
                (
                    "ge",
                    &rec.ge,
                    Refiner {
                        rows: &ge_rows,
                        candidate_merit: None,
                        preview: None,
                        method: Method::ConjugateGradient,
                        d_min_nm: ge.d_min_nm,
                        stop: Stop::never(),
                    },
                    step_iterations,
                    (step_iterations / 2).max(1),
                ),
            ];
            for (name, want, refiner, iterations, extra) in pipelines {
                let recorded = Design {
                    front_layers: layers_of(&want.front),
                    back_layers: layers_of(&want.back),
                    ..design.clone()
                };
                check_recipe_merit(refiner.rows, &recorded, want.mf.unwrap(), &at);
                let got = try_candidate(&refiner, &design, &candidate, iterations, extra).unwrap();
                check_recipe_merit(refiner.rows, &got.scored.design, got.scored.merit, &at);
                worst_needle = worst_needle.max(miss(got.needle_nm, want.d_opt.unwrap()));
                let merit = miss(got.scored.merit, want.mf.unwrap());
                worst_merit = worst_merit.max(merit);
                assert_eq!(got.kept, want.kept, "{at} {name}: needle kept");
                let layers = stack_miss(&got.scored.design.front_layers, &want.front)
                    .max(stack_miss(&got.scored.design.back_layers, &want.back));
                worst_layers = worst_layers.max(layers);
                assert!(
                    merit < 1e-3 && layers < 1e-2,
                    "{at} {name}: merit {} against {:?}, layers off by {layers:e}",
                    got.scored.merit,
                    want.mf
                );
                count += 1;
            }
        }
    }
    println!(
        "  {count} refinements: needle thickness {worst_needle:.1e}, merit {worst_merit:.1e}, layers {worst_layers:.1e}"
    );
    assert!(count >= 100);
}
