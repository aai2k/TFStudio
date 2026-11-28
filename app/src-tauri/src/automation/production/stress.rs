use super::{CallResult, check_options, error, require_resolved};
use serde_json::{Value, json};
use tf_design::{Design, thermal_base_id};
use tf_optics::resolve_eval_mode;

pub(super) fn stress(design: &Design, options: &Value) -> CallResult {
    check_options("stress", options, &["env"])?;
    require_resolved(design)?;
    let mode = resolve_eval_mode(design).name();
    let result = tf_stress::analyze(design, mode).map_err(|err| error(err.to_string()))?;
    let run = &result["run"];
    let run = (!run.is_null()).then(|| json!({
        "temperature": run["temperatureC"], "depositionTemperature": run["depositionTemperatureC"],
    }));
    let whole = &result["whole"];
    let films: Vec<_> = result["rows"].as_array().into_iter().flatten().map(|row| json!({
        "side": row["side"], "number": row["layerNumber"], "material": row["materialId"].as_str().map(thermal_base_id),
        "name": row["materialName"], "thickness": row["thicknessNm"], "stress": row["stressMPa"],
        "strainEnergy": row["strainEnergy"], "delamination": row["delamination"], "shear": row["shearMPa"],
    })).collect();
    let missing: Vec<_> = result["missing"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|row| {
            json!({
                "material": row["materialId"].as_str().map(thermal_base_id), "name": row["name"], "fields": row["fields"],
            })
        })
        .collect();
    Ok(json!({
        "mode": mode, "run": run,
        "substrate": {
            "material": thermal_base_id(&design.substrate.material), "thickness": design.substrate.thickness_mm,
            "diameter": design.substrate.other.get("diameterMm").and_then(Value::as_f64),
        },
        "whole": {
            "force": whole["forceNm"], "radius": whole["radiusM"], "deflection": whole["deflectionUm"],
            "strainEnergy": whole["strainEnergy"], "cracking": whole["cracking"],
        },
        "films": films, "missing": missing,
    }))
}
