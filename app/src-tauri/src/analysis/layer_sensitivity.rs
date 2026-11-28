//! The Layer Sensitivity window's ranking, as `computeLayerSensitivity` of the JavaScript app gives
//! it (`tf_merit::layer_sensitivity`, held to the JavaScript's by that crate's reference test). On a
//! design with environments the renderer lists the environments to read the merit in, each with
//! the design that environment sees, the rows scored there and the factor each layer is thicker by.

use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::{Operand, Perturbation, Scored, layer_sensitivity};
use ts_rs::TS;

/// One free or included locked layer in the renderer's sensitivity ranking.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
struct SensitivityLayer {
    index: usize,
    #[ts(type = "\"front\" | \"back\"")]
    side: &'static str,
    layer_index: usize,
    material_id: String,
    // JSON represents non-finite f64 values as null.
    #[ts(type = "number | null")]
    thickness: f64,
    #[ts(type = "number | null")]
    delta_nm: f64,
    #[serde(rename = "deltaMFAbs")]
    #[ts(type = "number | null")]
    delta_mf_abs: f64,
    #[serde(rename = "deltaMF")]
    #[ts(type = "number | null")]
    delta_mf: f64,
    #[ts(type = "number | null")]
    sensitivity: f64,
    locked: bool,
}

/// The ranking and the optical merit before perturbing any layer.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
struct LayerSensitivityView {
    rows: Vec<SensitivityLayer>,
    #[ts(type = "number | null")]
    mf0: f64,
    surface_mode: String,
}

fn design_of(raw: &Value, catalogs: &Option<Arc<Catalogs>>) -> Result<Design, String> {
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs.clone();
    Ok(design)
}

fn environment(raw: &Value, catalogs: &Option<Arc<Catalogs>>) -> Result<Scored, String> {
    let numbers = |key: &str| -> Vec<f64> {
        raw.get(key)
            .and_then(Value::as_array)
            .map(|list| list.iter().filter_map(Value::as_f64).collect())
            .unwrap_or_default()
    };
    Ok(Scored {
        design: design_of(
            raw.get("design").ok_or("An environment has no design.")?,
            catalogs,
        )?,
        rows: numbers("rows")
            .into_iter()
            .map(|row| row as usize)
            .collect(),
        factors: numbers("factors"),
    })
}

/// The ranking of `payload.design`'s free layers by how far the merit of `payload.operands` moves
/// under the step `payload.options` names.
pub(super) fn ranking(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let design = design_of(raw, &catalogs)?;
    let operands: Vec<Operand> = match payload.get("operands") {
        Some(Value::Array(rows)) => rows.iter().map(Operand::from_value).collect(),
        Some(_) => Vec::new(),
        None => Operand::rows_of(&design),
    };
    let environments = match payload.get("environments") {
        Some(Value::Array(list)) => Some(
            list.iter()
                .map(|raw| environment(raw, &catalogs))
                .collect::<Result<Vec<_>, _>>()?,
        ),
        _ => None,
    };
    let options = payload.get("options");
    let number = |key: &str, default: f64| {
        options
            .and_then(|o| o.get(key))
            .and_then(Value::as_f64)
            .unwrap_or(default)
    };
    let perturbation =
        if options.and_then(|o| o.get("mode")).and_then(Value::as_str) == Some("absolute") {
            Perturbation::Absolute(number("absDeltaNm", 1.0))
        } else {
            Perturbation::Relative(number("relPct", 1.0))
        };
    let include_locked = options
        .and_then(|o| o.get("includeLocked"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let ranked = layer_sensitivity(
        &design,
        &operands,
        environments.as_deref(),
        perturbation,
        include_locked,
    )
    .map_err(|e| e.to_string())?;
    serde_json::to_value(LayerSensitivityView {
        rows: ranked
            .rows
            .into_iter()
            .map(|row| SensitivityLayer {
                index: row.index,
                side: row.side,
                layer_index: row.layer_index,
                material_id: row.material,
                thickness: row.thickness_nm,
                delta_nm: row.delta_nm,
                delta_mf_abs: row.delta_mf_abs,
                delta_mf: row.delta_mf,
                sensitivity: row.sensitivity,
                locked: row.locked,
            })
            .collect(),
        mf0: ranked.mf0,
        surface_mode: ranked.surface_mode,
    })
    .map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::{LayerSensitivityView, SensitivityLayer};
    use crate::analysis::evaluate;
    use serde_json::json;

    #[test]
    fn ranking_wire_shape_keeps_field_names_and_non_finite_values() {
        let view = LayerSensitivityView {
            rows: vec![SensitivityLayer {
                index: 2,
                side: "back",
                layer_index: 1,
                material_id: "builtin:SiO2".to_string(),
                thickness: 100.0,
                delta_nm: 0.5,
                delta_mf_abs: f64::NAN,
                delta_mf: f64::INFINITY,
                sensitivity: 0.0,
                locked: false,
            }],
            mf0: f64::INFINITY,
            surface_mode: "both_independent".to_string(),
        };
        assert_eq!(
            serde_json::to_value(view).unwrap(),
            json!({
                "rows": [{
                    "index": 2, "side": "back", "layerIndex": 1, "materialId": "builtin:SiO2",
                    "thickness": 100.0, "deltaNm": 0.5, "deltaMFAbs": null, "deltaMF": null,
                    "sensitivity": 0.0, "locked": false,
                }],
                "mf0": null,
                "surfaceMode": "both_independent",
            })
        );
    }

    #[test]
    fn the_ranking_lists_the_free_layers_and_scales_the_largest_to_100() {
        let design = json!({
            "name": "AR", "substrate": { "material": "builtin:BK7" }, "surfaceMode": "front_only",
            "frontLayers": [
                { "id": "a", "material": "builtin:MgF2", "thickness": 100.0 },
                { "id": "b", "material": "builtin:SiO2", "thickness": 60.0, "locked": true },
            ],
            "backLayers": [],
        });
        let operands = json!([{ "id": "r", "type": "RAV", "enabled": true, "weight": 1.0,
            "lambdaStart": 450, "lambdaEnd": 650, "target": 0.0, "aoi": 0, "pol": "avg" }]);
        let payload = json!({ "design": design, "operands": operands, "options": { "mode": "relative", "relPct": 1.0 } });
        let answer = evaluate("layerSensitivity", payload.clone(), None).unwrap();
        let rows = answer["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["side"], "front");
        assert_eq!(rows[0]["sensitivity"], 100.0);
        let all =
            json!({ "design": design, "operands": operands, "options": { "includeLocked": true } });
        assert_eq!(
            evaluate("layerSensitivity", all, None).unwrap()["rows"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert!(evaluate("layerSensitivity", json!({ "operands": [] }), None).is_err());
    }
}
