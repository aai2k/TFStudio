use std::sync::Arc;

use serde_json::Value;
use tf_design::{Design, saved_trial_design};
use tf_materials::Catalogs;

/// Prepare the exact trial copy for the project's normal design save path.
pub(super) fn save(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let mut design =
        Design::from_json(&payload["design"].to_string()).map_err(|error| error.to_string())?;
    if payload["useEmbeddedMaterials"].as_bool() != Some(true) {
        design.catalogs = catalogs;
    }
    let name = payload["name"]
        .as_str()
        .ok_or("The new trial design needs a name.")?;
    let offset_label = payload["offsetLabel"].as_str().unwrap_or("trial offset");
    let trial = saved_trial_design(design, &payload["record"], name, offset_label)
        .map_err(|error| error.to_string())?;
    serde_json::to_value(trial).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tf_optics::EvalMode;
    use tf_optics::cone::spectrum_in_cone;

    use super::*;
    use crate::analysis::evaluate;

    #[test]
    fn a_saved_and_reopened_trial_matches_the_inspected_spectrum() {
        let mut payload = json!({
            "useEmbeddedMaterials": true,
            "design": {
                "name": "Coating",
                "substrate": {"material": "BK7", "thickness": 1.0},
                "frontLayers": [{"material": "user:Film", "thickness": 115}],
                "materials": {
                    "user:Film": {"id": "Film", "formulaNum": 102, "coefficients": [1.71]}
                }
            },
            "params": {"lambdaStart": 475, "lambdaEnd": 625, "lambdaStep": 75, "theta": 30, "polarization": "p"},
            "view": {
                "kind": "spectrum", "side": "front", "char": "R", "theta": 30, "polarization": "p",
                "lambdaStart": 475, "lambdaEnd": 625, "lambdaStep": 75
            },
            "options": {
                "char": "R", "evalMode": "front", "nTrials": 1, "seed": 7,
                "rmsAbsNm": 2, "rmsReN": 0.06, "rmsImN": 0.005, "recordTrials": true,
                "samplesOnly": true, "retainAllSides": true
            }
        });
        let sampled = evaluate("monteCarloRun", payload.clone(), None).unwrap();
        payload["record"] = sampled["trials"][0].clone();
        payload["name"] = json!("Coating (Trial 1)");
        let inspected = evaluate("monteCarloTrialView", payload.clone(), None).unwrap();
        let saved = evaluate("monteCarloTrialDesign", payload, None).unwrap();
        let reopened = Design::from_json(&saved.to_string()).unwrap();

        let spectrum =
            spectrum_in_cone(&reopened, &[475.0, 550.0, 625.0], 30.0, EvalMode::Front).unwrap();
        let reflectance_percent: Vec<f64> = spectrum
            .p
            .reflectance
            .iter()
            .map(|value| 100.0 * value)
            .collect();
        assert_eq!(json!(reflectance_percent), inspected["values"]);
    }
}
