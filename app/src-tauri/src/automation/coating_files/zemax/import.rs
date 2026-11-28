use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::new_layer_id;
use tf_materials::{Catalog, Catalogs};

use super::super::super::design_edit::{Side, open_side, with_layers};
use super::super::import_catalog::{catalog_for_path, free_id, new_catalog_id};
use super::{
    CallResult, CoatLayer, Coating, CoatingKind, Mate, NO_STACK, Options, displayed_materials,
    error, file_name, file_path, read_document, sanitize, selected_coating,
};

pub(in crate::automation::coating_files) fn import(
    args: &[Value],
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let call = "importZemaxCoating";
    let path = file_path(call, args.get(1))?;
    let options = Options::new(call, args.get(2), &["coating", "wavelength", "side"])?;
    let wavelength = options.positive("wavelength", 550.0, "a wavelength in nm above 0")?;
    let mut design = args
        .first()
        .filter(|raw| raw.is_object())
        .cloned()
        .ok_or_else(|| error(format!("{call}: give a design object")))?;
    let side = open_side(call, &design, options.side(&design)?)?;
    let existing = catalog_for_path(catalogs, &path, "zemax_");
    let doc = read_document(call, &path)?;
    let coating = selected_coating(call, &doc.coatings, options.get("coating"))?;
    let file_layers = stack_layers(call, coating)?;
    let needed: HashSet<_> = file_layers
        .iter()
        .map(|layer| layer.material.to_uppercase())
        .collect();
    let file_name = file_name(&path);
    let catalog_id = existing.map_or_else(
        || {
            let stem = path.file_stem().unwrap_or_default().to_string_lossy();
            let base = sanitize(&stem).to_ascii_lowercase();
            new_catalog_id(catalogs, &design, "zemax_", &base)
        },
        |catalog| catalog.id.clone(),
    );
    let records = import_materials(&doc.materials, &needed, &file_name, existing);
    let mut carried = design["materials"].as_object().cloned().unwrap_or_default();
    let mut layers = Vec::new();
    let mut warnings = Vec::new();
    for layer in file_layers {
        match import_layer(
            layer,
            &coating.name,
            &records,
            &catalog_id,
            wavelength,
            &mut carried,
        ) {
            Ok(layer) => layers.push(layer),
            Err(warning) => warnings.push(warning),
        }
    }
    if layers.is_empty() {
        let reason = warnings.first().map_or(NO_STACK, String::as_str);
        return Err(error(format!("{call}: {reason}")));
    }
    if side == Side::Back {
        layers.reverse();
    }
    with_layers(&mut design, side, layers);
    design["materials"] = Value::Object(carried);
    Ok(json!({"design": design, "warnings": warnings}))
}

fn stack_layers<'a>(call: &str, coating: &'a Coating) -> Result<&'a [CoatLayer], Value> {
    let CoatingKind::Stack(file_layers) = &coating.kind else {
        return Err(error(format!("{call}: {NO_STACK}")));
    };
    if file_layers
        .iter()
        .any(|layer| layer.has_replication_or_taper)
    {
        return Err(error(format!(
            "{call}: coating \"{}\" uses replicated groups or tapers that cannot be imported as a flat stack",
            coating.name
        )));
    }
    Ok(file_layers)
}

fn import_layer(
    layer: &CoatLayer,
    coating: &str,
    records: &HashMap<String, ImportMaterial<'_>>,
    catalog_id: &str,
    wavelength: f64,
    carried: &mut Map<String, Value>,
) -> Result<Value, String> {
    let key = layer.material.to_uppercase();
    let material = records.get(&key);
    if material.is_none() && key != "AIR" {
        return Err(format!(
            "Coating \"{coating}\": material \"{}\" not found; layer skipped.",
            layer.material
        ));
    }
    let index = || material.map_or(Some(1.0), |material| material.mate.index_at(wavelength));
    let thickness = layer.thickness_nm(wavelength, index).ok_or_else(|| {
        if layer.file_thickness.is_none() {
            format!(
                "Coating \"{coating}\": invalid thickness for \"{}\"; layer skipped.",
                layer.material
            )
        } else {
            format!(
                "Coating \"{coating}\": no real index for \"{}\" at λ₀; layer skipped.",
                layer.material
            )
        }
    })?;
    let id = material.map_or_else(
        || "Air".to_owned(),
        |material| {
            let id = format!("{catalog_id}:{}", material.id);
            carried.insert(id.clone(), material.record.clone());
            id
        },
    );
    Ok(json!({"id": new_layer_id(), "material": id, "thickness": thickness, "locked": false}))
}

struct ImportMaterial<'a> {
    id: String,
    record: Value,
    mate: &'a Mate,
}

fn import_materials<'a>(
    materials: &'a [Mate],
    needed: &HashSet<String>,
    file_name: &str,
    existing: Option<&Catalog>,
) -> HashMap<String, ImportMaterial<'a>> {
    let shown = displayed_materials(materials);
    let file_names: HashSet<_> = shown.iter().map(|item| item.name.to_uppercase()).collect();
    let mut file_ids = HashSet::new();
    let mut new_ids = HashSet::new();
    let mut records = HashMap::new();
    for (mate, display) in materials.iter().zip(shown) {
        let key = mate.name.to_uppercase();
        if !needed.contains(&key) || mate.table.is_empty() {
            continue;
        }
        let base = sanitize(&mate.name).to_ascii_lowercase();
        let file_id = free_id(&base, |id| file_ids.contains(id));
        file_ids.insert(file_id.clone());
        let (id, record) = match existing
            .and_then(|catalog| held_record(catalog, &display.name, &file_id, &file_names))
        {
            Some((id, record)) => (id.to_owned(), record.clone()),
            None => {
                let id = free_id(&file_id, |id| {
                    new_ids.contains(id)
                        || existing.is_some_and(|catalog| catalog.material_id_taken(id))
                });
                new_ids.insert(id.clone());
                let record = material_record(mate, &id, &display.name, file_name);
                (id, record)
            }
        };
        records.insert(key, ImportMaterial { id, record, mate });
    }
    records
}

fn held_record<'a>(
    catalog: &'a Catalog,
    name: &str,
    file_id: &str,
    file_names: &HashSet<String>,
) -> Option<(&'a str, &'a Value)> {
    fn key(record: &Value) -> String {
        record["name"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .to_uppercase()
    }
    let wanted = name.trim().to_uppercase();
    let at_file_id = catalog.materials().find(|(id, _)| *id == file_id);
    at_file_id
        .filter(|(_, record)| key(record) == wanted)
        .or_else(|| {
            catalog
                .materials()
                .find(|(_, record)| key(record) == wanted)
        })
        .or_else(|| at_file_id.filter(|(_, record)| !file_names.contains(&key(record))))
}

fn material_record(mate: &Mate, id: &str, name: &str, file: &str) -> Value {
    let limits = mate.table.first().zip(mate.table.last());
    let min = limits.map(|(first, _)| first[0] / 1000.0);
    let max = limits.map(|(_, last)| last[0] / 1000.0);
    json!({
        "id": id, "name": name, "formulaNum": -1, "interp": "linear",
        "coefficients": [], "kTable": [], "tabData": mate.table,
        "lambdaMin": min, "lambdaMax": max, "nd": mate.index_at(587.5618),
        "vd": null, "density": null, "comment": format!("Imported from {file}"),
        "color": null, "group": "Imported",
    })
}
