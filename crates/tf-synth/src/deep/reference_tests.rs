//! The deep synthesis against what the JavaScript app computes (`tools/reference/deep.mjs`, read from
//! `tests/data/deep.json`): the merit and refinement of a stack, the target points and the comb, the
//! forced steps and their minima, the needle scan and the best thickness of a needle, and the moves a
//! seeded stream draws with what each destroys. Where the arithmetic is the same the numbers agree to
//! rounding; a whole run is chaotic, so its end is compared in classes.

use super::evaluator::{Evaluator, RefineOpts, Spec, SpecInput};
use super::film::{Film, Held};
use super::moves::{DrawContext, destroy, draw_move, drop_layers};
use super::needle::{Needle, Site, Window, floor_held, insert_optimal, scan_window};
use super::points::{PointKind, pass_indices, pass_runs, target_points};
use super::steps::{Step, forced_steps, next_minimum, step_start};
use super::trace::DEFAULT_TARGET_MF;
use super::{DeepMethod, DeepSettings, Mute, SearchOpts, StartKind, comb, run_deep_synthesis_with};
use crate::hooks::Stop;
use serde_json::Value;
use std::sync::Arc;
use tf_design::{Design, Layer};
use tf_merit::{Operand, densify_for_run};
use tf_refine::Rng;

fn data() -> Value {
    let text = include_str!("../../tests/data/deep.json");
    serde_json::from_str(text).expect("deep.json")
}

fn rows_of(name: &str) -> Value {
    let band = |id: &str, from: f64, to: f64, target: f64| {
        serde_json::json!({ "id": id, "type": "TAV", "enabled": true, "lambdaStart": from, "lambdaEnd": to,
            "aoi": 0, "pol": "avg", "target": target, "weight": 1 })
    };
    match name {
        "ar" => {
            serde_json::json!([{ "id": "rav", "type": "RAV", "enabled": true, "lambdaStart": 450,
            "lambdaEnd": 650, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 }])
        }
        _ => Value::Array(vec![
            band("s1", 500.0, 560.0, 0.0),
            band("p1", 575.0, 585.0, 1.0),
            band("s2", 600.0, 640.0, 0.0),
            band("p2", 655.0, 665.0, 1.0),
            band("s3", 680.0, 720.0, 0.0),
        ]),
    }
}

fn films(value: &Value) -> Vec<Film> {
    value
        .as_array()
        .expect("layers")
        .iter()
        .map(|pair| {
            Film::new(
                pair[0].as_str().expect("material"),
                pair[1].as_f64().expect("nm"),
            )
        })
        .collect()
}

fn pool() -> Vec<String> {
    ["TiO2", "SiO2", "MgF2"]
        .iter()
        .map(|s| s.to_string())
        .collect()
}

fn design_of(layers: &[Film], rows: &Value) -> Design {
    let mut design = Design::new("deep");
    design.front_layers = layers
        .iter()
        .map(|l| Layer::new(&l.material, l.thickness))
        .collect();
    design.other.insert("meritOperands".into(), rows.clone());
    design
}

fn spec_of(case: &Value) -> (Arc<Spec>, Vec<Film>) {
    let layers = films(&case["layers"]);
    let rows = rows_of(case["rows"].as_str().expect("rows"));
    let design = design_of(&layers, &rows);
    let enabled: Vec<Operand> = Operand::rows_of(&design)
        .into_iter()
        .filter(|op| op.enabled)
        .collect();
    let spec = Spec::new(SpecInput {
        design: &design,
        rows: densify_for_run(enabled, &design),
        pool: pool(),
        floor_nm: case["dMin"].as_f64().expect("dMin"),
        ceiling_nm: f64::INFINITY,
        max_layers: case["maxLayers"].as_u64().expect("max") as usize,
        refine: RefineOpts::DEFAULT,
        target_mf: DEFAULT_TARGET_MF,
    })
    .expect("a spec");
    let probe = if layers.is_empty() {
        vec![Film::new("SiO2", 100.0)]
    } else {
        layers
    };
    (Arc::new(spec), probe)
}

fn close(a: f64, b: f64, rel: f64) -> bool {
    (a - b).abs() <= rel * a.abs().max(b.abs()).max(1e-300) || (a - b).abs() < 1e-300
}

fn assert_close(what: &str, a: f64, b: f64, rel: f64) {
    assert!(close(a, b, rel), "{what}: Rust {a} against JavaScript {b}");
}

fn assert_layers(what: &str, got: &[Film], want: &[Film], rel: f64) {
    assert_eq!(got.len(), want.len(), "{what}: {got:?} against {want:?}");
    for (g, w) in got.iter().zip(want) {
        assert_eq!(g.material, w.material, "{what}");
        assert_close(what, g.thickness, w.thickness, rel);
    }
}

#[test]
fn the_grid_the_merit_and_the_refinement_agree_with_the_javascript() {
    for case in data()["cases"].as_array().expect("cases") {
        let name = case["name"].as_str().expect("name");
        let (spec, probe) = spec_of(case);
        let ev = Evaluator::new(spec.clone());
        assert_close(
            &format!("{name} lam_ref"),
            spec.lam_ref,
            case["lamRef"].as_f64().unwrap(),
            1e-12,
        );
        assert_close(
            &format!("{name} lam_min"),
            spec.lam_min,
            case["lamMin"].as_f64().unwrap(),
            1e-12,
        );
        assert_close(
            &format!("{name} lam_max"),
            spec.lam_max,
            case["lamMax"].as_f64().unwrap(),
            1e-12,
        );
        assert_eq!(
            spec.lambdas.len() as u64,
            case["lambdaCount"].as_u64().unwrap(),
            "{name}"
        );
        assert_eq!(spec.incident, case["incident"].as_str().unwrap());
        assert_close(
            &format!("{name} mf"),
            ev.mf(&probe),
            case["mf"].as_f64().unwrap(),
            1e-9,
        );
        let grad = ev.grad(&probe);
        for (k, want) in case["grad"].as_array().unwrap().iter().enumerate() {
            assert_close(
                &format!("{name} grad {k}"),
                grad[k],
                want.as_f64().unwrap(),
                1e-5,
            );
        }
        let refined = ev.refine(&probe);
        let want = &case["refined"];
        assert_close(
            &format!("{name} refined mf"),
            refined.mf,
            want["mf"].as_f64().unwrap(),
            1e-4,
        );
        assert_layers(
            &format!("{name} refined"),
            &refined.layers,
            &films(&want["layers"]),
            1e-3,
        );
    }
}

#[test]
fn the_points_and_the_comb_agree_with_the_javascript() {
    for case in data()["cases"].as_array().expect("cases") {
        let name = case["name"].as_str().unwrap();
        let (spec, _) = spec_of(case);
        let want = &case["points"];
        let (points, all) = target_points(&spec);
        assert_eq!(
            points.len() as u64,
            want["count"].as_u64().unwrap(),
            "{name} points"
        );
        assert_eq!(all, want["allPassStop"].as_bool().unwrap(), "{name}");
        assert_eq!(
            pass_indices(&points).len() as u64,
            want["pass"].as_u64().unwrap(),
            "{name}"
        );
        assert_eq!(
            pass_runs(&points, all) as u64,
            want["passRuns"].as_u64().unwrap(),
            "{name}"
        );
        let sum: f64 = points.iter().map(|p| p.weight).sum();
        assert_close(
            &format!("{name} weight"),
            sum,
            want["sumWeight"].as_f64().unwrap(),
            1e-12,
        );
        for (p, w) in points.iter().zip(want["first"].as_array().unwrap()) {
            assert_close(
                &format!("{name} lam"),
                p.lam,
                w["lam"].as_f64().unwrap(),
                1e-12,
            );
            assert_close(
                &format!("{name} n0"),
                p.n0,
                w["n0"].as_f64().unwrap(),
                1e-12,
            );
            let kind = match w["kind"].as_str().unwrap() {
                "pass" => PointKind::Pass,
                "stop" => PointKind::Stop,
                _ => PointKind::Neither,
            };
            assert_eq!(p.kind, kind, "{name} kind");
        }
        let applies = comb::comb_applies(&spec);
        assert_eq!(
            applies.on,
            want["comb"]["on"].as_bool().unwrap(),
            "{name} comb"
        );
        assert_eq!(applies.why, want["comb"]["why"].as_str(), "{name} why");
        if applies.on {
            let seeds = comb::comb_seeds(&spec, &applies.points, applies.pass_runs);
            assert_eq!(
                seeds.len() as u64,
                want["seedCount"].as_u64().unwrap(),
                "{name} seeds"
            );
            for (s, w) in seeds.iter().zip(want["seeds"].as_array().unwrap()) {
                assert_eq!(
                    (s.cavity.as_str(), s.reflector.as_str()),
                    (
                        w["cavity"].as_str().unwrap(),
                        w["reflector"].as_str().unwrap()
                    )
                );
                assert_eq!(
                    (s.count as u64, s.ends),
                    (w["count"].as_u64().unwrap(), w["ends"].as_bool().unwrap())
                );
                assert_close(
                    &format!("{name} reflector"),
                    s.reflector_nm,
                    w["reflectorNm"].as_f64().unwrap(),
                    1e-12,
                );
                assert_close(&format!("{name} dc"), s.dc, w["dc"].as_f64().unwrap(), 1e-9);
                assert_eq!(
                    comb::build_seed(s).len() as u64,
                    w["built"].as_u64().unwrap()
                );
            }
        }
    }
}

#[test]
fn the_forced_steps_and_their_minima_agree_with_the_javascript() {
    for case in data()["cases"].as_array().expect("cases") {
        let name = case["name"].as_str().unwrap();
        let (spec, probe) = spec_of(case);
        let ev = Evaluator::new(spec.clone());
        let steps = forced_steps(&probe, &spec.pool, true);
        let want = case["steps"].as_array().unwrap();
        assert_eq!(steps.len(), want.len(), "{name} steps");
        for (step, w) in steps.iter().zip(want) {
            let s = &w["step"];
            match step {
                Step::Thicken(k) => assert_eq!(*k as i64, s["k"].as_i64().unwrap(), "{name}"),
                Step::Insert { pos, material } => {
                    assert_eq!(*pos as i64, s["pos"].as_i64().unwrap(), "{name}");
                    assert_eq!(material, s["material"].as_str().unwrap(), "{name}");
                }
            }
            let min = next_minimum(&ev, &probe, step, step_start(&ev, &probe, step));
            match (min, w["minimum"].as_object()) {
                (Some(m), Some(o)) => {
                    assert_close(
                        &format!("{name} minimum t"),
                        m.t,
                        o["thickness"].as_f64().unwrap(),
                        1e-9,
                    );
                    assert_close(
                        &format!("{name} minimum mf"),
                        m.mf,
                        o["mf"].as_f64().unwrap(),
                        1e-9,
                    );
                }
                (None, None) => {}
                (got, want) => panic!("{name}: {got:?} against {want:?}"),
            }
        }
    }
}

fn site_matches(site: Site, want: &Value) -> bool {
    match site {
        Site::Gap(pos) => want["gap"].as_u64() == Some(pos as u64),
        Site::Inside { layer, frac } => {
            want["layer"].as_u64() == Some(layer as u64)
                && close(frac, want["frac"].as_f64().unwrap(), 1e-12)
        }
    }
}

fn assert_needles(what: &str, got: &[Needle], want: &Value) {
    let want = want.as_array().unwrap();
    assert_eq!(got.len(), want.len(), "{what}");
    for (g, w) in got.iter().zip(want) {
        assert!(
            site_matches(g.site, &w["site"]),
            "{what}: {g:?} against {w}"
        );
        assert_eq!(g.material, w["material"].as_str().unwrap(), "{what}");
        assert_close(&format!("{what} P"), g.p, w["p"].as_f64().unwrap(), 1e-6);
    }
}

#[test]
fn the_needle_scan_and_the_best_thickness_agree_with_the_javascript() {
    for case in data()["cases"].as_array().expect("cases") {
        let name = case["name"].as_str().unwrap();
        let (spec, probe) = spec_of(case);
        let ev = Evaluator::new(spec.clone());
        let all = scan_window(&ev, &probe, Window::whole(&probe, 12));
        assert_needles(&format!("{name} scan"), &all, &case["scan"]["all"]);
        let minima = scan_window(
            &ev,
            &probe,
            Window {
                minima: true,
                ..Window::whole(&probe, 12)
            },
        );
        assert_needles(&format!("{name} minima"), &minima, &case["scan"]["minima"]);
        let first = minima.first().or(all.first()).expect("a candidate");
        let inserted = insert_optimal(&ev, &probe, first, ev.mf(&probe)).expect("a needle");
        assert_layers(
            &format!("{name} inserted"),
            &inserted,
            &films(&case["scan"]["inserted"]),
            1e-6,
        );
    }
}

#[test]
fn the_moves_a_seeded_stream_draws_agree_with_the_javascript() {
    for case in data()["cases"].as_array().expect("cases") {
        let Some(want) = case.get("moves") else {
            continue;
        };
        let name = case["name"].as_str().unwrap();
        let (spec, layers) = spec_of(case);
        let ev = Evaluator::new(spec.clone());
        let (points, _) = target_points(&spec);
        let pass = pass_indices(&points);
        let bound = floor_held(&ev, &layers);
        let thick = drop_layers(&spec, &layers, &points, &pass);
        let list = |key: &str| -> Vec<usize> {
            want[key]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_u64().unwrap() as usize)
                .collect()
        };
        assert_eq!(bound, list("bound"), "{name} bound");
        assert_eq!(thick, list("thick"), "{name} thick");
        assert_eq!(pass, list("passIndices"), "{name} pass");
        let weights = [1.0; 5];
        let repair = [1.0; 3];
        let ctx = DrawContext {
            spec: &spec,
            layers: &layers,
            bound: &bound,
            thick: &thick,
            points: &points,
            pass: &pass,
            destroy_weights: &weights,
            repair_weights: &repair,
            ok_repair: [true, spec.floor > 0.0, true],
        };
        let mut rng = Rng::new(want["seed"].as_u64().unwrap() as u32);
        for (i, w) in want["moves"].as_array().unwrap().iter().enumerate() {
            let drawn = draw_move(&mut rng, &ctx);
            if w.is_null() {
                assert!(drawn.is_none(), "{name} move {i}");
                continue;
            }
            let m = drawn.unwrap_or_else(|| panic!("{name} move {i}: none drawn"));
            let wm = &w["move"];
            let point = wm["point"].as_i64().unwrap();
            let got = (m.destroy, m.repair, m.w, m.k0, m.mat, m.count, m.layer);
            let exp = ["destroy", "repair", "w", "k0", "mat", "count", "layer"]
                .map(|k| wm[k].as_u64().unwrap() as usize);
            assert_eq!(
                [got.0, got.1, got.2, got.3, got.4, got.5, got.6],
                exp,
                "{name} move {i}"
            );
            assert_eq!(
                m.point.map_or(-1, |p| p as i64),
                point,
                "{name} move {i} point"
            );
            assert_close("spacer", m.spacer, wm["spacer"].as_f64().unwrap(), 1e-15);
            let d = destroy(&spec, &layers, &m, &bound, &points);
            assert_layers(
                &format!("{name} destroyed {i}"),
                &d.layers,
                &films(&w["destroyed"]["layers"]),
                1e-12,
            );
            assert_eq!(
                (d.k0 as u64, d.k1 as u64),
                (
                    w["destroyed"]["k0"].as_u64().unwrap(),
                    w["destroyed"]["k1"].as_u64().unwrap()
                ),
                "{name} window {i}"
            );
        }
        assert_close(
            &format!("{name} next draw"),
            rng.uniform(),
            want["next"].as_f64().unwrap(),
            1e-15,
        );
    }
}

#[test]
fn a_whole_short_run_ends_in_the_class_the_javascript_run_ends_in() {
    let data = data();
    for run in data["runs"].as_array().expect("runs") {
        let name = run["name"].as_str().unwrap();
        let rows = rows_of(run["rows"].as_str().unwrap());
        let layers = films(&run["layers"]);
        let design = design_of(&layers, &rows);
        let rows = Operand::rows_of(&design);
        let mut method = DeepMethod::DEFAULT;
        method.search = SearchOpts {
            rounds: 3,
            children: 4,
            ..SearchOpts::DEFAULT
        };
        let settings = DeepSettings {
            d_min_nm: run["dMin"].as_f64().unwrap(),
            max_layers: run["maxLayers"].as_u64().unwrap() as usize,
            seed: 7,
            threads: 1,
            method,
            ..DeepSettings::default()
        };
        let out =
            run_deep_synthesis_with(&design, &rows, &pool(), &settings, Stop::never(), &mut Mute)
                .expect("a run");
        let best: Held = out.best.expect("a design within the cap");
        let want_mf = run["mf"].as_f64().unwrap();
        println!(
            "{name}: Rust {} ({} layers), JavaScript {want_mf} ({} layers)",
            best.mf,
            best.layers.len(),
            run["count"]
        );
        assert!(best.layers.len() <= settings.max_layers, "{name}");
        // These short runs are deterministic in both programs and end on the same design, to the
        // digits the two engines agree on; a longer run is chaotic and would be compared in classes.
        assert_close(&format!("{name} merit"), best.mf, want_mf, 1e-6);
        assert_eq!(
            best.layers.len() as u64,
            run["count"].as_u64().unwrap(),
            "{name}"
        );
        let kind = match run["start"]["kind"].as_str().unwrap() {
            "refined" => StartKind::Refined,
            "combGe" => StartKind::CombGe,
            _ => StartKind::Ge,
        };
        assert_eq!(out.start.expect("a start").kind, kind, "{name}");
    }
}
