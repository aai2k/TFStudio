//! Catalogs of materials the user keeps: a name, a source, a stamp and the records of
//! the materials in them, in the form of TFStudio's catalog files.
//!
//! A design names a material in a catalog as `catalogId:materialId`. This module holds
//! what a catalog is and what makes two records of one material the same material; the
//! files are read by `tf-design`, and which of a catalog's record and the design's own
//! copy a design computes with is decided there.
//!
//! # Stamps
//!
//! An id alone does not say which catalog a material came from: two computers can each
//! have a catalog called `user_lab` with different data. A catalog the user can change
//! carries a random stamp (`uid`), and the copy of a material a design saves records the
//! stamp of its catalog (`catalogUid`). A copy stamped by another catalog than the one
//! that holds the id here is the design's own, unless its n,k are that catalog's: the
//! same n,k under another stamp is the same material. A copy with no stamp, written
//! before stamps existed, follows the catalog.

use crate::{Material, MaterialError, MaterialRecord};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

/// The sources whose catalogs can differ between two computers that give them one id: the
/// user's own, and those made from files the user put in.
const STAMPED_SOURCES: [&str; 3] = ["user", "refractiveindex", "agf"];

/// The stamp of a catalog of those sources that has none on disk. A copy of a material
/// never carries it, since the stamp a copy carries is never blank.
const UNSEEN_STAMP: &str = "";

/// One catalog.
#[derive(Clone, Debug, PartialEq)]
pub struct Catalog {
    pub id: String,
    /// The name it is listed by; the id for a catalog that has none.
    pub name: String,
    /// Where it came from: `agf`, `user`, `refractiveindex`, `library` or `optilayer`.
    pub source: String,
    /// The random stamp of a catalog the user can change; none for one that has none.
    pub uid: Option<String>,
    /// The coating file behind a catalog made by importing its materials.
    pub source_file: Option<String>,
    retired_ids: BTreeSet<String>,
    materials: BTreeMap<String, Value>,
}

impl Catalog {
    /// The catalog a catalog file holds. A file with no id is no catalog. A material
    /// that is not an object is left out, as one deleted from the catalog is; one with
    /// no `id` of its own takes the key it is held under, which is its id by contract.
    pub fn from_value(value: Value) -> Result<Catalog, MaterialError> {
        let Value::Object(mut file) = value else {
            return Err(MaterialError::Catalog("a catalog is a JSON object".into()));
        };
        let id = match file.get("id") {
            Some(Value::String(s)) if !s.is_empty() => s.clone(),
            Some(Value::Number(n)) => n.to_string(),
            _ => return Err(MaterialError::Catalog("a catalog has no id".into())),
        };
        let text = |key: &str| match file.get(key) {
            Some(Value::String(s)) if !s.trim().is_empty() => Some(s.clone()),
            _ => None,
        };
        let name = text("name").unwrap_or_else(|| id.clone());
        let source = text("source").unwrap_or_default();
        let uid = text("uid");
        let source_file = text("sourceFile");
        let retired_ids = file
            .get("retiredIds")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        let mut materials = BTreeMap::new();
        if let Some(Value::Object(held)) = file.remove("materials") {
            for (key, mut record) in held {
                let Some(fields) = record.as_object_mut() else {
                    continue;
                };
                let has_id = matches!(fields.get("id"), Some(v) if !v.is_null() && v != "");
                if !has_id {
                    fields.insert("id".into(), Value::String(key.clone()));
                }
                materials.insert(key, record);
            }
        }
        Ok(Catalog {
            id,
            name,
            source,
            uid,
            source_file,
            retired_ids,
            materials,
        })
    }

    /// The record of the material held under `material_id`.
    pub fn record(&self, material_id: &str) -> Option<&Value> {
        self.materials.get(material_id)
    }

    /// Whether an id is still held or has been retired after a deletion.
    pub fn material_id_taken(&self, material_id: &str) -> bool {
        self.materials.contains_key(material_id) || self.retired_ids.contains(material_id)
    }

    /// Every material, by the id it is held under.
    pub fn materials(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.materials
            .iter()
            .map(|(id, record)| (id.as_str(), record))
    }

    /// The material held under `material_id`, ready to compute with. None when there is
    /// none under that id, or its record gives no optical constants (see
    /// [`Material::from_record`]).
    pub fn material(&self, material_id: &str) -> Option<Material> {
        material_of(self.materials.get(material_id)?)
    }
}

fn material_of(record: &Value) -> Option<Material> {
    let record = serde_json::from_value::<MaterialRecord>(record.clone()).ok()?;
    Material::from_record(record).ok()
}

/// The catalogs a computer holds, by id.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Catalogs {
    by_id: BTreeMap<String, Arc<Catalog>>,
}

impl Catalogs {
    /// No catalogs: the computer a design is opened on has none of its own.
    pub fn new() -> Catalogs {
        Catalogs::default()
    }

    /// Adds `catalog`, replacing one of the same id: the last one loaded wins.
    pub fn insert(&mut self, catalog: Catalog) {
        self.by_id.insert(catalog.id.clone(), Arc::new(catalog));
    }

    pub fn remove(&mut self, id: &str) {
        self.by_id.remove(id);
    }

    pub fn get(&self, id: &str) -> Option<&Catalog> {
        self.by_id.get(id).map(Arc::as_ref)
    }

    pub fn is_empty(&self) -> bool {
        self.by_id.is_empty()
    }

    /// The catalogs by name, as a list is shown.
    pub fn list(&self) -> Vec<&Catalog> {
        let mut catalogs: Vec<&Catalog> = self.by_id.values().map(Arc::as_ref).collect();
        catalogs.sort_by_cached_key(|c| (c.name.to_lowercase(), c.name.clone()));
        catalogs
    }

    /// The record the compound id `catalogId:materialId` names, if a catalog here holds it.
    pub fn record(&self, compound_id: &str) -> Option<&Value> {
        let (catalog, material) = compound_id.split_once(':')?;
        self.by_id.get(catalog)?.record(material)
    }

    /// The material the compound id names, if a catalog here holds it and its record gives
    /// optical constants.
    pub fn material(&self, compound_id: &str) -> Option<Material> {
        material_of(self.record(compound_id)?)
    }

    /// The stamp of the catalog that holds the compound id, when it has one. A bare id,
    /// and one that starts with a colon, name no catalog.
    ///
    /// The JavaScript app gives every `user`, `agf` and `refractiveindex` catalog that
    /// has no stamp a new one when it loads it, and saves it. This program does not write
    /// catalogs, so such a catalog counts as stamped with a stamp no copy of a design can
    /// hold, which is what the new stamp is. The `library` and `optilayer` catalogs are
    /// the same on every computer and have none.
    pub fn local_uid(&self, compound_id: &str) -> Option<&str> {
        let (catalog, _) = compound_id.split_once(':')?;
        if catalog.is_empty() {
            return None;
        }
        let catalog = self.by_id.get(catalog)?;
        match catalog.uid.as_deref() {
            Some(uid) => Some(uid),
            None if STAMPED_SOURCES.contains(&catalog.source.as_str()) => Some(UNSEEN_STAMP),
            None => None,
        }
    }
}

/// Whether two JSON values are equal, numbers by value: `1` and `1.0` are one number.
fn same_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| same_json(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len()
                && x.iter()
                    .all(|(key, value)| y.get(key).is_some_and(|other| same_json(value, other)))
        }
        _ => a == b,
    }
}

/// Whether a record has a table in it: n as one (`formulaNum` -1) or a k table.
fn has_tabulated_component(record: &Value) -> bool {
    record.get("formulaNum").and_then(Value::as_i64) == Some(-1)
        || record
            .get("kTable")
            .and_then(Value::as_array)
            .is_some_and(|rows| !rows.is_empty())
}

/// The fields that determine n,k, and nothing else: name, colour and comment differ
/// freely between two copies of one material and are no physical disagreement. A table is
/// read by an interpolation rule, so the rule counts where there is a table; an active
/// dispersion fit replaces a table inside its range, so it counts, and an inactive one
/// does not.
fn dispersion_fingerprint(record: &Value) -> Value {
    let field = |key: &str| record.get(key).cloned().unwrap_or(Value::Null);
    let rule = if has_tabulated_component(record) {
        let linear = record.get("interp").and_then(Value::as_str) == Some("linear");
        Value::String(if linear { "linear" } else { "pchip" }.into())
    } else {
        Value::Null
    };
    let fit = match record.get("dispersionFit") {
        Some(fit) if fit.get("active").is_some_and(truthy) => fit.clone(),
        _ => Value::Null,
    };
    Value::Array(vec![
        field("formulaNum"),
        field("coefficients"),
        field("tabData"),
        field("kTable"),
        rule,
        fit,
    ])
}

/// JavaScript's truthiness of a JSON value.
fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// Whether two records give the same n,k.
pub fn same_dispersion(a: &Value, b: &Value) -> bool {
    same_json(&dispersion_fingerprint(a), &dispersion_fingerprint(b))
}

/// True when the design's copy `copy` was written from another catalog than the one that
/// holds the id here (stamp `local_uid`, with the record `registered`), and its n,k differ
/// from that catalog's. A copy with no stamp, or a catalog with none, follows the catalog.
pub fn from_another_catalog(
    copy: Option<&Value>,
    local_uid: Option<&str>,
    registered: &Value,
) -> bool {
    let Some(copy) = copy else {
        return false;
    };
    let Some(stamp) = copy
        .get("catalogUid")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
    else {
        return false;
    };
    local_uid.is_some_and(|local| local != stamp) && !same_dispersion(copy, registered)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn catalog() -> Catalog {
        Catalog::from_value(json!({
            "id": "user_lab", "name": "Lab", "source": "user", "uid": "abc123",
            "materials": {
                "A": { "id": "A", "name": "Glass A", "formulaNum": 102, "coefficients": [1.7] },
                "B": { "name": "No id", "formulaNum": 102, "coefficients": [1.8] },
                "gone": null,
                "text": "not a record"
            }
        }))
        .unwrap()
    }

    #[test]
    fn a_catalog_reads_its_materials_and_gives_each_its_key_as_id_when_it_has_none() {
        let c = catalog();
        assert_eq!(
            (c.id.as_str(), c.name.as_str(), c.source.as_str()),
            ("user_lab", "Lab", "user")
        );
        assert_eq!(c.uid.as_deref(), Some("abc123"));
        assert_eq!(
            c.materials().map(|(id, _)| id).collect::<Vec<_>>(),
            ["A", "B"]
        );
        assert_eq!(c.record("B").unwrap()["id"], "B");
        assert!(c.record("gone").is_none());
    }

    #[test]
    fn a_material_is_built_from_its_record_unless_the_record_gives_no_constants() {
        let mut catalogs = Catalogs::new();
        catalogs.insert(
            Catalog::from_value(json!({
                "id": "c",
                "materials": {
                    "ok": { "formulaNum": 102, "coefficients": [1.6] },
                    "empty": { "name": "no constants" }
                }
            }))
            .unwrap(),
        );
        assert_eq!(catalogs.material("c:ok").unwrap().nk(550.0).n, 1.6);
        assert_eq!(
            catalogs
                .get("c")
                .unwrap()
                .material("ok")
                .unwrap()
                .nk(700.0)
                .n,
            1.6
        );
        for id in ["c:empty", "c:gone", "other:ok", "ok"] {
            assert!(catalogs.material(id).is_none(), "{id}");
        }
    }

    #[test]
    fn a_catalog_with_no_name_is_listed_by_its_id_and_one_with_no_id_is_none() {
        let c = Catalog::from_value(json!({ "id": "x", "materials": [] })).unwrap();
        assert_eq!(c.name, "x");
        assert_eq!(c.materials().count(), 0);
        assert!(Catalog::from_value(json!({ "name": "no id" })).is_err());
        assert!(Catalog::from_value(json!({ "id": "" })).is_err());
        assert!(Catalog::from_value(json!([1])).is_err());
        assert_eq!(Catalog::from_value(json!({ "id": 7 })).unwrap().id, "7");
    }

    #[test]
    fn a_compound_id_finds_its_record_and_its_stamp() {
        let mut catalogs = Catalogs::new();
        catalogs.insert(catalog());
        assert_eq!(catalogs.record("user_lab:A").unwrap()["name"], "Glass A");
        assert!(catalogs.record("user_lab:C").is_none());
        assert!(catalogs.record("other:A").is_none());
        assert!(catalogs.record("A").is_none());
        assert_eq!(catalogs.local_uid("user_lab:A"), Some("abc123"));
        assert_eq!(catalogs.local_uid(":A"), None);
        assert_eq!(catalogs.local_uid("A"), None);
    }

    #[test]
    fn a_catalog_of_the_user_with_no_stamp_counts_as_stamped_and_a_library_one_has_none() {
        let mut catalogs = Catalogs::new();
        for (id, source) in [
            ("u", "user"),
            ("a", "agf"),
            ("r", "refractiveindex"),
            ("l", "library"),
            ("o", "optilayer"),
        ] {
            catalogs.insert(
                Catalog::from_value(json!({ "id": id, "source": source, "materials": { "M": { "formulaNum": 102, "coefficients": [1.5] } } })).unwrap(),
            );
        }
        for id in ["u:M", "a:M", "r:M"] {
            assert_eq!(catalogs.local_uid(id), Some(""), "{id}");
        }
        for id in ["l:M", "o:M"] {
            assert_eq!(catalogs.local_uid(id), None, "{id}");
        }
        // A copy with another catalog's stamp and other n,k is then the design's own.
        let registered = json!({ "formulaNum": 102, "coefficients": [1.5] });
        let copy = json!({ "catalogUid": "theirs", "formulaNum": 102, "coefficients": [1.9] });
        assert!(from_another_catalog(
            Some(&copy),
            catalogs.local_uid("u:M"),
            &registered
        ));
        assert!(!from_another_catalog(
            Some(&copy),
            catalogs.local_uid("l:M"),
            &registered
        ));
    }

    #[test]
    fn the_last_catalog_of_an_id_wins_and_the_list_is_by_name() {
        let mut catalogs = Catalogs::new();
        for (id, name) in [("c", "beta"), ("a", "Alpha"), ("b", "Gamma")] {
            catalogs.insert(Catalog::from_value(json!({ "id": id, "name": name })).unwrap());
        }
        catalogs.insert(Catalog::from_value(json!({ "id": "c", "name": "Zeta" })).unwrap());
        assert_eq!(
            catalogs
                .list()
                .iter()
                .map(|c| c.name.as_str())
                .collect::<Vec<_>>(),
            ["Alpha", "Gamma", "Zeta"]
        );
    }

    #[test]
    fn two_records_are_one_material_when_their_n_k_agree_whatever_else_they_say() {
        let a = json!({ "name": "A", "color": "#fff", "formulaNum": 102, "coefficients": [1.7] });
        let b = json!({ "name": "B", "comment": "x", "formulaNum": 102, "coefficients": [1.7] });
        let other = json!({ "formulaNum": 102, "coefficients": [1.71] });
        assert!(same_dispersion(&a, &b));
        assert!(!same_dispersion(&a, &other));
        // 1 and 1.0 are one number, as in JSON text written by JavaScript.
        let int = json!({ "formulaNum": 102, "coefficients": [1] });
        let float = json!({ "formulaNum": 102, "coefficients": [1.0] });
        assert!(same_dispersion(&int, &float));
    }

    #[test]
    fn a_table_is_read_by_a_rule_and_an_active_fit_counts() {
        let table = |interp: Option<&str>| {
            let mut record = json!({ "formulaNum": -1, "tabData": [[500, 1.5, 0]] });
            if let Some(rule) = interp {
                record["interp"] = rule.into();
            }
            record
        };
        // No rule and "pchip" are one rule; "linear" is another.
        assert!(same_dispersion(&table(None), &table(Some("pchip"))));
        assert!(!same_dispersion(&table(None), &table(Some("linear"))));
        // A rule beside a formula changes nothing.
        let formula =
            |interp: &str| json!({ "formulaNum": 102, "coefficients": [1.5], "interp": interp });
        assert!(same_dispersion(&formula("linear"), &formula("pchip")));
        let mut fitted = table(None);
        fitted["dispersionFit"] = json!({ "active": true, "model": "cauchy" });
        assert!(!same_dispersion(&fitted, &table(None)));
        fitted["dispersionFit"]["active"] = false.into();
        assert!(same_dispersion(&fitted, &table(None)));
    }

    #[test]
    fn a_copy_is_from_another_catalog_only_when_stamped_by_one_and_different() {
        let registered = json!({ "formulaNum": 102, "coefficients": [1.7] });
        let same = json!({ "catalogUid": "other", "formulaNum": 102, "coefficients": [1.7] });
        let different = json!({ "catalogUid": "other", "formulaNum": 102, "coefficients": [1.9] });
        let unstamped = json!({ "formulaNum": 102, "coefficients": [1.9] });
        let own = json!({ "catalogUid": "mine", "formulaNum": 102, "coefficients": [1.9] });
        assert!(from_another_catalog(
            Some(&different),
            Some("mine"),
            &registered
        ));
        assert!(!from_another_catalog(
            Some(&same),
            Some("mine"),
            &registered
        ));
        assert!(!from_another_catalog(
            Some(&unstamped),
            Some("mine"),
            &registered
        ));
        assert!(!from_another_catalog(Some(&own), Some("mine"), &registered));
        // A catalog with no stamp of its own is followed.
        assert!(!from_another_catalog(Some(&different), None, &registered));
        assert!(!from_another_catalog(None, Some("mine"), &registered));
    }
}
