use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{Value, json};
use tf_design::{freeze_materials, saved_trial_design};
use tf_materials::Catalogs;
use tf_montecarlo::{
    Control, Request, monte_carlo_trial_view, monte_carlo_view, run_with_progress,
};

use super::super::environments::{entries, select};
use super::{
    CallResult, bad_value, check_options, environments, error, parse_design, settings, threads,
};

pub(super) const SAMPLE: &str = "sampleMonteCarlo";
pub(super) const VIEW: &str = "monteCarloView";
const TRIAL_DESIGN: &str = "monteCarloTrialDesign";
// Recorded runs keep every layer error in memory. Use the same trial limit as the window.
const MAX_RECORDED_TRIALS: usize = 100_000;
const SAMPLE_OPTIONS: &[&str] = &[
    "runs",
    "seed",
    "thicknessRelPct",
    "thicknessAbsNm",
    "indexRe",
    "indexIm",
    "distribution",
    "perMaterialErrors",
    "keepOpticalThickness",
    "corridorSigma",
    "threads",
];

pub(super) fn sample(
    args: &[Value],
    catalogs: &Arc<Catalogs>,
    stop: &AtomicBool,
    mut emit: impl FnMut(&str, Value),
) -> CallResult {
    let raw = args
        .first()
        .ok_or_else(|| error(format!("{SAMPLE}: a design is required")))?;
    let given = args.get(1).unwrap_or(&Value::Null);
    check_options(SAMPLE, given, SAMPLE_OPTIONS)?;

    let mut design = parse_design(raw, catalogs)?;
    if design.front_layers.is_empty() && design.back_layers.is_empty() {
        return Err(error(format!(
            "{SAMPLE}: the design has no layers to perturb"
        )));
    }
    let (params, mut options) = settings(SAMPLE, given, &design)?;
    if options.trials > MAX_RECORDED_TRIALS {
        return Err(bad_value(
            SAMPLE,
            "runs",
            "a whole number from 1 to 100000",
            &given["runs"],
        ));
    }
    freeze_materials(&mut design);
    design.catalogs = None;
    let design_snapshot = serde_json::to_value(&design).map_err(|e| error(e.to_string()))?;
    if let Some(rows) = design_snapshot["qualifiers"].as_array() {
        options.evaluate_spec = !rows.is_empty();
        options.qualifiers.clone_from(rows);
    }
    let mut snapshot = json!({
        "design": design_snapshot,
        "options": {
            "samplesOnly": true,
            "retainAllSides": true,
            "rmsReN": options.rms_re_n,
            "rmsImN": options.rms_im_n,
        },
    });
    if let Some(threads) = options.threads {
        snapshot["options"]["threads"] = json!(threads);
    }
    let mut request = Request {
        design,
        params,
        options,
        environments: None,
    };
    request.environments = environments::prepare(
        SAMPLE,
        &snapshot["design"],
        &request,
        None,
        &Arc::new(Catalogs::new()),
    )?;
    let flags = (
        request.options.per_material_errors,
        request.options.keep_optical_thickness,
    );
    let mut result = run_with_progress(request, stop, |trial, total| {
        emit("onProgress", json!([{"trial": trial, "total": total}]));
    })
    .map_err(|failure| error(failure.to_string()))?;
    result["settings"]["perMaterialErrors"] = json!(flags.0);
    result["settings"]["keepOpticalThickness"] = json!(flags.1);
    Ok(json!({
        "nTrials": result["nTrials"].take(),
        "seed": result["seed"].take(),
        "settings": result["settings"].take(),
        "spec": result["spec"].take(),
        "trials": result["trials"].take(),
        "snapshot": snapshot,
    }))
}

fn recorded_run<'a>(run: &'a Value, call: &str) -> Result<(&'a Value, &'a [Value]), Value> {
    let snapshot = &run["snapshot"];
    let bad_run = || error(format!("{call}: give a recorded run from {SAMPLE}"));
    let records = run["trials"].as_array()
        .filter(|records| !records.is_empty() && run["nTrials"].as_u64() == Some(records.len() as u64))
        .ok_or_else(bad_run)?;
    let flags = &snapshot["options"];
    if !snapshot["design"].is_object() || flags["samplesOnly"] != true || flags["retainAllSides"] != true {
        return Err(bad_run());
    }
    Ok((snapshot, records))
}

fn recorded_trial<'a>(
    records: &'a [Value],
    number: &Value,
    call: &str,
) -> Result<&'a Value, Value> {
    let max = records.len() as f64;
    number
        .as_f64()
        .filter(|&n| n.fract() == 0.0 && (1.0..=max).contains(&n))
        .map(|n| &records[n as usize - 1])
        .ok_or_else(|| {
            bad_value(
                call,
                "trial",
                &format!("a whole number from 1 to {}", records.len()),
                number,
            )
        })
}

// Environment definitions and their materials are part of the frozen design. The same
// materialization used to score specifications supplies a view's nominal coating and factors.
fn replay_environment(raw: &Value, selector: Option<&Value>) -> CallResult {
    let Some(selector) = selector.filter(|value| !value.is_null()) else {
        return Ok(Value::Null);
    };
    let (number, env) = select(entries(raw), selector, VIEW, "environment")?;
    if number == 1 {
        return Ok(Value::Null);
    }
    let catalogs = Arc::new(Catalogs::new());
    let design = parse_design(raw, &catalogs)?;
    let seen = environments::design_seen_in(VIEW, raw, &design, env, &catalogs)?;
    Ok(json!({
        "id": env["id"], "number": number, "name": env["name"], "design": seen.design,
        "frontFactors": seen.front_factors, "backFactors": seen.back_factors,
    }))
}

pub(crate) fn recorded_view(
    run: &Value,
    view: &Value,
    options: &Value,
    stop: &AtomicBool,
    mut emit: impl FnMut(&str, Value),
) -> CallResult {
    let (snapshot, records) = recorded_run(run, VIEW)?;
    check_options(VIEW, options, &["env", "trial", "threads"])?;
    let mut payload = json!({
        "design": snapshot["design"],
        "options": snapshot["options"],
        "environment": replay_environment(&snapshot["design"], options.get("env"))?,
        "view": view,
    });
    if let Some(limit) = options.get("threads") {
        payload["options"]["threads"] = json!(threads(VIEW, limit)?);
    }
    if stop.load(Ordering::Relaxed) {
        return Ok(Value::Null);
    }
    if let Some(trial) = options.get("trial").filter(|value| !value.is_null()) {
        payload["record"] = recorded_trial(records, trial, VIEW)?.clone();
        let result =
            monte_carlo_trial_view(&payload, None).map_err(|failure| error(failure.to_string()))?;
        emit("onProgress", json!([{"trial": 1, "total": 1}]));
        return Ok(if stop.load(Ordering::Relaxed) {
            Value::Null
        } else {
            result
        });
    }
    payload["records"] = json!(records);
    let control = Control::new();
    monte_carlo_view(&payload, None, &control, |trial, total| {
        let progress = crate::analysis::monte_carlo_progress(&control, "trial", trial, total);
        emit("onProgress", json!([progress]));
        if stop.load(Ordering::Relaxed) {
            control.stop();
        }
    })
    .map_err(|failure| error(failure.to_string()))
}

pub(crate) fn recorded_trial_design(run: &Value, number: &Value, name: &Value) -> CallResult {
    let (snapshot, records) = recorded_run(run, TRIAL_DESIGN)?;
    let record = recorded_trial(records, number, TRIAL_DESIGN)?;
    let design = parse_design(&snapshot["design"], &Arc::new(Catalogs::new()))?;
    let name = match name {
        Value::Null => format!(
            "{} (Trial {})",
            design.name.as_deref().unwrap_or("Design"),
            record["i"]
        ),
        name => name
            .as_str()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .ok_or_else(|| bad_value(TRIAL_DESIGN, "name", "a nonempty string", name))?
            .to_owned(),
    };
    let copy = saved_trial_design(design, record, &name, "trial offset")
        .map_err(|failure| error(failure.to_string()))?;
    serde_json::to_value(copy).map_err(|failure| error(failure.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::automation::{call, run_job};
    use tf_materials::Catalog;
    use tf_optics::{EvalMode, cone::spectrum_in_cone};

    fn design() -> Value {
        json!({
            "id": "test",
            "name": "Mirror",
            "surfaceMode": "front_only",
            "frontLayers": [{"id": "front", "material": "user_films:Hi", "thickness": 70}],
            "backLayers": [{"id": "back", "material": "SiO2", "thickness": 100}],
            "substrate": {"material": "BK7"},
            "meritOperands": [{"kind": "R_AT", "target": 0.3}],
            "measuredCurves": [{"id": "curve", "name": "Measured R", "data": [[500, 0.02]]}],
            "environments": [
                {"id": "base"},
                {"id": "thick", "name": "Thick", "enabled": false, "thicknessFactors": {"SiO2": 1.5}},
            ],
        })
    }

    fn catalog(index: f64) -> Arc<Catalogs> {
        let mut catalogs = Catalogs::new();
        catalogs.insert(
            Catalog::from_value(json!({
                "id": "user_films",
                "source": "user",
                "uid": "the-same-catalog",
                "materials": {
                    "Hi": {"id": "Hi", "name": "Hi", "formulaNum": 102, "coefficients": [index]},
                },
            }))
            .unwrap(),
        );
        Arc::new(catalogs)
    }

    fn sampled(raw: &Value) -> Value {
        run_job(
            SAMPLE,
            &[
                raw.clone(),
                json!({"runs": 3, "seed": 17, "thicknessAbsNm": 1, "indexRe": 0.01}),
            ],
            &catalog(2.2),
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap()
    }

    fn spectrum(side: &str) -> Value {
        json!({
            "kind": "spectrum", "side": side, "theta": 15, "polarization": "p",
            "char": "R", "lambdaStart": 550, "lambdaEnd": 552, "lambdaStep": 1,
        })
    }

    fn replay(run: &Value, view: Value, options: Value) -> Value {
        run_job(
            VIEW,
            &[run.clone(), view, options],
            &catalog(1.7),
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap()
    }

    #[test]
    fn a_run_can_be_replayed_on_either_side_and_in_an_off_environment() {
        let run = sampled(&design());
        assert_eq!(run["nTrials"], 3);
        assert_eq!(run["seed"], 17);
        assert_eq!(run["trials"][0]["dThkB"].as_array().unwrap().len(), 1);
        assert_ne!(run["trials"][0]["dThkB"][0], 0);
        assert_eq!(
            run["snapshot"]["design"]["materials"]["user_films:Hi"]["frozen"],
            true
        );
        let base = replay(&run, spectrum("back"), json!({}));
        assert_eq!(base, replay(&run, spectrum("back"), json!({"trial": null})));
        let thick = replay(&run, spectrum("back"), json!({"env": "thick"}));
        assert_eq!(thick, replay(&run, spectrum("back"), json!({"env": 2})));
        assert_ne!(base["theory"], thick["theory"]);
        assert_eq!(thick["validCounts"], json!([3, 3, 3]));
        let values = (1..=3)
            .map(|trial| replay(&run, spectrum("back"), json!({"env": 2, "trial": trial})))
            .collect::<Vec<_>>();
        for i in 0..3 {
            let mean = values
                .iter()
                .map(|one| one["values"][i].as_f64().unwrap())
                .sum::<f64>()
                / 3.0;
            assert!((thick["mean"][i].as_f64().unwrap() - mean).abs() < 1e-12);
        }
        let field = replay(
            &run,
            json!({
                "kind": "field", "side": "back", "theta": 0, "polarization": "avg",
                "wavelengthNm": 550, "quantity": "amplitude", "component": "total", "xUnit": "nm",
            }),
            json!({"env": 2}),
        );
        assert_eq!(field["layerBounds"], json!([0.0, 150.0]));
    }

    #[test]
    fn a_missing_material_in_an_off_environment_does_not_block_base_sampling() {
        let mut input = design();
        input["environments"][1]["substrate"] = json!({"material": "user_missing:Glass"});
        let run = sampled(&input);
        assert_eq!(replay(&run, spectrum("front"), json!({}))["validCounts"], json!([3, 3, 3]));
        assert!(run_job(
            VIEW,
            &[run, spectrum("front"), json!({"env": "thick"})],
            &catalog(2.2),
            &AtomicBool::new(false),
            |_, _| {},
        ).is_err());
    }

    #[test]
    fn recorded_sampling_refuses_trial_counts_above_the_window_limit() {
        let refused = run_job(
            SAMPLE,
            &[design(), json!({"runs": MAX_RECORDED_TRIALS + 1})],
            &catalog(2.2),
            &AtomicBool::new(false),
            |_, _| {},
        ).unwrap_err();
        assert_eq!(refused["fields"]["option"], "runs");
    }

    #[test]
    fn recorded_worker_limits_carry_into_views_without_changing_results() {
        let input = design();
        let make_run = |limit: Value| {
            run_job(
                SAMPLE,
                &[
                    input.clone(),
                    json!({"runs": 20, "seed": 17, "threads": limit}),
                ],
                &catalog(2.2),
                &AtomicBool::new(false),
                |_, _| {},
            )
        };
        let automatic = make_run(Value::Null).unwrap();
        let serial = make_run(json!(1)).unwrap();
        assert_eq!(serial["settings"]["threads"], 1);
        assert_eq!(serial["snapshot"]["options"]["threads"], 1);
        assert_eq!(serial["trials"], automatic["trials"]);
        assert_eq!(serial["spec"], automatic["spec"]);
        let view = json!({
            "kind": "delay", "side": "front", "theta": 15, "polarization": "p",
            "response": "T", "quantity": "gd", "lambdaStart": 550, "lambdaEnd": 552,
        });
        let expected = replay(&automatic, view.clone(), json!({}));
        assert_eq!(replay(&serial, view.clone(), json!({})), expected);
        assert_eq!(replay(&serial, view, json!({"threads": 2})), expected);
        assert_eq!(
            make_run(json!(0)).unwrap_err()["fields"]["option"],
            "threads"
        );
    }

    #[test]
    fn delay_progress_reports_each_stage_and_keeps_the_overall_trial_count() {
        let run = sampled(&design());
        let view = json!({
            "kind": "delay", "side": "front", "theta": 15, "polarization": "p",
            "response": "T", "quantity": "gd", "lambdaStart": 550, "lambdaEnd": 552,
        });
        let mut frames = Vec::new();
        run_job(
            VIEW,
            &[run, view, json!({"threads": 1})],
            &catalog(2.2),
            &AtomicBool::new(false),
            |hook, args| {
                assert_eq!(hook, "onProgress");
                frames.push(args[0].clone());
            },
        )
        .unwrap();
        let frame = |stage: &str, stage_done: usize, trial: usize| {
            json!({"stage": stage, "stageDone": stage_done, "trial": trial, "total": 3})
        };
        assert_eq!(frames.first(), Some(&frame("delayGrid", 0, 0)));
        assert!(frames.contains(&frame("delayGrid", 3, 1)));
        assert!(frames.contains(&frame("delayTrials", 0, 1)));
        assert_eq!(frames.last(), Some(&frame("delayTrials", 3, 3)));
        assert!(frames.iter().all(|frame| frame["total"] == 3));
        let overall = frames.iter().map(|frame| frame["trial"].as_u64().unwrap());
        assert!(overall.is_sorted());
    }

    #[test]
    fn both_recorded_jobs_advertise_progress_and_stop_hooks() {
        for job in [SAMPLE, VIEW] {
            assert_eq!(
                call("runHooks", vec![json!(job)], &catalog(2.2)).unwrap(),
                json!(["signal", "onProgress"]),
            );
        }
    }

    #[test]
    fn a_saved_trial_matches_replay_with_a_changed_live_catalog() {
        let original = design();
        let run = sampled(&original);
        let changed_catalog = catalog(1.7);
        let copy = call(
            TRIAL_DESIGN,
            vec![run.clone(), json!(2), json!("Sample")],
            &changed_catalog,
        )
        .unwrap();
        assert_eq!(copy["name"], "Sample");
        assert_ne!(copy["id"], original["id"]);
        assert_eq!(copy["meritOperands"], original["meritOperands"]);
        assert_eq!(copy["measuredCurves"], original["measuredCurves"]);
        let target = std::env::temp_dir().join(format!(
            "tfstudio-api-trial-{}.tfs",
            copy["id"].as_str().unwrap()
        ));
        let path = json!(target.to_str().unwrap());
        call("saveDesign", vec![copy, path.clone()], &changed_catalog).unwrap();
        let reopened = call("openDesign", vec![path], &changed_catalog);
        std::fs::remove_file(target).unwrap();
        let reopened = parse_design(&reopened.unwrap(), &changed_catalog).unwrap();
        let record = replay(&run, spectrum("front"), json!({"trial": 2}));
        let spectrum =
            spectrum_in_cone(&reopened, &[550.0, 551.0, 552.0], 15.0, EvalMode::Front).unwrap();
        for (calculated, expected) in spectrum
            .p
            .reflectance
            .iter()
            .zip(record["values"].as_array().unwrap())
        {
            assert!((100.0 * calculated - expected.as_f64().unwrap()).abs() < 1e-10);
        }
    }

    #[test]
    fn stopped_and_invalid_replay_requests_do_not_return_a_complete_view() {
        let run = sampled(&design());
        let stop = AtomicBool::new(false);
        let result = run_job(
            VIEW,
            &[run.clone(), spectrum("front"), json!({})],
            &catalog(1.7),
            &stop,
            |_, progress| {
                if progress[0]["trial"] == 0 {
                    stop.store(true, Ordering::Relaxed);
                }
            },
        )
        .unwrap();
        assert!(result.is_null());
        let refused = run_job(
            VIEW,
            &[run.clone(), spectrum("front"), json!({"trial": 4})],
            &catalog(1.7),
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap_err();
        assert_eq!(refused["code"], "badValue");
        let legacy = json!({"trials": run["trials"], "nTrials": run["nTrials"]});
        assert!(call(TRIAL_DESIGN, vec![legacy, json!(1)], &catalog(1.7)).is_err());
    }
}
