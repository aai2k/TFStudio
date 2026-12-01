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
use tf_montecarlo::{Control, Request, run_with_control, trial_curve};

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
    let control = Arc::new(Control::new());
    let id = run_id(&payload).map(str::to_string);
    if let Some(id) = &id {
        runs().insert(id.clone(), control.clone());
    }
    let result = run_with_control(request, &control, |_done, _total| {
        #[cfg(target_arch = "wasm32")]
        if crate::browser::report(json!({ "i": _done, "total": _total })) {
            control.stop();
        }
    })
    .map_err(|e| e.to_string());
    if let Some(id) = &id {
        runs().remove(id);
    }
    result
}

/// How far run `payload.runId` has got, `{ i, total }`; null for a run that is not going.
pub(super) fn progress(payload: &Value) -> Value {
    let Some(control) = run_id(payload).and_then(|id| runs().get(id).cloned()) else {
        return Value::Null;
    };
    let (done, total) = control.progress();
    json!({ "i": done, "total": total })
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
