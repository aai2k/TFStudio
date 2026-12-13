use std::collections::HashSet;
use std::io;
use std::path::Path;

use serde_json::{Map, Value, json};
use tf_design::new_layer_id;
use tf_materials::{Catalogs, from_another_catalog};

use super::{CallResult, bad_value, error, options};
use crate::host::design_file::{read_design_file, serialize_design};
use crate::host::paths::write_file_atomic;

pub(in crate::automation) use crate::host::new_file::write_new;

pub(super) fn open(arg: Option<&Value>, catalogs: &Catalogs) -> CallResult {
    let path = file_path(arg, "openDesign")?;
    let mut design =
        read_design_file(Path::new(path)).map_err(|reason| error(format!("{path}: {reason}")))?;
    let file_name = || {
        Path::new(path)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    };
    let name = design["name"]
        .as_str()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map_or_else(file_name, str::to_owned);
    design["name"] = Value::String(name);
    for key in ["frontLayers", "backLayers"] {
        if let Some(layers) = design[key].as_array_mut() {
            let mut seen = HashSet::new();
            for layer in layers {
                let id = &layer["id"];
                if id.is_null() || id == "" || !seen.insert(id.to_string()) {
                    let id = Value::String(new_layer_id());
                    seen.insert(id.to_string());
                    layer["id"] = id;
                }
            }
        }
    }
    if let Some(materials) = design.get_mut("materials").and_then(Value::as_object_mut) {
        for (id, record) in materials {
            let local = catalogs.local_uid(id).filter(|uid| !uid.is_empty());
            let previous = record["catalogUid"].as_str().filter(|uid| !uid.is_empty());
            if let (Some(local), Some(previous), Some(registered)) =
                (local, previous, catalogs.record(id))
                && local != previous
                && !from_another_catalog(Some(record), Some(local), registered)
            {
                record["catalogUid"] = Value::from(local);
            }
        }
    }
    Ok(design)
}

pub(super) fn save(args: &[Value], catalogs: &Catalogs) -> CallResult {
    let name = "saveDesign";
    let mut design = args
        .first()
        .filter(|arg| arg.is_object())
        .cloned()
        .ok_or_else(|| error("saveDesign: give a design object"))?;
    let path = file_path(args.get(1), name)?;
    let options = options(args.get(2), name, &["overwrite"])?;
    let overwrite = options.get("overwrite").map_or(Ok(false), |value| {
        value
            .as_bool()
            .ok_or_else(|| bad_value(name, "overwrite", "true or false", value))
    })?;
    embed_catalog_records(&mut design, catalogs);
    let text = serialize_design(&design);
    let target = Path::new(path);
    let result = if overwrite {
        write_file_atomic(target, text.as_bytes())
    } else {
        write_new(target, text.as_bytes())
    };
    match result {
        Ok(()) => Ok(Value::Null),
        Err(err)
            if !overwrite
                && (err.kind() == io::ErrorKind::AlreadyExists
                    || target.symlink_metadata().is_ok()) =>
        {
            Err(json!({
                "message": format!("{path} exists; pass {{ overwrite: true }} to write over it"),
                "code": "fileExists",
                "fields": { "call": name, "path": path },
            }))
        }
        Err(err) => Err(error(format!("{path}: {err}"))),
    }
}

pub(in crate::automation) fn embed_catalog_records(design: &mut Value, catalogs: &Catalogs) {
    let mut seen = HashSet::new();
    let ids: Vec<String> = material_ids(design)
        .filter_map(Value::as_str)
        .filter(|id| !id.starts_with("builtin:") && seen.insert(*id))
        .map(str::to_owned)
        .collect();
    for id in ids {
        let Some(registered) = catalogs.record(&id) else {
            continue;
        };
        let local = catalogs.local_uid(&id);
        let existing = design["materials"].get(&id);
        if existing.is_some_and(|record| record["frozen"] == true)
            || from_another_catalog(existing, local, registered)
        {
            continue;
        }
        let mut record = registered.clone();
        if let Some(uid) = local.filter(|uid| !uid.is_empty()) {
            record["catalogUid"] = Value::from(uid);
        }
        if design["materials"].is_null() {
            design["materials"] = Value::Object(Map::new());
        }
        if let Some(materials) = design["materials"].as_object_mut() {
            materials.insert(id, record);
        }
    }
}

fn material_ids(design: &Value) -> impl Iterator<Item = &Value> {
    let sides = ["frontLayers", "backLayers"]
        .into_iter()
        .flat_map(|key| design[key].as_array().into_iter().flatten());
    let layer_ids = sides.flat_map(|layer| {
        std::iter::once(&layer["material"]).chain(
            layer["herpin"]["originalLayers"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|original| &original["material"]),
        )
    });
    let environments = design["environments"]
        .as_array()
        .into_iter()
        .flatten()
        .skip(1);
    media_ids(design)
        .chain(layer_ids)
        .chain(environments.flat_map(|env| {
            media_ids(env).chain(
                env["materialSwaps"]
                    .as_object()
                    .into_iter()
                    .flat_map(Map::values),
            )
        }))
}

fn media_ids(entry: &Value) -> impl Iterator<Item = &Value> {
    [
        &entry["incidentMedium"],
        &entry["exitMedium"],
        &entry["substrate"]["material"],
    ]
    .into_iter()
}

fn file_path<'a>(arg: Option<&'a Value>, call: &str) -> Result<&'a str, Value> {
    arg.and_then(Value::as_str)
        .filter(|path| !path.is_empty())
        .ok_or_else(|| error(format!("{call}: give the file path as a string")))
}
