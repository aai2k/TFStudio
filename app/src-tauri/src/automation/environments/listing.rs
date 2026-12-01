use serde_json::{Value, json};
use tf_design::Design;
use tf_optics::{EvalMode, resolve_eval_mode};

use super::{
    BASE, canonical, entries, is_enabled, nominal_layer_material, selected_parts, swapped,
    temperature_change,
};

fn selected(raw: &Value, env: &Value, key: &str) -> Value {
    if env["id"] == BASE || env[key].is_null() {
        raw[key].clone()
    } else {
        env[key].clone()
    }
}

pub(super) fn list(raw: &Value, design: &Design) -> Value {
    let mut results = Vec::new();
    for (index, env) in entries(raw).iter().enumerate() {
        let substrate = selected_parts(raw, env, "substrate");
        let mf_mode = selected(raw, env, "mfEvalMode");
        let mf_mode = mf_mode
            .as_str()
            .filter(|mode| !mode.is_empty())
            .unwrap_or("side");
        let mut medium = json!({"material": substrate["material"]});
        if let Some(thickness) = substrate.get("thickness") {
            medium["thickness"] = thickness.clone();
        }
        let temperature = selected(raw, env, "temperatureC").as_f64().unwrap_or(20.0);
        let mut summary = json!({
            "number": index + 1, "id": env["id"], "name": env["name"], "enabled": is_enabled(env),
            "substrate": medium, "thicknessFactors": env["thicknessFactors"].as_object().cloned().unwrap_or_default(),
            "materialSwaps": env["materialSwaps"].as_object().cloned().unwrap_or_default(),
            "cone": selected_parts(raw, env, "cone"), "mfEvalMode": mf_mode, "temperatureC": temperature,
            "constantsMissing": constants_missing(raw, env, design, mf_mode, &substrate), "follows": follows(env),
        });
        for key in ["incidentMedium", "exitMedium"] {
            if let Some(value) = env
                .get(key)
                .filter(|value| env["id"] != BASE && !value.is_null())
                .or_else(|| raw.get(key))
            {
                summary[key] = value.clone();
            }
        }
        results.push(summary);
    }
    Value::Array(results)
}

fn follows(env: &Value) -> Vec<&'static str> {
    if env["id"] == BASE {
        return Vec::new();
    }
    [
        ("incidentMedium", &env["incidentMedium"]),
        ("exitMedium", &env["exitMedium"]),
        ("substrate", &env["substrate"]["material"]),
        ("substrateThicknessMm", &env["substrate"]["thickness"]),
        ("cone", &env["cone"]),
        ("mfEvalMode", &env["mfEvalMode"]),
        ("temperatureC", &env["temperatureC"]),
    ]
    .into_iter()
    .filter_map(|(name, value)| value.is_null().then_some(name))
    .collect()
}

fn constants_missing(
    raw: &Value,
    env: &Value,
    design: &Design,
    mf_mode: &str,
    substrate: &Value,
) -> Vec<Value> {
    if temperature_change(raw, env).is_none() {
        return Vec::new();
    }
    let mut view = design.clone();
    view.mf_eval_mode = Some(mf_mode.into());
    let mode = resolve_eval_mode(&view);
    let mut materials: Vec<(&str, bool)> = Vec::new();
    for layer in view
        .front_layers
        .iter()
        .filter(|_| mode != EvalMode::Back)
        .chain(view.back_layers.iter().filter(|_| mode != EvalMode::Front))
    {
        if let Some(id) = layer.material.as_deref() {
            let id = swapped(env, nominal_layer_material(raw, id));
            if !materials
                .iter()
                .any(|(material, _)| canonical(material) == canonical(id))
            {
                materials.push((id, true));
            }
        }
    }
    if let Some(id) = substrate["material"].as_str().filter(|id| {
        !materials
            .iter()
            .any(|(material, _)| canonical(material) == canonical(id))
    }) {
        materials.push((id, false));
    }
    materials
        .into_iter()
        .filter_map(|(id, film)| {
            if id.is_empty() {
                return None;
            }
            let material = design.material(id).ok()?;
            let constants = material.record().mechanical.as_ref();
            let fields: Vec<_> = ["linearExpansionPerK", "poissonsRatio", "dnDtPerK"]
                .into_iter()
                .filter(|&field| film || field != "poissonsRatio")
                .filter(|field| {
                    constants
                        .and_then(|record| record.get(*field))
                        .and_then(Value::as_f64)
                        .is_none()
                })
                .collect();
            (!fields.is_empty())
                .then(|| json!({"material": id, "name": material.name(), "fields": fields}))
        })
        .collect()
}
