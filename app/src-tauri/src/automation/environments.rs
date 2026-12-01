use std::borrow::Cow;
use std::sync::{Arc, LazyLock};

use serde_json::{Map, Value, json};
use tf_design::{Design, Layer, TemperatureEffects, trial_offset_base};
use tf_materials::{Catalogs, Library};

use super::{CallResult, error, parse_design};

mod edits;
mod listing;
#[cfg(test)]
mod tests;
mod validation;

const BASE: &str = "base";
static BASE_ENTRY: LazyLock<[Value; 1]> = LazyLock::new(|| [json!({"id": BASE})]);

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let raw = args
        .first()
        .ok_or_else(|| error(format!("{name}: a design is required")))?;
    let design = parse_design(raw, catalogs)?;
    match name {
        "environments" => Ok(listing::list(raw, &design)),
        "addEnvironment" => edits::add(raw, args.get(1), &design),
        "setEnvironment" => edits::set(raw, args.get(1), args.get(2), &design),
        "removeEnvironment" => edits::remove(raw, args.get(1)),
        _ => Err(error(format!("Unknown environment call '{name}'"))),
    }
}

pub(super) fn entries(raw: &Value) -> &[Value] {
    raw["environments"]
        .as_array()
        .filter(|entries| !entries.is_empty())
        .map_or(BASE_ENTRY.as_slice(), Vec::as_slice)
}

pub(super) fn is_enabled(env: &Value) -> bool {
    env["enabled"].as_bool() != Some(false)
}

pub(super) fn select<'a>(
    entries: &'a [Value],
    selector: &Value,
    call: &str,
    option: &str,
) -> Result<(usize, &'a Value), Value> {
    let found = entries.iter().enumerate().find(|(index, entry)| {
        if let Some(number) = selector.as_f64() {
            number == (*index + 1) as f64
        } else {
            selector.as_str().is_some_and(|id| entry["id"] == id)
        }
    });
    found.map(|(index, entry)| (index + 1, entry)).ok_or_else(|| {
        let numbers = (1..=entries.len()).collect::<Vec<_>>();
        let ids = entries.iter().filter_map(|entry| entry["id"].as_str()).collect::<Vec<_>>();
        let range = if numbers.len() == 1 { "1".into() } else { format!("1 to {}", entries.len()) };
        let named = if option == "env" { "'all' or " } else { "" };
        let names = match ids.split_last() {
            Some((last, first)) if !first.is_empty() => format!("{} or {last}", first.join(", ")),
            _ => ids.join(""),
        };
        let mut fields = json!({"call": call, "environment": selector, "numbers": numbers, "ids": ids});
        if option != "environment" {
            fields["option"] = json!(option);
        }
        json!({
            "code": "unknownEnvironment", "fields": fields,
            "message": format!("{call}: {option} is {named}one of the design's environments by its number, {range}, or its id, {names}; not {selector}"),
        })
    })
}

pub(super) fn evaluate(
    raw: &Value,
    selector: Option<&Value>,
    call: &str,
    catalogs: &Arc<Catalogs>,
    mut evaluate: impl FnMut(&Value) -> CallResult,
) -> CallResult {
    let Some(selector) = selector else {
        return evaluate(raw);
    };
    let entries = entries(raw);
    if selector != "all" {
        let (_, env) = select(entries, selector, call, "env")?;
        return evaluate(materialize(raw, env, call, catalogs)?.as_ref());
    }
    let fallback = !entries.iter().any(is_enabled);
    let mut results = Vec::new();
    for (index, env) in entries.iter().enumerate() {
        if !is_enabled(env) && !(fallback && index == 0) {
            continue;
        }
        let mut entry = json!({"number": index + 1, "id": env["id"], "name": env["name"]});
        if let Value::Object(result) = evaluate(materialize(raw, env, call, catalogs)?.as_ref())? {
            entry.as_object_mut().unwrap().extend(result);
        }
        results.push(entry);
    }
    Ok(json!({"environments": results}))
}

fn canonical(id: &str) -> &str {
    id.strip_prefix("builtin:")
        .filter(|bare| Library::builtin().get(bare).is_some())
        .unwrap_or(id)
}

fn value_for<'a>(map: &'a Value, id: &str) -> Option<&'a Value> {
    let map = map.as_object()?;
    map.get(id).or_else(|| {
        let wanted = canonical(id);
        map.iter()
            .find_map(|(key, value)| (canonical(key) == wanted).then_some(value))
    })
}

fn swapped<'a>(env: &'a Value, material: &'a str) -> &'a str {
    value_for(&env["materialSwaps"], material)
        .and_then(Value::as_str)
        .unwrap_or(material)
}

fn base_temperature(raw: &Value) -> f64 {
    raw["temperatureC"].as_f64().unwrap_or(20.0)
}

fn temperature_change(raw: &Value, env: &Value) -> Option<f64> {
    let delta_k = env["temperatureC"].as_f64()? - base_temperature(raw);
    (env["id"] != BASE && delta_k != 0.0).then_some(delta_k)
}

fn selected_parts(raw: &Value, env: &Value, key: &str) -> Value {
    let base = &raw[key];
    let Some(own) = env[key].as_object().filter(|_| env["id"] != BASE) else {
        return base.clone();
    };
    let mut fields = base.as_object().cloned().unwrap_or_default();
    fields.extend(own.clone());
    Value::Object(fields)
}

pub(super) fn materialize<'a>(
    raw: &'a Value,
    env: &Value,
    call: &str,
    catalogs: &Arc<Catalogs>,
) -> Result<Cow<'a, Value>, Value> {
    if env["id"] == BASE {
        return Ok(Cow::Borrowed(raw));
    }
    let mut design = raw
        .as_object()
        .cloned()
        .ok_or_else(|| error(format!("{call}: a design is an object")))?;
    for key in ["incidentMedium", "exitMedium", "mfEvalMode"] {
        if !env[key].is_null() {
            design.insert(key.into(), env[key].clone());
        }
    }
    let mut substrate = selected_parts(raw, env, "substrate");
    let delta_k = temperature_change(raw, env);
    let base = delta_k.map(|_| parse_design(raw, catalogs)).transpose()?;
    let mut effects = base.as_ref().zip(delta_k).map(|(base, delta_k)| {
        let id = substrate["material"].as_str().unwrap_or("");
        TemperatureEffects::new(base, id, delta_k)
    });
    if let Some((effects, delta_k)) = effects.as_ref().zip(delta_k) {
        let change = effects.substrate();
        let thickness = substrate["thickness"].as_f64().unwrap_or(1.0);
        if let Some(id) = substrate["material"].as_str() {
            substrate["material"] = json!(change.material_id(id));
        }
        substrate["thickness"] = json!(thickness * change.thickness_factor);
        design.insert("temperatureC".into(), env["temperatureC"].clone());
        if let Some(stress) = design.get_mut("stress").filter(|s| s.is_object()) {
            let run_at = stress["temperatureC"]
                .as_f64()
                .unwrap_or(tf_stress::film::DEFAULT_TEMPERATURE_C);
            stress["temperatureC"] = json!(run_at + delta_k);
        }
    }
    design.insert("substrate".into(), substrate);
    if env["cone"].is_object() {
        design.insert("cone".into(), selected_parts(raw, env, "cone"));
    }
    if let Some(materials) = design.get_mut("materials").and_then(Value::as_object_mut) {
        add_projected_offsets(raw, env, &mut effects, materials);
    }
    for key in ["frontLayers", "backLayers"] {
        design.insert(key.into(), layers_in(raw, key, env, &mut effects));
    }
    Ok(Cow::Owned(Value::Object(design)))
}

fn deposited_as<'a>(
    env: &'a Value,
    named: &'a str,
    effects: &mut Option<TemperatureEffects<'_>>,
) -> (Cow<'a, str>, Option<f64>) {
    if env["id"] == BASE {
        return (Cow::Borrowed(named), None);
    }
    let factor = value_for(&env["thicknessFactors"], named).and_then(Value::as_f64);
    let material = swapped(env, named);
    match effects {
        Some(effects) => {
            let change = effects.film(material);
            (
                change.material_id(material),
                Some(factor.unwrap_or(1.0) * change.thickness_factor),
            )
        }
        None => (Cow::Borrowed(material), factor),
    }
}

// The saved material can also be the swap target, a medium, or the base of another offset.
// A layer that applies its draw to a different deposit needs its own material.
fn projected_offset_id(raw: &Value, id: &str) -> String {
    let mut index = 1;
    loop {
        let projected = format!("__envOffset:{id}:{index}");
        if raw["materials"].get(&projected).is_none() {
            return projected;
        }
        index += 1;
    }
}

fn nominal_layer_material<'a>(raw: &'a Value, named: &'a str) -> &'a str {
    trial_offset_base(&raw["materials"][named]).unwrap_or(named)
}

fn add_projected_offsets(
    raw: &Value,
    env: &Value,
    effects: &mut Option<TemperatureEffects<'_>>,
    materials: &mut Map<String, Value>,
) {
    let Some(records) = raw["materials"].as_object() else { return };
    for (id, record) in records {
        let Some(base) = trial_offset_base(record) else { continue };
        let replacement = deposited_as(env, base, effects).0;
        if replacement != base {
            let id = projected_offset_id(raw, id);
            let mut projected = record.clone();
            projected["id"] = json!(id);
            projected["shiftOf"] = json!(replacement);
            materials.insert(id, projected);
        }
    }
}

fn layer_deposit<'a>(
    raw: &'a Value,
    env: &'a Value,
    named: &'a str,
    effects: &mut Option<TemperatureEffects<'_>>,
) -> (Cow<'a, str>, Option<f64>) {
    let base = nominal_layer_material(raw, named);
    let (replacement, factor) = deposited_as(env, base, effects);
    if base == named {
        return (replacement, factor);
    }
    let material = if replacement == base {
        Cow::Borrowed(named)
    } else {
        Cow::Owned(projected_offset_id(raw, named))
    };
    (material, factor)
}

/// The material and thickness factor of each proposed recipe material in this environment.
pub(super) fn project_materials(
    raw: &Value,
    env: &Value,
    base: &Design,
    materials: &[String],
) -> Vec<(String, f64)> {
    let substrate = selected_parts(raw, env, "substrate");
    let mut effects = temperature_change(raw, env).map(|delta_k| {
        TemperatureEffects::new(base, substrate["material"].as_str().unwrap_or(""), delta_k)
    });
    materials
        .iter()
        .map(|material| {
            let (replacement, factor) = layer_deposit(raw, env, material, &mut effects);
            (replacement.into_owned(), factor.unwrap_or(1.0))
        })
        .collect()
}

pub(super) fn layer_thickness_factors<'a>(
    raw: &Value,
    env: &Value,
    base: &Design,
    layers: impl IntoIterator<Item = &'a Layer>,
) -> Vec<Option<f64>> {
    let substrate = selected_parts(raw, env, "substrate");
    let mut effects = temperature_change(raw, env).map(|delta_k| {
        TemperatureEffects::new(base, substrate["material"].as_str().unwrap_or(""), delta_k)
    });
    layers
        .into_iter()
        .map(|layer| {
            layer.material.as_deref().and_then(|material| {
                deposited_as(env, nominal_layer_material(raw, material), &mut effects).1
            })
        })
        .collect()
}

fn layers_in(raw: &Value, key: &str, env: &Value, effects: &mut Option<TemperatureEffects<'_>>) -> Value {
    let mut layers = raw[key].as_array().cloned().unwrap_or_default();
    for layer in &mut layers {
        let Some(material) = layer["material"].as_str() else {
            continue;
        };
        let (replacement, factor) = layer_deposit(raw, env, material, effects);
        if replacement != material {
            layer["material"] = json!(replacement);
        }
        if let (Some(thickness), Some(factor)) = (layer["thickness"].as_f64(), factor) {
            layer["thickness"] = json!(thickness * factor);
        }
    }
    Value::Array(layers)
}
