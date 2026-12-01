//! Catalog definitions held by a design snapshot so it can be evaluated independently.

use std::collections::HashSet;

use serde_json::Value;
use tf_materials::Library;

use crate::{Design, MaterialStatus, thermal_base_id};

fn is_builtin(id: &str) -> bool {
    id.is_empty()
        || id.starts_with("builtin:")
        || (!id.contains(':') && Library::builtin().get(id).is_some())
}

fn environment_material_ids(design: &Design) -> Vec<&str> {
    let Some(environments) = design.other.get("environments").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut ids = Vec::new();
    for env in environments {
        ids.extend(
            [
                &env["incidentMedium"],
                &env["exitMedium"],
                &env["substrate"]["material"],
            ]
            .into_iter()
            .filter_map(Value::as_str),
        );
        if let Some(swaps) = env["materialSwaps"].as_object() {
            ids.extend(swaps.values().filter_map(Value::as_str));
        }
    }
    ids
}

fn herpin_material_ids(recipe: &Value, ids: &mut Vec<String>) {
    if let Some(layers) = recipe["originalLayers"].as_array() {
        for layer in layers {
            if let Some(id) = layer["material"].as_str() {
                ids.push(id.to_owned());
            }
            herpin_material_ids(&layer["herpin"], ids);
        }
    }
}

fn snapshot_ids(design: &Design) -> Vec<String> {
    let mut ids: Vec<String> = [
        design.incident_medium(),
        design.exit_medium(),
        &design.substrate.material,
    ]
    .into_iter()
    .chain(environment_material_ids(design))
    .map(str::to_owned)
    .collect();
    for layer in design.front_layers.iter().chain(&design.back_layers) {
        ids.extend(layer.material.iter().cloned());
        if let Some(herpin) = layer.other.get("herpin") {
            herpin_material_ids(herpin, &mut ids);
        }
    }
    ids
}

fn dependencies(record: &Value) -> impl Iterator<Item = &str> {
    record["shiftOf"].as_str().into_iter().chain(
        ["mixOf", "scatterOf"]
            .into_iter()
            .flat_map(|key| record[key].as_array().into_iter().flatten())
            .filter_map(Value::as_str),
    )
}

fn resolved_record(design: &Design, id: &str) -> Option<Value> {
    let embedded = design.embedded_record(id);
    if embedded
        .as_ref()
        .is_some_and(|record| dependencies(record).next().is_some())
    {
        return embedded;
    }
    if let Some(catalogs) = &design.catalogs
        && design.material_status(id) == MaterialStatus::Catalog
        && let Some(record) = catalogs.record(id)
    {
        return Some(record.clone());
    }
    embedded.or_else(|| design.herpin_record(id))
}

/// Pin each available referenced material definition to the version the design resolves now.
/// Missing definitions stay missing, including materials used only in disabled environments.
pub fn freeze_materials(design: &mut Design) {
    let mut pending = snapshot_ids(design);
    let mut seen = HashSet::new();
    let mut records = design.materials.clone().unwrap_or_default();
    while let Some(named) = pending.pop() {
        let id = thermal_base_id(&named);
        if is_builtin(id) || !seen.insert(id.to_owned()) {
            continue;
        }
        let Some(mut record) = resolved_record(design, id) else {
            continue;
        };
        pending.extend(dependencies(&record).map(str::to_owned));
        if let Some(fields) = record.as_object_mut() {
            fields.insert("frozen".into(), Value::Bool(true));
        }
        records.insert(id.to_owned(), record);
    }
    if !records.is_empty() {
        design.materials = Some(records);
    }
}
