//! The Filter Design wizard's analyses (`tf_filter`): the setup of its first four steps, a
//! prototype row, the curve of any step, the finished filter, and the integer search of step 5.
//!
//! Every request carries `design`, a design that holds the four materials of the wizard (its
//! layers name them, so that the materials travel with it), and `params`, the wizard's
//! parameters. A search lasts as long as its restarts take, so it is known by an id the window
//! makes up: it is registered under it while it goes, with the candidates it has found so far, and
//! `filterSearchProgress` and `filterSearchStop` find it there.

use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use tf_design::Design;
use tf_filter::{
    ArMode, Params, Plot, Search, View, build, candidate_json, curve, prototype_candidate, search,
    setup,
};
use tf_materials::Catalogs;

/// A search that is going: whether it was asked to end, and the list it has found so far.
#[derive(Default)]
struct Run {
    stop: AtomicBool,
    found: Mutex<Found>,
}

#[derive(Default)]
struct Found {
    iteration: usize,
    candidates: Vec<Value>,
}

static RUNS: LazyLock<Mutex<HashMap<String, Arc<Run>>>> = LazyLock::new(Mutex::default);

fn runs() -> std::sync::MutexGuard<'static, HashMap<String, Arc<Run>>> {
    RUNS.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn run_id(payload: &Value) -> Option<&str> {
    payload.get("runId").and_then(Value::as_str)
}

fn design_of(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Design, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    Ok(design)
}

fn params_of(payload: &Value) -> Result<Params, String> {
    let raw = payload.get("params").ok_or("The payload has no params.")?;
    Params::from_json(raw).map_err(|e| e.to_string())
}

fn integers(payload: &Value, key: &str) -> Vec<i64> {
    payload
        .get(key)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_f64)
                .map(|x| x as i64)
                .collect()
        })
        .unwrap_or_default()
}

fn count(payload: &Value, key: &str) -> Option<f64> {
    payload.get(key).and_then(Value::as_f64)
}

/// The setup of the first four steps for `payload.params`, with `payload.cavities` fixed by the
/// user or, when it is missing, the recommended count.
pub(super) fn filter_setup(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let design = design_of(payload, catalogs)?;
    setup(&design, &params_of(payload)?, count(payload, "cavities")).map_err(|e| e.to_string())
}

/// The step-4 prototype of `payload.cavities` cavities, outer mirrors `payload.mirror`, spacer
/// order `payload.spacer`, as a selectable candidate.
pub(super) fn filter_prototype(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let design = design_of(payload, catalogs)?;
    let cavities = count(payload, "cavities").unwrap_or(1.0).max(1.0) as usize;
    prototype_candidate(
        &design,
        &params_of(payload)?,
        cavities,
        count(payload, "mirror").unwrap_or(8.0),
        count(payload, "spacer").unwrap_or(1.0),
    )
    .map_err(|e| e.to_string())
}

/// The curve of `payload.view` drawn as `payload.plot` says.
pub(super) fn filter_curve(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let design = design_of(payload, catalogs)?;
    let view = View::from_json(payload.get("view").ok_or("The payload has no view.")?)
        .map_err(|e| e.to_string())?;
    let plot = Plot::from_json(payload.get("plot").unwrap_or(&Value::Null));
    curve(&design, &params_of(payload)?, &view, &plot).map_err(|e| e.to_string())
}

/// The finished filter of the structure `payload.mirrors` and `payload.spacers`, with the coat
/// `payload.arMode` names.
pub(super) fn filter_build(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let design = design_of(payload, catalogs)?;
    let ar = ArMode::parse(
        payload
            .get("arMode")
            .and_then(Value::as_str)
            .unwrap_or("vcoat"),
    );
    build(
        &design,
        &params_of(payload)?,
        &integers(payload, "mirrors"),
        &integers(payload, "spacers"),
        ar,
    )
    .map_err(|e| e.to_string())
}

/// The integer search `payload.search` asks for, answered with `{ candidates, iteration }` when it
/// ends or is stopped.
pub(super) fn filter_search_run(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let design = design_of(payload, catalogs)?;
    let params = params_of(payload)?;
    let request = Search::from_json(payload.get("search").ok_or("The payload has no search.")?);
    let run = Arc::new(Run::default());
    let id = run_id(payload).map(str::to_string);
    if let Some(id) = &id {
        runs().insert(id.clone(), run.clone());
    }
    let result = search(&design, &params, &request, &run.stop, &mut |found, iteration| {
        let mut slot = run
            .found
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        slot.iteration = iteration;
        slot.candidates = found.iter().map(candidate_json).collect();
        #[cfg(target_arch = "wasm32")]
        if crate::browser::report(json!({ "iteration": iteration, "candidates": slot.candidates })) {
            run.stop.store(true, Ordering::Relaxed);
        }
    });
    if let Some(id) = &id {
        runs().remove(id);
    }
    let candidates = result.map_err(|e| e.to_string())?;
    let iteration = run
        .found
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .iteration;
    Ok(json!({
        "candidates": candidates.iter().map(candidate_json).collect::<Vec<_>>(),
        "iteration": iteration,
    }))
}

/// What search `payload.runId` has found so far, `{ candidates, iteration }`; null for a search
/// that is not going.
pub(super) fn progress(payload: &Value) -> Value {
    let Some(run) = run_id(payload).and_then(|id| runs().get(id).cloned()) else {
        return Value::Null;
    };
    let found = run
        .found
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    json!({ "candidates": found.candidates, "iteration": found.iteration })
}

/// Asks search `payload.runId` to end with what it has; whether it was going.
pub(super) fn stop(payload: &Value) -> Value {
    let run = run_id(payload).and_then(|id| runs().get(id).cloned());
    if let Some(run) = &run {
        run.stop.store(true, Ordering::Relaxed);
    }
    Value::Bool(run.is_some())
}

#[cfg(test)]
mod tests {
    use crate::analysis::evaluate;
    use serde_json::{Value, json};

    fn payload() -> Value {
        json!({
            "design": {
                "name": "filter", "substrate": { "material": "builtin:BK7", "thickness": 1 },
                "frontLayers": [], "backLayers": [],
            },
            "params": {
                "matH": "builtin:Nb2O5", "matL": "builtin:SiO2", "substrateMaterial": "builtin:BK7",
                "incidentMedium": "builtin:Air", "lambda0_nm": 600, "passHalf_nm": 1.5,
                "stopHalf_nm": 4.5, "passLevel": 89.13, "stopLevel": 0.1, "aoi": 0, "pol": "avg",
            },
        })
    }

    fn with(mut base: Value, extra: Value) -> Value {
        for (key, value) in extra.as_object().unwrap() {
            base[key] = value.clone();
        }
        base
    }

    #[test]
    fn the_first_steps_answer_a_setup_a_prototype_and_a_curve() {
        let setup = evaluate("filterSetup", payload(), None).unwrap();
        assert_eq!(setup["lossless"], true);
        assert!(setup["substrateIndex"].as_f64().unwrap() > 1.4);
        assert!(!setup["family"].as_array().unwrap().is_empty());

        let candidate = evaluate(
            "filterPrototype",
            with(
                payload(),
                json!({ "cavities": 3, "mirror": 10, "spacer": 1 }),
            ),
            None,
        )
        .unwrap();
        assert_eq!(candidate["mirrors"].as_array().unwrap().len(), 4);
        assert_eq!(candidate["spacers"], json!([1, 1, 1]));

        let curve = evaluate(
            "filterCurve",
            with(
                payload(),
                json!({ "view": { "kind": "prototype", "cavities": 3, "mirror": 10, "spacer": 1 }, "plot": { "aoi": 0, "pol": "avg" } }),
            ),
            None,
        )
        .unwrap();
        let t = curve["transmittance"].as_array().unwrap();
        assert_eq!(t.len(), curve["x"].as_array().unwrap().len());
        assert!(t.iter().any(|v| v.as_f64().unwrap() > 50.0));
    }

    #[test]
    fn a_structure_is_built_into_a_filter_with_a_coat() {
        let built = evaluate(
            "filterBuild",
            with(
                payload(),
                json!({ "mirrors": [6, 12, 6], "spacers": [1, 1], "arMode": "vcoat" }),
            ),
            None,
        )
        .unwrap();
        assert!(!built["layers"].as_array().unwrap().is_empty());
        assert_eq!(built["arLayers"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn a_search_answers_its_candidates_and_leaves_no_run_behind() {
        let request = with(
            payload(),
            json!({
                "runId": "filter-test",
                "search": { "cavities": 2, "seedMirror": 8, "seedSpacer": 1, "restarts": 0, "rngSeed": 5 },
            }),
        );
        let result = evaluate("filterSearchRun", request, None).unwrap();
        assert!(!result["candidates"].as_array().unwrap().is_empty());
        assert_eq!(
            evaluate("filterSearchProgress", json!({ "runId": "filter-test" }), None).unwrap(),
            Value::Null
        );
        assert_eq!(
            evaluate("filterSearchStop", json!({ "runId": "filter-test" }), None).unwrap(),
            false
        );
    }
}
