//! The `.tfs` design file: the checks a load applies, and the file this build writes.

use crate::design::Design;
use crate::error::DesignError;
use crate::text;
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

/// The format of the files this build writes. The versions so far:
///
/// - 1.0: material ids only
/// - 1.1: adds the `materials` block with the non-built-in materials a design uses
/// - 1.2: adds mechanical constants of a material, `stress` and `substrate.diameterMm`
/// - 1.3: adds `environments` and the `env` of merit rows and checks
///
/// Nothing is migrated in either direction: a file of any version reads, every field
/// this crate does not model is carried through, and a file written here opens in an
/// older build too, which ignores what it does not know.
pub const TFS_VERSION: &str = "1.3";

/// The key the file's version is under. It is not a field of [`Design`]: a read drops
/// it and a write stamps [`TFS_VERSION`].
const VERSION_KEY: &str = "tfs_version";

impl Design {
    /// The design a `.tfs` file's bytes hold, whatever encoding wrote them.
    pub fn from_bytes(bytes: &[u8]) -> Result<Design, DesignError> {
        Design::from_json(&text::decode(bytes)?)
    }

    /// The design in the JSON text of a `.tfs` file.
    ///
    /// The file is a JSON object, names a
    /// substrate material, holds its layer lists as lists of layers (an absent or null
    /// list is read as empty) and, when it holds environments, a list with `base`
    /// first and distinct ids. Merit rows and specification checks pass through as the
    /// file has them; the JavaScript app's fixes to old rows run when it opens the file.
    pub fn from_json(text: &str) -> Result<Design, DesignError> {
        let value: Value =
            serde_json::from_str(text).map_err(|e| DesignError::Json(e.to_string()))?;
        let Value::Object(mut file) = value else {
            return Err(DesignError::NotADesign);
        };
        validate(&mut file)?;
        file.shift_remove(VERSION_KEY);
        serde_json::from_value(Value::Object(file)).map_err(|e| DesignError::Shape(e.to_string()))
    }

    /// The design as a `.tfs` file's text: two-space indented, the version first.
    pub fn to_json(&self) -> Result<String, DesignError> {
        let Value::Object(fields) =
            serde_json::to_value(self).map_err(|e| DesignError::Shape(e.to_string()))?
        else {
            return Err(DesignError::NotADesign);
        };
        let mut file = Map::new();
        file.insert(VERSION_KEY.to_string(), Value::from(TFS_VERSION));
        file.extend(fields);
        serde_json::to_string_pretty(&Value::Object(file))
            .map_err(|e| DesignError::Shape(e.to_string()))
    }

    /// Reads the design in the `.tfs` file at `path`.
    pub fn read(path: &Path) -> Result<Design, DesignError> {
        let bytes = std::fs::read(path).map_err(|source| DesignError::Read {
            path: path.to_path_buf(),
            source,
        })?;
        Design::from_bytes(&bytes)
    }

    /// Writes the design to `path`, making the folder if it is missing. The file is
    /// written beside its place and renamed over it, so a crash or a full disk
    /// never leaves a truncated file where a design was.
    pub fn write(&self, path: &Path) -> Result<(), DesignError> {
        let text = self.to_json()?;
        let fail = |source| DesignError::Write {
            path: path.to_path_buf(),
            source,
        };
        if let Some(folder) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
            std::fs::create_dir_all(folder).map_err(fail)?;
        }
        let temporary = temporary_name(path);
        if let Err(source) = std::fs::write(&temporary, text) {
            let _ = std::fs::remove_file(&temporary);
            return Err(fail(source));
        }
        std::fs::rename(&temporary, path).map_err(|source| {
            let _ = std::fs::remove_file(&temporary);
            fail(source)
        })
    }
}

/// The file written first, beside `path`.
fn temporary_name(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".tmp-{}", std::process::id()));
    path.with_file_name(name)
}

fn is_record(value: &Value) -> bool {
    value.is_object()
}

/// What a load checks of a parsed design (`validateDesign`): the parts every
/// window reads without guarding. Fills an absent or null layer list in as empty.
fn validate(file: &mut Map<String, Value>) -> Result<(), DesignError> {
    let names_material = file
        .get("substrate")
        .and_then(|s| s.get("material"))
        .and_then(Value::as_str)
        .is_some_and(|m| !m.trim().is_empty());
    if !names_material {
        return Err(DesignError::NoSubstrateMaterial);
    }
    for side in ["frontLayers", "backLayers"] {
        let slot = file.entry(side).or_insert(Value::Null);
        if slot.is_null() {
            *slot = Value::Array(Vec::new());
            continue;
        }
        let Value::Array(layers) = slot else {
            return Err(DesignError::LayersNotAList { side });
        };
        if !layers.iter().all(is_record) {
            return Err(DesignError::LayerNotALayer { side });
        }
    }
    validate_environments(file.get("environments"))
}

/// An environments list, when it holds any, is read without guarding: each entry is
/// an object with an id of its own, and the first is environment 1, `base`. No list,
/// or an empty one, is a design with one environment.
fn validate_environments(list: Option<&Value>) -> Result<(), DesignError> {
    let entries = match list {
        None | Some(Value::Null) => return Ok(()),
        Some(Value::Array(entries)) if entries.is_empty() => return Ok(()),
        Some(Value::Array(entries)) if entries.iter().all(is_record) => entries,
        Some(_) => return Err(DesignError::Environments),
    };
    let ids: Vec<Option<&str>> = entries
        .iter()
        .map(|e| {
            e.get("id")
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty())
        })
        .collect();
    let distinct = ids.iter().enumerate().all(|(i, id)| !ids[..i].contains(id));
    if ids[0] == Some("base") && ids.iter().all(Option::is_some) && distinct {
        Ok(())
    } else {
        Err(DesignError::Environments)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn read(value: Value) -> Result<Design, DesignError> {
        Design::from_json(&value.to_string())
    }

    fn good() -> Value {
        json!({ "id": "d1", "name": "AR", "substrate": { "material": "BK7", "thickness": 1 },
                "frontLayers": [], "backLayers": [] })
    }

    #[test]
    fn a_complete_design_opens() {
        let d = read(good()).unwrap();
        assert_eq!(d.name(), "AR");
        assert_eq!(d.substrate.material, "BK7");
    }

    #[test]
    fn a_file_with_no_substrate_is_refused_for_it() {
        let stub = read(json!({ "id": "x", "name": "icon test" }));
        assert!(matches!(stub, Err(DesignError::NoSubstrateMaterial)));
        for substrate in [
            json!(null),
            json!("BK7"),
            json!(["BK7"]),
            json!({ "thickness": 1 }),
            json!({ "material": 42 }),
            json!({ "material": "   " }),
        ] {
            let mut d = good();
            d["substrate"] = substrate.clone();
            assert!(
                matches!(read(d), Err(DesignError::NoSubstrateMaterial)),
                "{substrate}"
            );
        }
    }

    #[test]
    fn a_layer_list_that_is_not_a_list_of_layers_is_refused_naming_the_side() {
        let mut d = good();
        d["frontLayers"] = json!("SiO2");
        assert!(matches!(
            read(d),
            Err(DesignError::LayersNotAList {
                side: "frontLayers"
            })
        ));
        let mut d = good();
        d["backLayers"] = json!(7);
        assert!(matches!(
            read(d),
            Err(DesignError::LayersNotAList { side: "backLayers" })
        ));
        let mut d = good();
        d["frontLayers"] = json!([{ "material": "SiO2" }, "SiO2"]);
        assert!(matches!(
            read(d),
            Err(DesignError::LayerNotALayer {
                side: "frontLayers"
            })
        ));
    }

    #[test]
    fn absent_layer_lists_are_read_as_empty_and_written() {
        let d = read(json!({ "id": "d2", "name": "Bare", "substrate": { "material": "BK7" } }))
            .unwrap();
        assert!(d.front_layers.is_empty() && d.back_layers.is_empty());
        let written: Value = serde_json::from_str(&d.to_json().unwrap()).unwrap();
        assert_eq!(written["frontLayers"], json!([]));
        assert_eq!(written["backLayers"], json!([]));
        let nulls = read(json!({ "substrate": { "material": "BK7" },
                                  "frontLayers": null, "backLayers": null }))
        .unwrap();
        assert!(nulls.front_layers.is_empty());
    }

    #[test]
    fn a_json_array_is_refused_ahead_of_the_shape_checks() {
        assert!(matches!(
            Design::from_json("[]"),
            Err(DesignError::NotADesign)
        ));
        assert!(matches!(
            Design::from_json("{not json"),
            Err(DesignError::Json(_))
        ));
    }

    #[test]
    fn environments_need_base_first_and_distinct_ids() {
        let with = |list: Value| {
            let mut d = good();
            d["environments"] = list;
            read(d)
        };
        assert!(with(json!([{ "id": "base" }, { "id": "wet" }])).is_ok());
        assert!(with(json!([])).is_ok());
        assert!(with(json!(null)).is_ok());
        for bad in [
            json!([{ "id": "wet" }]),
            json!([{ "id": "base" }, { "id": "base" }]),
            json!([{ "id": "base" }, { "id": "" }]),
            json!([{ "id": "base" }, { "name": "no id" }]),
            json!([{ "id": "base" }, "wet"]),
            json!("base"),
        ] {
            assert!(
                matches!(with(bad.clone()), Err(DesignError::Environments)),
                "{bad}"
            );
        }
    }

    #[test]
    fn the_version_is_dropped_on_read_and_stamped_first_on_write() {
        let mut d = good();
        d["tfs_version"] = json!("1.0");
        let design = read(d).unwrap();
        assert!(!design.other.contains_key("tfs_version"));
        let text = design.to_json().unwrap();
        assert!(text.starts_with("{\n  \"tfs_version\": \"1.3\",\n  \"id\": \"d1\""));
    }

    #[test]
    fn a_field_of_the_wrong_type_is_refused_not_dropped() {
        let mut d = good();
        d["frontLayers"] = json!([{ "material": "SiO2", "thickness": "thick" }]);
        assert!(matches!(read(d), Err(DesignError::Shape(_))));
    }

    #[test]
    fn fields_not_modelled_are_kept_in_file_order() {
        let text = r#"{"substrate":{"material":"BK7","wedge":2},"zeta":1,"alpha":{"b":[1,2],"a":null},
            "frontLayers":[{"material":"SiO2","thickness":90,"graded":true}],"backLayers":[]}"#;
        let d = Design::from_json(text).unwrap();
        let keys: Vec<&String> = d.other.keys().collect();
        assert_eq!(keys, ["zeta", "alpha"]);
        let written = d.to_json().unwrap();
        assert!(written.find("zeta").unwrap() < written.find("alpha").unwrap());
        assert!(written.contains("\"wedge\": 2") && written.contains("\"graded\": true"));
        assert!(written.contains("\"a\": null"));
    }

    #[test]
    fn a_design_written_to_disk_reads_back_equal() {
        let folder = std::env::temp_dir().join(format!("tf-design-{}", std::process::id()));
        let path = folder.join("nested").join("Test design.tfs");
        let mut design = Design::new("Test design");
        design.front_layers.push(crate::Layer::new("SiO2", 91.5));
        design.write(&path).unwrap();
        let back = Design::read(&path).unwrap();
        assert_eq!(back, design);
        // Written again over the first, with no temporary file left beside it.
        design.back_layers.push(crate::Layer::new("MgF2", 99.7));
        design.write(&path).unwrap();
        assert_eq!(Design::read(&path).unwrap(), design);
        let left: Vec<_> = std::fs::read_dir(path.parent().unwrap())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(left.len(), 1, "{left:?}");
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn reading_a_file_that_is_not_there_names_the_path() {
        let missing = Path::new("no such folder").join("x.tfs");
        let error = Design::read(&missing).unwrap_err();
        assert!(matches!(error, DesignError::Read { .. }));
        assert!(error.to_string().contains("x.tfs"));
    }
}
