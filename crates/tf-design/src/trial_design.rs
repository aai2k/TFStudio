//! Material and coating data needed to reopen one Monte Carlo trial as a design.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use crate::{Design, DesignError, Layer, freeze_materials, new_design_id, new_layer_id};

/// The nominal material of a saved trial offset. Environments apply their
/// material swap, thickness scale and temperature to this material before
/// applying the trial's index offsets.
pub fn trial_offset_base(record: &Value) -> Option<&str> {
    if record["trialOffset"].as_bool() == Some(true) {
        return record["shiftOf"].as_str();
    }
    None
}

fn draws(values: &Value, field: &'static str, count: usize) -> Result<Vec<f64>, DesignError> {
    if values[field].is_null() {
        return Ok(vec![0.0; count]);
    }
    values[field]
        .as_array()
        .filter(|list| list.len() == count)
        .and_then(|list| list.iter().map(Value::as_f64).collect())
        .ok_or(DesignError::TrialDraws { field })
}

fn rekey_herpin(herpin: &mut Value) {
    if let Some(layers) = herpin
        .get_mut("originalLayers")
        .and_then(Value::as_array_mut)
    {
        for layer in layers {
            if let Some(fields) = layer.as_object_mut() {
                fields.insert("id".into(), Value::String(new_layer_id()));
                if let Some(nested) = fields.get_mut("herpin") {
                    rekey_herpin(nested);
                }
            }
        }
    }
}

struct Offsets<'a> {
    design: &'a Design,
    design_id: &'a str,
    label: &'a str,
    records: Map<String, Value>,
    ids: HashMap<(String, u64, u64), String>,
}

impl Offsets<'_> {
    fn material_id(&mut self, nominal_id: &str, dn: f64, dk: f64) -> Result<String, DesignError> {
        let original = self.design.material(nominal_id)?;
        let record = self
            .design
            .materials
            .as_ref()
            .and_then(|records| records.get(nominal_id));
        let (base, dn, dk) =
            record
                .and_then(trial_offset_base)
                .map_or((nominal_id, dn, dk), |base| {
                    let record = record.expect("offset record has a base");
                    (
                        base,
                        record["dn"].as_f64().unwrap_or(0.0) + dn,
                        record["dk"].as_f64().unwrap_or(0.0) + dk,
                    )
                });
        let key = (base.to_owned(), dn.to_bits(), dk.to_bits());
        if let Some(id) = self.ids.get(&key) {
            return Ok(id.clone());
        }
        let index = self.ids.len() + 1;
        let id = format!("{}:offset-{index}", self.design_id);
        let base_name = if base == nominal_id {
            original.name().to_owned()
        } else {
            self.design.material(base)?.name().to_owned()
        };
        let name = format!("{base_name} ({} {index})", self.label);
        self.records.insert(
            id.clone(),
            json!({
                "id": id, "name": name, "shiftOf": base, "dn": dn, "dk": dk, "trialOffset": true,
            }),
        );
        self.ids.insert(key, id.clone());
        Ok(id)
    }

    fn layers(
        &mut self,
        nominal: &[Layer],
        record: &Value,
        fields: [&'static str; 3],
    ) -> Result<Vec<Layer>, DesignError> {
        let [thickness, n, k] = fields;
        if !nominal.is_empty() && record[thickness].is_null() {
            return Err(DesignError::TrialDraws { field: thickness });
        }
        let thicknesses = draws(record, thickness, nominal.len())?;
        let indices = draws(record, n, nominal.len())?;
        let absorptions = draws(record, k, nominal.len())?;
        nominal
            .iter()
            .enumerate()
            .map(|(index, source)| {
                let mut layer = source.clone();
                layer.id = Some(new_layer_id());
                layer.thickness_nm = Some((source.thickness_nm() + thicknesses[index]).max(0.0));
                if let Some(herpin) = layer.other.get_mut("herpin") {
                    rekey_herpin(herpin);
                }
                let (dn, dk) = (indices[index], absorptions[index]);
                if dn != 0.0 || dk != 0.0 {
                    layer.material =
                        Some(self.material_id(source.material.as_deref().unwrap_or(""), dn, dk)?);
                }
                Ok(layer)
            })
            .collect()
    }
}

/// Copy the design the run used and apply the thickness and optical-constant errors
/// of one recorded trial at the base environment. Other design data is retained.
/// The new layer and design IDs let the copy coexist with its source.
pub fn saved_trial_design(
    mut base: Design,
    record: &Value,
    name: &str,
    offset_label: &str,
) -> Result<Design, DesignError> {
    if !record["i"].as_u64().is_some_and(|number| number > 0) {
        return Err(DesignError::InvalidValue {
            what: "trial number",
        });
    }
    freeze_materials(&mut base);
    let id = new_design_id();
    let mut offsets = Offsets {
        design: &base,
        design_id: &id,
        label: offset_label,
        records: Map::new(),
        ids: HashMap::new(),
    };
    let front = offsets.layers(&base.front_layers, record, ["dThkF", "dnF", "dkF"])?;
    let back = offsets.layers(&base.back_layers, record, ["dThkB", "dnB", "dkB"])?;
    let material_offsets = offsets.records;
    if base.surface_mode() == "symmetric"
        && (front.len() != back.len()
            || front
                .iter()
                .rev()
                .zip(&back)
                .any(|(f, b)| f.thickness_nm() != b.thickness_nm() || f.material != b.material))
    {
        base.surface_mode = Some("both_independent".into());
    }
    if !material_offsets.is_empty() {
        base.materials
            .get_or_insert_with(Map::new)
            .extend(material_offsets);
    }
    base.id = Some(id);
    base.name = Some(name.to_owned());
    base.front_layers = front;
    base.back_layers = back;
    Ok(base)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tf_materials::{Catalog, Catalogs};

    use super::*;

    fn catalog(index: f64) -> Arc<Catalogs> {
        let mut catalogs = Catalogs::new();
        catalogs.insert(Catalog::from_value(json!({
            "id": "user_lab", "source": "user", "uid": "lab",
            "materials": {
                "Film": { "id": "Film", "name": "Film", "formulaNum": 102, "coefficients": [index] }
            }
        })).unwrap());
        Arc::new(catalogs)
    }

    #[test]
    fn a_reopened_trial_keeps_exact_offsets_and_material_models() {
        let raw = json!({
            "id": "nominal", "name": "Mirror", "surfaceMode": "symmetric",
            "substrate": { "material": "BK7" },
            "frontLayers": [
                { "id": "f1", "material": "user_lab:Film", "thickness": 100 },
                { "id": "f2", "material": "user_lab:Film", "thickness": 40 }
            ],
            "backLayers": [
                { "id": "b1", "material": "user_lab:Film", "thickness": 40 },
                { "id": "b2", "material": "user_lab:Film", "thickness": 100 }
            ],
            "environments": [{"id": "base"}, {"id": "water", "incidentMedium": "H2O"}],
            "meritOperands": [{"id": "r1", "type": "RGT", "curveId": "c1"}],
            "qualifiers": [{"id": "q1", "kind": "CENTRAL_LAMBDA"}],
            "measuredCurves": [{"id": "c1", "values": [[500, 0.6]]}]
        });
        let mut base = Design::from_json(&raw.to_string()).unwrap();
        base.catalogs = Some(catalog(1.7));
        let offset = 0.013456789123456;
        let record = json!({
            "i": 7, "dThkF": [2.4, 0], "dThkB": [0, 0],
            "dnF": [offset, 0.02], "dkF": [-0.002, 0.003],
            "dnB": [0.02, 0], "dkB": [0.003, 0],
        });
        let trial =
            saved_trial_design(base.clone(), &record, "Mirror (Trial 7)", "trial offset").unwrap();
        let serialized = trial.to_json().unwrap();
        let file: Value = serde_json::from_str(&serialized).unwrap();
        assert_ne!(file["id"], raw["id"]);
        assert_ne!(file["frontLayers"][0]["id"], raw["frontLayers"][0]["id"]);
        assert_eq!(file["surfaceMode"], "both_independent");
        for key in [
            "environments",
            "meritOperands",
            "qualifiers",
            "measuredCurves",
        ] {
            assert_eq!(file[key], raw[key]);
        }
        let first = trial.front_layers[0].material.as_deref().unwrap();
        let second = trial.front_layers[1].material.as_deref().unwrap();
        assert_eq!(trial.back_layers[0].material.as_deref(), Some(second));
        assert_ne!(first, second);
        assert_eq!(file["materials"][first]["dn"], offset);
        assert_eq!(file["materials"]["user_lab:Film"]["frozen"], true);
        assert_eq!(base.front_layers[0].thickness_nm(), 100.0);

        let mut reopened = Design::from_json(&serialized).unwrap();
        reopened.catalogs = Some(catalog(2.2));
        assert_eq!(reopened.front_layers[0].thickness_nm(), 100.0 + 2.4);
        assert_eq!(reopened.material(first).unwrap().nk(523.1).n, 1.7 + offset);
        assert_eq!(reopened.material(first).unwrap().nk(523.1).k, 0.0);
        assert_eq!(reopened.material(second).unwrap().nk(700.0).k, 0.003);
        assert_eq!(
            reopened.material(first).unwrap().name(),
            "Film (trial offset 1)"
        );
        assert_eq!(
            reopened
                .layer_material(&reopened.back_layers[1])
                .unwrap()
                .nk(670.0)
                .n,
            1.7
        );
    }

    #[test]
    fn records_are_checked_before_writing_a_trial_design() {
        let mut design = Design::new("Coating");
        design.front_layers.push(Layer::new("SiO2", 120.0));
        assert!(matches!(
            saved_trial_design(
                design.clone(),
                &json!({"i": 1, "dThkF": [1.0, 2.0]}),
                "Trial",
                "offset"
            ),
            Err(DesignError::TrialDraws { field: "dThkF" }),
        ));
        assert!(matches!(
            saved_trial_design(design.clone(), &json!({"i": 1}), "Trial", "offset"),
            Err(DesignError::TrialDraws { field: "dThkF" }),
        ));
        let saved = saved_trial_design(
            design,
            &json!({"i": 1, "dThkF": [-121.0]}),
            "Trial",
            "offset",
        )
        .unwrap();
        assert_eq!(saved.front_layers[0].thickness_nm(), 0.0);
        assert_eq!(saved.materials, None);
    }
}
