//! The `.tfs` design file as the project tree reads and writes it: whatever encoding wrote
//! it, the checks and fixups a load applies, and this build's format on a write
//! (`main/designFile.js`, `designLoad.js` and `environmentRows.js` of the JavaScript app).
//!
//! The design stays the JSON object the file holds, so every key the app does not know is
//! kept in its place.

use super::text::decode_text;
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::path::Path;

/// Format of the files this build writes. 1.3 adds `environments`, a merit row's and a
/// specification check's `env` and `envEnabled`, and the design's own `temperatureC`.
pub const TFS_VERSION: &str = "1.3";

/// The design a `.tfs` holds, whatever encoding wrote it.
pub fn parse_design_bytes(bytes: &[u8]) -> Result<Value, String> {
    serde_json::from_str(&decode_text(bytes)).map_err(|e| e.to_string())
}

/// The design in the `.tfs` at `path`, checked and with the load's fixups applied. The
/// on-disk version key is dropped.
pub fn read_design_file(path: &Path) -> Result<Value, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("Could not read design: {e}"))?;
    read_design_bytes(&bytes)
}

/// Checks the contents of a .tfs selected by the user and applies the load fixups.
pub fn read_design_bytes(bytes: &[u8]) -> Result<Value, String> {
    let mut design = parse_design_bytes(bytes).map_err(|e| format!("Could not read design: {e}"))?;
    if let Some(invalid) = validate_design(&mut design) {
        return Err(invalid);
    }
    apply_load_fixups(&mut design);
    if let Some(map) = design.as_object_mut() {
        map.shift_remove("tfs_version");
    }
    Ok(design)
}

/// The text of `design` as a `.tfs` file: this build's version first, then every key, with
/// the rows and checks of other environments written switched off.
pub fn serialize_design(design: &Value) -> String {
    let mut written = Map::new();
    written.insert("tfs_version".to_owned(), Value::String(TFS_VERSION.to_owned()));
    if let Some(map) = design.as_object() {
        for (key, value) in map {
            if key == "tfs_version" {
                continue;
            }
            let value = match key.as_str() {
                "meritOperands" => guard_row_switches(value),
                "qualifiers" => guard_check_switches(value),
                _ => value.clone(),
            };
            written.insert(key.clone(), value);
        }
    }
    serde_json::to_string_pretty(&Value::Object(written)).unwrap_or_default()
}

fn is_record(value: &Value) -> bool {
    value.is_object()
}

/// Checks that a parsed design holds the parts the renderer reads without guarding, and
/// fills in the ones that have an unambiguous empty value. Returns the reason when the design
/// is not usable (`validateDesign`).
pub fn validate_design(design: &mut Value) -> Option<String> {
    let Some(map) = design.as_object_mut() else {
        return Some("File is not a valid TFStudio design.".to_owned());
    };
    let names_material = map
        .get("substrate")
        .and_then(|s| s.get("material"))
        .and_then(Value::as_str)
        .is_some_and(|m| !m.trim().is_empty());
    if !map.get("substrate").is_some_and(is_record) || !names_material {
        return Some("This design names no substrate material, so it cannot be evaluated.".to_owned());
    }
    for side in ["frontLayers", "backLayers"] {
        match map.get(side) {
            None | Some(Value::Null) => {
                map.insert(side.to_owned(), Value::Array(Vec::new()));
            }
            Some(Value::Array(layers)) => {
                if !layers.iter().all(is_record) {
                    return Some(format!("This design has a layer in {side} that is not a layer."));
                }
            }
            Some(_) => return Some(format!("This design's {side} is not a list of layers.")),
        }
    }
    validate_environments(map.get("environments"))
}

/// The environments list, when it holds any, is read without guarding: each entry is an
/// object with an id of its own, and the first is environment 1.
fn validate_environments(list: Option<&Value>) -> Option<String> {
    let ok = match list {
        None | Some(Value::Null) => true,
        Some(Value::Array(items)) if items.is_empty() => true,
        Some(Value::Array(items)) if items.iter().all(is_record) => {
            let ids: Vec<Option<&str>> = items.iter().map(|e| e.get("id").and_then(Value::as_str)).collect();
            let unique: HashSet<&str> = ids.iter().flatten().copied().collect();
            ids.first() == Some(&Some("base"))
                && ids.iter().all(|id| id.is_some_and(|s| !s.is_empty()))
                && unique.len() == ids.len()
        }
        _ => false,
    };
    (!ok).then(|| "This design's environments are not a list of environments, environment 1 first.".to_owned())
}

/// The fixups every load applies to a checked design (`applyLoadFixups`).
pub fn apply_load_fixups(design: &mut Value) {
    drop_wizard_worst_case_sampling(design);
    stamp_stored_del_rows(design);
    restore_row_switches(design);
}

fn rows_mut(design: &mut Value) -> impl Iterator<Item = &mut Map<String, Value>> {
    design
        .get_mut("meritOperands")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object_mut)
}

/// The worst-case TMN and RMX rows the merit function wizard wrote up to 1.8.2 carry
/// bandPoints 21 and pNorm 50. A worst-case row searches its own grid and pNorm is read by
/// nothing, so both go; pNorm is what tells them from a row given its own sample count.
fn drop_wizard_worst_case_sampling(design: &mut Value) {
    for op in rows_mut(design) {
        let is_worst_case = matches!(op.get("type").and_then(Value::as_str), Some("TMN" | "RMX"));
        if op.contains_key("pNorm") && is_worst_case {
            op.shift_remove("pNorm");
            op.shift_remove("bandPoints");
        }
    }
}

/// A stored DEL row without `deltaConvention` was written when every DEL row read 360
/// degrees minus the Azzam-Bashara sign, so it is given 'reversed' and scores as it did.
fn stamp_stored_del_rows(design: &mut Value) {
    for op in rows_mut(design) {
        if op.get("type").and_then(Value::as_str) == Some("DEL") && !op.contains_key("deltaConvention") {
            op.insert("deltaConvention".to_owned(), Value::String("reversed".to_owned()));
        }
    }
}

/// Each row and check read with `envEnabled` takes its own switch back (`restoreRowSwitches`).
fn restore_row_switches(design: &mut Value) {
    for key in ["meritOperands", "qualifiers"] {
        let Some(list) = design.get_mut(key).and_then(Value::as_array_mut) else { continue };
        for op in list.iter_mut().filter_map(Value::as_object_mut) {
            if let Some(switch) = op.shift_remove("envEnabled") {
                op.insert("enabled".to_owned(), switch);
            }
        }
    }
}

fn scored_elsewhere(op: &Value) -> bool {
    op.is_object() && op.get("env").is_some_and(|e| !e.is_null() && e.as_str() != Some("base"))
}

fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null | Value::Bool(false)) => false,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

fn switched_off(op: &Value) -> Value {
    let mut out = op.as_object().cloned().unwrap_or_default();
    let was_on = truthy(out.get("enabled"));
    out.insert("enabled".to_owned(), Value::Bool(false));
    out.insert("envEnabled".to_owned(), Value::Bool(was_on));
    Value::Object(out)
}

fn reads_any(op: &Value, ids: &[Value]) -> bool {
    ["refId", "refId1", "refId2"]
        .iter()
        .filter_map(|key| op.get(key))
        .any(|id| !id.is_null() && ids.contains(id))
}

/// The merit rows as the file writes them: those scored in another environment, and every row
/// that reads one of them, however many rows lie between, are written switched off.
fn guard_row_switches(operands: &Value) -> Value {
    let Some(rows) = operands.as_array() else { return operands.clone() };
    let mut guarded: Vec<bool> = rows.iter().map(scored_elsewhere).collect();
    let mut ids: Vec<Value> = Vec::new();
    for (row, g) in rows.iter().zip(&guarded) {
        if *g && let Some(id) = row.get("id").filter(|id| !id.is_null()) {
            ids.push(id.clone());
        }
    }
    loop {
        let mut changed = false;
        for (i, row) in rows.iter().enumerate() {
            if guarded[i] || !row.is_object() || !reads_any(row, &ids) {
                continue;
            }
            guarded[i] = true;
            changed = true;
            if let Some(id) = row.get("id").filter(|id| !id.is_null()) {
                ids.push(id.clone());
            }
        }
        if !changed {
            break;
        }
    }
    Value::Array(
        rows.iter()
            .zip(&guarded)
            .map(|(row, g)| if *g { switched_off(row) } else { row.clone() })
            .collect(),
    )
}

/// The specification checks as the file writes them.
fn guard_check_switches(qualifiers: &Value) -> Value {
    let Some(checks) = qualifiers.as_array() else { return qualifiers.clone() };
    Value::Array(
        checks
            .iter()
            .map(|q| if scored_elsewhere(q) { switched_off(q) } else { q.clone() })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn design() -> Value {
        json!({ "name": "AR", "substrate": { "material": "builtin:BK7" } })
    }

    #[test]
    fn a_design_without_layer_lists_gets_empty_ones() {
        let mut d = design();
        assert_eq!(validate_design(&mut d), None);
        assert_eq!(d["frontLayers"], json!([]));
        assert_eq!(d["backLayers"], json!([]));
    }

    #[test]
    fn a_design_that_cannot_be_drawn_is_refused() {
        assert!(validate_design(&mut json!([1])).is_some());
        assert!(validate_design(&mut json!({ "substrate": { "material": " " } })).is_some());
        let mut bad_layers = design();
        bad_layers["frontLayers"] = json!("x");
        assert!(validate_design(&mut bad_layers).unwrap().contains("frontLayers"));
        let mut bad_layer = design();
        bad_layer["backLayers"] = json!([1]);
        assert!(validate_design(&mut bad_layer).unwrap().contains("backLayers"));
        let mut bad_env = design();
        bad_env["environments"] = json!([{ "id": "later" }]);
        assert!(validate_design(&mut bad_env).unwrap().contains("environments"));
        let mut good_env = design();
        good_env["environments"] = json!([{ "id": "base" }, { "id": "hot" }]);
        assert_eq!(validate_design(&mut good_env), None);
    }

    #[test]
    fn rows_of_other_environments_are_written_off_and_come_back_on() {
        let mut d = design();
        d["meritOperands"] = json!([
            { "id": 1, "type": "TAV", "enabled": true },
            { "id": 2, "type": "TAV", "enabled": true, "env": "hot" },
            { "id": 3, "type": "SUM", "enabled": true, "refId": 2 },
            { "id": 4, "type": "SUM", "enabled": true, "refId1": 3 },
        ]);
        let text = serialize_design(&d);
        let written: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(written["tfs_version"], "1.3");
        let rows = written["meritOperands"].as_array().unwrap();
        assert_eq!(rows[0]["enabled"], true);
        for row in &rows[1..] {
            assert_eq!(row["enabled"], false);
            assert_eq!(row["envEnabled"], true);
        }
        let mut read = written;
        validate_design(&mut read);
        apply_load_fixups(&mut read);
        let rows = read["meritOperands"].as_array().unwrap();
        assert!(rows.iter().all(|r| r["enabled"] == true && r.get("envEnabled").is_none()));
    }

    #[test]
    fn old_rows_get_their_fixups() {
        let mut d = design();
        d["meritOperands"] = json!([
            { "type": "TMN", "pNorm": 50, "bandPoints": 21 },
            { "type": "TMN", "bandPoints": 7 },
            { "type": "DEL" },
            { "type": "DEL", "deltaConvention": "azzam" },
        ]);
        apply_load_fixups(&mut d);
        let rows = d["meritOperands"].as_array().unwrap();
        assert!(rows[0].get("pNorm").is_none() && rows[0].get("bandPoints").is_none());
        assert_eq!(rows[1]["bandPoints"], 7);
        assert_eq!(rows[2]["deltaConvention"], "reversed");
        assert_eq!(rows[3]["deltaConvention"], "azzam");
    }

    #[test]
    fn keys_keep_their_order_and_the_version_comes_first() {
        let mut d = json!({ "zeta": 1, "alpha": 2, "tfs_version": "1.0", "substrate": { "material": "x" } });
        validate_design(&mut d);
        let text = serialize_design(&d);
        let keys: Vec<&str> = text.lines().filter(|l| l.starts_with("  \"")).map(|l| l.trim().split('"').nth(1).unwrap()).collect();
        assert_eq!(&keys[..3], ["tfs_version", "zeta", "alpha"]);
    }
}
