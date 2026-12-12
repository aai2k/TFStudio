//! The Monitor Worksheet's analyses: the worksheet of a design deposited on witness chips and the
//! automatic choice of one monitoring wavelength per chip (`tf_monitor`).

use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_monitor::{
    MonitorError, Options, Setup, answer, auto_chip_lambdas, build_monitor_worksheet,
    live_spectrum, step_spectra,
};

// The design of the payload with its materials resolved against `catalogs`, and the options.
fn inputs(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<(Design, Options), String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    Ok((
        design,
        Options::from_json(payload.get("options").unwrap_or(&Value::Null)),
    ))
}

// A missing index is an answer the window words; any other failure is the operation's.
fn failure(error: MonitorError) -> Result<Value, String> {
    answer(Err(error)).map_err(|e| e.to_string())
}

/// The worksheet of `payload.design` deposited on witness chips as `payload.options` says, in the
/// form `{ rows, chips, xEnd }` (with an `error` and no rows when a material has no index).
pub(super) fn worksheet(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let (design, options) = inputs(&payload, catalogs)?;
    match build_monitor_worksheet(&design, &options) {
        Ok(sheet) => Ok(sheet.to_json()),
        Err(error) => failure(error),
    }
}

pub(super) fn turning_sensitivity(
    payload: Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let (design, _) = inputs(&payload, catalogs)?;
    let side = match payload["side"].as_str() {
        Some("front") => tf_monitor::Side::Front,
        Some("back") => tf_monitor::Side::Back,
        _ => return Err("Choose a coating face.".into()),
    };
    tf_monitor::turning_sensitivity(&design, side)
        .map(|rows| json!(rows))
        .map_err(|e| e.to_string())
}

/// The monitoring wavelength of every deposition step, one per chip, as `{ lambdas }` (with an
/// `error` and no wavelengths when a material has no index).
pub(super) fn chip_lambdas(
    payload: Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let (design, options) = inputs(&payload, catalogs)?;
    match auto_chip_lambdas(&design, &options) {
        Ok(lambdas) => Ok(json!({ "lambdas": lambdas })),
        Err(error) => {
            let mut answered = failure(error)?;
            answered["lambdas"] = Value::Null;
            Ok(answered)
        }
    }
}

/// The spectra of a deposition for the Process Exporter, as `{ lambda, baseline, steps }`:
/// the piece before the first layer and after each layer of `payload.setup`'s run.
pub(super) fn process_steps(
    payload: Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let (design, setup) = process_inputs(&payload, catalogs)?;
    step_spectra(&design, &setup)
        .map(|spectra| spectra.to_json())
        .map_err(|e| e.to_string())
}

/// The spectrum while layer `payload.layerIdx` of the run is `payload.frac` grown, as
/// `{ lambda, values }`.
pub(super) fn process_live(
    payload: Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let (design, setup) = process_inputs(&payload, catalogs)?;
    let layer_idx = payload
        .get("layerIdx")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        .max(0.0) as usize;
    let frac = payload.get("frac").and_then(Value::as_f64).unwrap_or(0.0);
    let values = live_spectrum(&design, &setup, layer_idx, frac).map_err(|e| e.to_string())?;
    Ok(json!({ "values": values }))
}

// The design of the payload with its materials resolved against `catalogs`, and the setup.
fn process_inputs(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<(Design, Setup), String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    Ok((
        design,
        Setup::from_json(payload.get("setup").unwrap_or(&Value::Null)),
    ))
}

#[cfg(test)]
mod tests {
    use crate::analysis::evaluate;
    use serde_json::json;

    fn payload() -> serde_json::Value {
        json!({
            "design": {
                "name": "mirror", "substrate": { "material": "builtin:BK7" }, "surfaceMode": "front_only",
                "frontLayers": [
                    { "id": "a", "material": "builtin:TiO2", "thickness": 57.3 },
                    { "id": "b", "material": "builtin:SiO2", "thickness": 94.2 },
                    { "id": "c", "material": "builtin:TiO2", "thickness": 57.3 },
                ],
                "backLayers": [], "referenceWavelength": 550,
            },
            "options": { "layersPerChip": 2, "withCurve": false },
        })
    }

    #[test]
    fn the_worksheet_has_a_row_for_each_layer_in_deposition_order() {
        let answer = evaluate("monitorWorksheet", payload(), None).unwrap();
        let rows = answer["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0]["step"], 1);
        assert_eq!(rows[0]["layerIndex"], 2);
        assert_eq!(answer["chips"].as_array().unwrap().len(), 2);
        assert!(answer["xEnd"].as_f64().unwrap() > 0.0);
    }

    #[test]
    fn a_material_with_no_index_is_an_answer_and_a_missing_design_an_error() {
        let mut bad = payload();
        bad["design"]["frontLayers"][0]["material"] = json!("user:Hole");
        bad["design"]["materials"] = json!({ "user:Hole": {
            "id": "user:Hole", "formulaNum": -1, "tabData": [[300, 0, 0], [1000, 0, 0]],
        } });
        let answer = evaluate("monitorWorksheet", bad, None).unwrap();
        assert_eq!(answer["rows"].as_array().unwrap().len(), 0);
        assert_eq!(answer["error"]["code"], "MATERIAL_HAS_NO_INDEX");
        assert_eq!(answer["error"]["materialId"], "user:Hole");
        assert!(evaluate("monitorWorksheet", json!({ "options": {} }), None).is_err());
    }

    #[test]
    fn the_search_gives_a_wavelength_for_every_step() {
        let answer = evaluate("autoChipLambdas", payload(), None).unwrap();
        let lambdas = answer["lambdas"].as_array().unwrap();
        assert_eq!(lambdas.len(), 3);
        assert_eq!(lambdas[0], lambdas[1]);
    }
}
