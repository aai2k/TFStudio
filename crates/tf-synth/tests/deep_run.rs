//! A deep synthesis run end to end on small cases: it improves the design within the layer cap, gives
//! the same answer on any number of threads, reports its phases in order, and ends on a Stop with
//! the best design so far.

use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use tf_design::{Design, Layer};
use tf_merit::{Context, NeedleScanSpec, NeedleSite, Operand, merit_at};
use tf_refine::EnvironmentGroup;
use tf_synth::{
    Candidate, CandidateMerit, DeepEvent, DeepMethod, DeepObserver, DeepOutcome, DeepSettings,
    Held, Mute, NeedleEnvironments, Phase, Place, Scan, SearchOpts, Stop, SynthError,
    run_deep_synthesis_in_environments, run_deep_synthesis_with,
};

const POOL: [&str; 3] = ["builtin:TiO2", "builtin:SiO2", "builtin:MgF2"];

fn pool() -> Vec<String> {
    POOL.iter().map(|s| s.to_string()).collect()
}

fn design(rows: serde_json::Value, layers: &[(&str, f64)]) -> (Design, Vec<Operand>) {
    let mut design = Design::new("deep");
    design.front_layers = layers.iter().map(|(m, t)| Layer::new(m, *t)).collect();
    design.other.insert("meritOperands".into(), rows);
    let operands = Operand::rows_of(&design);
    (design, operands)
}

fn antireflection() -> serde_json::Value {
    json!([{
        "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
        "aoi": 0, "pol": "avg", "target": 0, "weight": 1
    }])
}

fn small(threads: usize, max_layers: usize) -> DeepSettings {
    let mut method = DeepMethod::DEFAULT;
    method.search = SearchOpts {
        rounds: 3,
        children: 4,
        ..SearchOpts::DEFAULT
    };
    DeepSettings {
        d_min_nm: 10.0,
        max_layers,
        threads,
        seed: 7,
        method,
        ..DeepSettings::default()
    }
}

#[derive(Default)]
struct Recorder {
    phases: Vec<Phase>,
    rounds: usize,
    bests: Vec<f64>,
}

impl DeepObserver for Recorder {
    fn event(&mut self, event: &DeepEvent, _best: Option<&Held>) {
        match event {
            DeepEvent::Phase(p) => self.phases.push(*p),
            DeepEvent::Round { .. } => self.rounds += 1,
            DeepEvent::Best { mf, .. } => self.bests.push(*mf),
            _ => {}
        }
    }
}

fn run(
    design: &Design,
    rows: &[Operand],
    settings: &DeepSettings,
    observer: &mut dyn DeepObserver,
) -> DeepOutcome {
    run_deep_synthesis_with(design, rows, &pool(), settings, Stop::never(), observer)
        .expect("a run")
}

#[test]
fn a_run_from_nothing_builds_an_antireflection_coating_within_the_cap() {
    let (design, rows) = design(antireflection(), &[]);
    let mut recorder = Recorder::default();
    let out = run(&design, &rows, &small(1, 6), &mut recorder);
    let best = out.best.expect("a design within the cap");
    assert!(!out.stopped);
    assert!(best.layers.len() <= 6 && !best.layers.is_empty());
    // A bare BK7 plate reflects about 4 %: the merit of that is far above where the run ends.
    assert!(best.mf < 0.01, "merit {}", best.mf);
    assert_eq!(recorder.phases.first(), Some(&Phase::Ge));
    assert_eq!(recorder.phases.last(), Some(&Phase::Search));
    assert!(out.search.is_some_and(|s| s.rounds <= 3));
    assert!(out.start.is_some_and(|s| s.layers <= 6));
    assert!(!out.parts.comb_on && !out.trace.points.is_empty());
}

#[test]
fn the_answer_is_the_same_on_any_number_of_threads() {
    let (design, rows) = design(antireflection(), &[("builtin:SiO2", 100.0)]);
    let one = run(&design, &rows, &small(1, 5), &mut Mute);
    let three = run(&design, &rows, &small(3, 5), &mut Mute);
    let (a, b) = (one.best.expect("one"), three.best.expect("three"));
    assert_eq!(a.layers, b.layers);
    assert_eq!(a.mf.to_bits(), b.mf.to_bits());
    assert_eq!(one.trace, three.trace);
}

#[test]
fn a_bandpass_target_runs_the_comb() {
    let rows = json!([
        { "id": "s1", "type": "TAV", "enabled": true, "lambdaStart": 500, "lambdaEnd": 560, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 },
        { "id": "p1", "type": "TAV", "enabled": true, "lambdaStart": 575, "lambdaEnd": 585, "aoi": 0, "pol": "avg", "target": 1, "weight": 1 },
        { "id": "s2", "type": "TAV", "enabled": true, "lambdaStart": 600, "lambdaEnd": 640, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 },
        { "id": "p2", "type": "TAV", "enabled": true, "lambdaStart": 655, "lambdaEnd": 665, "aoi": 0, "pol": "avg", "target": 1, "weight": 1 },
        { "id": "s3", "type": "TAV", "enabled": true, "lambdaStart": 680, "lambdaEnd": 720, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 }
    ]);
    let (design, rows) = design(rows, &[]);
    let mut settings = small(2, 12);
    settings.d_min_nm = 20.0;
    let mut recorder = Recorder::default();
    let out = run(&design, &rows, &settings, &mut recorder);
    assert!(out.parts.comb_on, "{:?}", out.parts);
    assert_eq!(recorder.phases.first(), Some(&Phase::Comb));
    assert!(out.best.is_some_and(|b| b.layers.len() <= 12));
}

#[test]
fn a_stop_ends_the_run_on_the_design_so_far() {
    let (design, rows) = design(antireflection(), &[("builtin:SiO2", 100.0)]);
    let flag = AtomicBool::new(true);
    let err = run_deep_synthesis_with(
        &design,
        &rows,
        &pool(),
        &small(1, 5),
        Stop::when(&flag),
        &mut Mute,
    );
    let out = err.expect("a stopped run still reports");
    assert!(out.stopped);
    flag.store(false, Ordering::Relaxed);
}

#[test]
fn a_run_without_rows_a_pool_or_with_a_locked_layer_is_refused() {
    let (design, rows) = design(json!([]), &[]);
    let refused = run_deep_synthesis_with(
        &design,
        &rows,
        &pool(),
        &small(1, 4),
        Stop::never(),
        &mut Mute,
    );
    assert!(matches!(refused, Err(SynthError::NoRows)));
    let (design, rows) = design_of_ar(&[]);
    let refused =
        run_deep_synthesis_with(&design, &rows, &[], &small(1, 4), Stop::never(), &mut Mute);
    assert!(matches!(refused, Err(SynthError::NoMaterials)));
    let (mut locked, rows) = design_of_ar(&[("builtin:SiO2", 100.0)]);
    locked.front_layers[0].locked = Some(true);
    let refused = run_deep_synthesis_with(
        &locked,
        &rows,
        &pool(),
        &small(1, 4),
        Stop::never(),
        &mut Mute,
    );
    assert!(matches!(refused, Err(SynthError::Locked)));
}

fn design_of_ar(layers: &[(&str, f64)]) -> (Design, Vec<Operand>) {
    design(antireflection(), layers)
}

#[test]
fn every_surface_mode_runs_on_the_coating_it_works_on() {
    for mode in ["front_only", "back_only", "symmetric", "both_independent"] {
        let (mut design, rows) = design(antireflection(), &[("builtin:SiO2", 100.0)]);
        design.back_layers = vec![Layer::new("builtin:TiO2", 60.0)];
        design.surface_mode = Some(mode.to_string());
        let mut settings = small(2, 3);
        settings.method.search = SearchOpts {
            rounds: 1,
            children: 3,
            ..SearchOpts::DEFAULT
        };
        let out = run(&design, &rows, &settings, &mut Mute);
        let best = out
            .best
            .unwrap_or_else(|| panic!("{mode}: no design within the cap"));
        assert!(
            best.layers.len() <= 3 && best.mf.is_finite(),
            "{mode}: {best:?}"
        );
        let back = mode == "back_only";
        assert_eq!(out.side == tf_design::Side::Back, back, "{mode}");
    }
}

// The design and rows of tests/environment_synthesis.mjs at 7c9762f.
fn environment_case() -> (Design, Vec<Operand>) {
    design(
        json!([
            { "id": "r480", "type": "R", "enabled": true, "lambdaStart": 480, "aoi": 0, "target": 0, "weight": 1 },
            { "id": "r560", "type": "R", "enabled": true, "lambdaStart": 560, "aoi": 20, "target": 0, "weight": 2 },
            { "id": "r640", "type": "R", "enabled": true, "lambdaStart": 640, "aoi": 0, "target": 0, "weight": 1 },
            { "id": "t520", "type": "T", "enabled": true, "lambdaStart": 520, "aoi": 0, "target": 0.99, "weight": 1, "env": "env2" },
            { "id": "math", "type": "OPVA", "enabled": true, "refId": "t520", "target": 1, "weight": 1 },
            { "id": "r600", "type": "R", "enabled": true, "lambdaStart": 600, "aoi": 0, "target": 0, "weight": 1, "env": "base" }
        ]),
        &[
            (POOL[0], 24.0),
            (POOL[1], 32.0),
            (POOL[0], 110.0),
            (POOL[1], 92.0),
        ],
    )
}

fn environment_groups(
    recipe: &Design,
    rows: &[Operand],
) -> Result<Vec<EnvironmentGroup>, SynthError> {
    let selected = |id: &str| {
        rows.iter()
            .enumerate()
            .filter_map(|(index, row)| {
                let env = if row.id == "math" {
                    Some("env2")
                } else {
                    row.environment_id.as_deref()
                };
                env.is_none_or(|env| env == id).then_some(index)
            })
            .collect()
    };
    let ones = vec![1.0; recipe.front_layers.len()];
    let mut wet = recipe.clone();
    wet.incident_medium = Some("H2O".into());
    wet.substrate.material = "Al2O3".into();
    let mut edge = recipe.clone();
    let factors = edge
        .front_layers
        .iter_mut()
        .map(|layer| {
            match layer.material.as_deref() {
                Some("builtin:SiO2") => layer.material = Some("MgF2".into()),
                Some("builtin:TiO2") => {
                    layer.thickness_nm = Some(layer.thickness_nm() * 0.9);
                    return 0.9;
                }
                _ => {}
            }
            1.0
        })
        .collect();
    Ok(vec![
        EnvironmentGroup {
            design: recipe.clone(),
            rows: selected("base"),
            factors: ones.clone(),
            base: true,
        },
        EnvironmentGroup {
            design: wet,
            rows: selected("env2"),
            factors: ones,
            base: false,
        },
        EnvironmentGroup {
            design: edge,
            rows: selected("env3"),
            factors,
            base: false,
        },
    ])
}

fn close(actual: f64, expected: f64, tolerance: f64) {
    assert!(
        (actual - expected).abs() < tolerance,
        "{actual} vs {expected}"
    );
}

fn apply_front(recipe: &mut Design, best: &Held) {
    recipe.front_layers = best
        .layers
        .iter()
        .map(|film| Layer::new(&film.material, film.thickness))
        .collect();
}

#[test]
fn base_only_with_an_off_environment_or_a_zero_weight_row_repeats_the_plain_run() {
    let (recipe, rows) = environment_case();
    let plain_rows = &rows
        .iter()
        .filter(|row| !matches!(row.id.as_str(), "t520" | "math"))
        .cloned()
        .collect::<Vec<_>>();
    let settings = small(2, 6);
    let plain = run(&recipe, plain_rows, &settings, &mut Mute);
    let profile = |_: &Design, _: &[Operand], _: &NeedleScanSpec, _: f64, _: Stop<'_>| {
        panic!("base alone uses the plain scan")
    };
    let mut rows = rows;
    for wet_on in [false, true] {
        let only_base = |recipe: &Design, rows: &[Operand]| {
            let mut groups = environment_groups(recipe, rows)?;
            groups.truncate(if wet_on { 2 } else { 1 });
            if wet_on {
                groups[1].rows.retain(|&index| rows[index].id == "t520");
            }
            Ok(groups)
        };
        for row in rows.iter_mut().filter(|row| row.id == "t520") {
            row.weight = if wet_on { 0.0 } else { 1.0 };
        }
        let grouped = run_deep_synthesis_in_environments(
            &recipe,
            &rows,
            &pool(),
            &settings,
            NeedleEnvironments {
                merit: CandidateMerit::new(&only_base),
                profile: &profile,
            },
            Stop::never(),
            &mut Mute,
        )
        .unwrap();
        assert!(grouped.parts.refine.newton);
        assert_eq!(grouped.trace, plain.trace);
        let best = grouped.best.unwrap();
        assert_eq!(best.layers, plain.best.as_ref().unwrap().layers);
        assert_eq!(best.mf.to_bits(), plain.best.as_ref().unwrap().mf.to_bits());
    }
}

#[test]
fn grouped_deep_scores_the_current_recipe_with_and_without_a_cone() {
    let (recipe, rows) = environment_case();
    let objective = CandidateMerit::new(&environment_groups);
    let scans = AtomicBool::new(false);
    let profile =
        |recipe: &Design, rows: &[Operand], scan: &NeedleScanSpec, step: f64, stop: Stop<'_>| {
            scans.store(true, Ordering::Relaxed);
            let (_, merit) = objective.score(recipe, rows, stop)?;
            let mut candidates = Vec::new();
            for descriptor in &scan.descriptors {
                let site = match descriptor.site {
                    NeedleSite::Gap(position) => Place::Gap(position),
                    NeedleSite::Inside { layer, fraction } => Place::Inside {
                        layer,
                        fraction: scan.fractions[fraction],
                    },
                };
                let mut candidate = Candidate {
                    side: scan.side,
                    site,
                    material: scan.candidates[descriptor.candidate].clone(),
                    gradient: 0.0,
                    d_merit: 0.0,
                };
                let (_, inserted) = objective.score(&candidate.insert(recipe, step), rows, stop)?;
                candidate.d_merit = inserted - merit;
                candidate.gradient = candidate.d_merit / step;
                candidates.push(candidate);
            }
            Ok(Scan { merit, candidates })
        };
    let mut settings = small(2, 6);
    settings.d_min_nm = 20.0;
    for (cone, legacy_start, legacy_refined) in [
        (false, 0.17086202483552237, 0.059283466703448806),
        (true, 0.170798063555775, 0.05923876455246174),
    ] {
        let mut candidate = recipe.clone();
        if cone {
            candidate.other.insert("cone".into(), cone_spec());
        }
        let out = run_deep_synthesis_in_environments(
            &candidate,
            &rows,
            &pool(),
            &settings,
            NeedleEnvironments {
                merit: objective,
                profile: &profile,
            },
            Stop::never(),
            &mut Mute,
        )
        .unwrap();
        assert_eq!(out.parts.refine.why, Some("environments"));
        assert!(!out.stopped);
        let (before, _) = objective.score(&candidate, &rows, Stop::never()).unwrap();
        close(before, legacy_start, 1e-10);
        close(out.trace.points[0].0, before, 1e-12);
        let refine_tolerance = if cone { 1e-7 } else { 1e-9 };
        close(out.start.unwrap().mf, legacy_refined, refine_tolerance);
        let best = out.best.unwrap();
        apply_front(&mut candidate, &best);
        let (after, _) = objective.score(&candidate, &rows, Stop::never()).unwrap();
        assert!(after < before);
        close(best.mf, after, 1e-12);
    }
    assert!(scans.load(Ordering::Relaxed));
}

fn cone_spec() -> serde_json::Value {
    json!({ "enabled": true, "halfAngleDeg": 8, "distribution": "uniform", "gridPoints": 4 })
}

#[test]
fn plain_cone_deep_uses_gauss_newton_and_reports_the_cone_merit() {
    let (mut recipe, rows) = environment_case();
    let rows: Vec<_> = rows
        .into_iter()
        .filter(|row| !matches!(row.id.as_str(), "t520" | "math"))
        .collect();
    recipe.other.insert("cone".into(), cone_spec());
    let before = Context::new(&recipe).unwrap();
    let out = run(&recipe, &rows, &small(1, 6), &mut Mute);
    assert_eq!(out.parts.refine.why, Some("cone"));
    let best = out.best.unwrap();
    let lengths: Vec<_> = best.layers.iter().map(|layer| layer.thickness).collect();
    assert!(best.mf < merit_at(&before, &rows, &before.thicknesses_nm()));
    apply_front(&mut recipe, &best);
    let after = Context::new(&recipe).unwrap();
    close(best.mf, merit_at(&after, &rows, &lengths), 1e-12);
}
