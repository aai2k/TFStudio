//! The Monte Carlo window's analyses: a run of random errors on a design, how far it has got, a
//! request to end it, and the curve of one trial from its record (`tf_montecarlo`).
//!
//! A run lasts as long as its trials take, so it is known by an id the window makes up: the run
//! is registered under it while it goes, and `monteCarloProgress` and `monteCarloStop` find it
//! there.

use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use tf_materials::Catalogs;
use tf_montecarlo::{
    Control, MonteCarloError, Request, monte_carlo_trial_view, monte_carlo_view, run_with_control,
    trial_curve,
};

static RUNS: LazyLock<Mutex<HashMap<String, Arc<Control>>>> = LazyLock::new(Mutex::default);

fn runs() -> std::sync::MutexGuard<'static, HashMap<String, Arc<Control>>> {
    RUNS.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn run_id(payload: &Value) -> Option<&str> {
    payload.get("runId").and_then(Value::as_str)
}

fn request_catalogs(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Option<Arc<Catalogs>> {
    // A complete snapshot uses the same material definitions when the run is replayed.
    catalogs.filter(|_| payload["useEmbeddedMaterials"] != true)
}

/// The run `payload` asks for, `{ runId, design, params, options, environments }`, answered with
/// its result when it ends.
pub(super) fn monte_carlo_run(
    payload: Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let request = Request::from_json(&payload, request_catalogs(&payload, catalogs))
        .map_err(|error| error.to_string())?;
    controlled(&payload, |control, progress| {
        run_with_control(request, control, progress)
    })
}

fn controlled(
    payload: &Value,
    evaluate: impl FnOnce(&Control, &mut dyn FnMut(usize, usize)) -> Result<Value, MonteCarloError>,
) -> Result<Value, String> {
    let control = Arc::new(Control::new());
    let id = run_id(payload);
    if let Some(id) = id {
        let mut active = runs();
        if active.contains_key(id) {
            return Err("This Monte Carlo run is already active.".into());
        }
        active.insert(id.to_string(), control.clone());
    }
    let result = evaluate(&control, &mut |_done, _total| {
        #[cfg(target_arch = "wasm32")]
        if crate::browser::report(progress_frame(&control, "i", _done, _total)) {
            control.stop();
        }
    })
    .map_err(|e| e.to_string());
    if let Some(id) = id {
        runs().remove(id);
    }
    result
}

pub(crate) fn progress_frame(control: &Control, counter: &str, done: usize, total: usize) -> Value {
    let mut frame = json!({ (counter): done, "total": total });
    if let Some((stage, stage_done)) = control.view_progress() {
        frame["stage"] = json!(stage);
        frame["stageDone"] = json!(stage_done);
    }
    frame
}

/// How far run `payload.runId` has got, with stage counts for a delay view.
pub(super) fn progress(payload: &Value) -> Value {
    let Some(control) = run_id(payload).and_then(|id| runs().get(id).cloned()) else {
        return Value::Null;
    };
    let (done, total) = control.progress();
    progress_frame(&control, "i", done, total)
}

/// Asks run `payload.runId` to end after the chunk of trials under way; whether it was going.
pub(super) fn stop(payload: &Value) -> Value {
    let control = run_id(payload).and_then(|id| runs().get(id).cloned());
    if let Some(control) = &control {
        control.stop();
    }
    Value::Bool(control.is_some())
}

/// The curve of the trial a record holds beside the design's own, `{ lambda, values, design }`.
pub(super) fn trial(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    trial_curve(payload, request_catalogs(payload, catalogs)).map_err(|error| error.to_string())
}

/// Spread of one view over the trials already recorded by the run.
pub(super) fn view(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    controlled(payload, |control, progress| {
        monte_carlo_view(
            payload,
            request_catalogs(payload, catalogs),
            control,
            progress,
        )
    })
}

/// The nominal and one recorded trial in a selected view.
pub(super) fn trial_view(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    monte_carlo_trial_view(payload, request_catalogs(payload, catalogs))
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use crate::analysis::evaluate;
    use serde_json::json;
    use std::sync::Arc;
    use tf_materials::{Catalog, Catalogs};

    fn payload(id: &str, trials: u32) -> serde_json::Value {
        json!({
            "runId": id,
            "design": {
                "name": "AR", "substrate": { "material": "builtin:BK7", "thickness": 1 },
                "frontLayers": [
                    { "id": "a", "material": "builtin:MgF2", "thickness": 100.0 },
                    { "id": "b", "material": "builtin:TiO2", "thickness": 60.0 },
                ],
                "backLayers": [],
            },
            "params": { "lambdaStart": 400, "lambdaEnd": 700, "lambdaStep": 100, "theta": 0, "polarization": "avg" },
            "options": { "char": "R", "evalMode": "front", "nTrials": trials, "seed": 7, "rmsRelPct": 2, "recordTrials": true },
            "environments": null,
        })
    }

    #[test]
    fn a_run_answers_its_curves_and_its_trials_and_leaves_no_run_behind() {
        let result = evaluate("monteCarloRun", payload("test-run", 20), None).unwrap();
        assert_eq!(result["nTrials"], 20);
        assert_eq!(result["seed"], 7);
        assert_eq!(result["lambda"].as_array().unwrap().len(), 4);
        assert_eq!(result["trials"].as_array().unwrap().len(), 20);
        assert_eq!(result["spec"], serde_json::Value::Null);
        assert_eq!(
            evaluate("monteCarloProgress", json!({ "runId": "test-run" }), None).unwrap(),
            serde_json::Value::Null
        );
        assert_eq!(
            evaluate("monteCarloStop", json!({ "runId": "test-run" }), None).unwrap(),
            false
        );
    }

    #[test]
    fn the_curve_of_a_trial_is_the_curve_of_the_design_with_its_errors() {
        let run = evaluate("monteCarloRun", payload("test-curve", 3), None).unwrap();
        let record = run["trials"][1].clone();
        let mut request = payload("x", 1);
        request["options"] = json!({ "char": "R", "evalMode": "front" });
        request["record"] = record;
        request["environment"] = serde_json::Value::Null;
        let curve = evaluate("trialCurve", request, None).unwrap();
        assert_eq!(curve["values"].as_array().unwrap().len(), 4);
        assert_ne!(curve["values"], curve["design"]);
        assert_eq!(curve["design"], run["theory"]);
    }

    #[test]
    fn both_view_routes_read_the_frozen_run_and_its_records() {
        let mut request = payload("new-views", 1);
        request["options"]["samplesOnly"] = json!(true);
        request["options"]["retainAllSides"] = json!(true);
        let run = evaluate("monteCarloRun", request.clone(), None).unwrap();
        request["view"] = json!({
            "kind": "field", "side": "front", "theta": 0.0, "polarization": "s",
            "wavelengthNm": 632.8, "quantity": "fractionSquared", "component": "total", "xUnit": "nm"
        });
        request["records"] = run["trials"].clone();
        request["record"] = run["trials"][0].clone();
        let stats = evaluate("monteCarloView", request.clone(), None).unwrap();
        let trial = evaluate("monteCarloTrialView", request, None).unwrap();
        assert_eq!(stats["x"], trial["x"]);
        assert_eq!(stats["theory"], trial["theory"]);
        assert_eq!(stats["mean"], trial["values"]);
        assert_eq!(stats["layerBounds"], json!([0.0, 100.0, 160.0]));
    }

    #[test]
    fn a_replayed_trial_uses_its_saved_material_after_the_catalog_changes() {
        let mut request = payload("material-snapshot", 1);
        request["useEmbeddedMaterials"] = json!(true);
        request["design"]["frontLayers"][0]["material"] = json!("user_glass:Film");
        request["design"]["materials"] = json!({
            "user_glass:Film": { "id": "Film", "catalogUid": "catalog", "formulaNum": 102, "coefficients": [1.4] },
        });
        let run = evaluate("monteCarloRun", request.clone(), None).unwrap();
        request["record"] = run["trials"][0].clone();

        let mut catalogs = Catalogs::new();
        catalogs.insert(
            Catalog::from_value(json!({
                "id": "user_glass", "source": "user", "uid": "catalog",
                "materials": { "Film": { "id": "Film", "formulaNum": 102, "coefficients": [2.4] } },
            }))
            .unwrap(),
        );
        let catalogs = Some(Arc::new(catalogs));
        let replay = evaluate("trialCurve", request.clone(), catalogs.clone()).unwrap();
        assert_eq!(replay["design"], run["theory"]);
        let mean = run["mean"].as_array().unwrap();
        for (value, wanted) in replay["values"].as_array().unwrap().iter().zip(mean) {
            assert!((value.as_f64().unwrap() - wanted.as_f64().unwrap()).abs() < 1e-12);
        }
        request["useEmbeddedMaterials"] = json!(false);
        let live_catalog = evaluate("trialCurve", request, catalogs).unwrap();
        assert_ne!(live_catalog["design"], run["theory"]);
    }
}
