//! The catalogs of materials on disk under `Documents\TFStudio\Materials`, as the UI reads and
//! writes them (`main/ipc/catalogs.js` and the AGF bookkeeping of `main/seed.js` of the
//! JavaScript app).
//!
//! Each catalog is one JSON file in the subfolder of its source (`user`, `agf`,
//! `refractiveindex`, `library`, `optilayer`). The UI parses and builds the catalogs; this side
//! reads and writes the files and keeps a save from writing over a copy another run of the app
//! wrote since.

use super::design_file::parse_design_bytes;
use super::paths::{mtime_ms, safe_name, write_file_atomic};
use super::text::decode_text;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

pub(crate) mod agf_sources;
mod backups;
mod file;
pub(crate) use file::SaveMode;

const SUBDIRS: [&str; 5] = ["agf", "user", "refractiveindex", "library", "optilayer"];
const FILE_SUFFIX: &str = ".catalog.json";
/// The file names of AGF files whose catalog the user deleted, so the scan does not bring them back.
const REMOVED_AGF_LIST: &str = "agf-removed.json";

/// The subfolder a catalog of `source` is kept in; anything but the named sources is an AGF one.
fn sub_dir(source: Option<&str>) -> &'static str {
    match source {
        Some("user") => "user",
        Some("refractiveindex") => "refractiveindex",
        Some("library") => "library",
        Some("optilayer") => "optilayer",
        _ => "agf",
    }
}

/// The Materials folder of one data folder.
pub struct Catalogs {
    pub dir: PathBuf,
}

impl Catalogs {
    fn file_of(&self, id: &str, source: Option<&str>) -> PathBuf {
        self.dir.join(sub_dir(source)).join(format!("{}{FILE_SUFFIX}", safe_name(id)))
    }

    /// All catalogs of every source subfolder. A file that does not parse, or holds no catalog
    /// id, is left out and named in `unreadable` ('user/x.catalog.json'). `mtimes` holds each
    /// loaded catalog's file time by catalog id, for a later save to be checked against.
    pub fn load_all(&self) -> Value {
        let (mut catalogs, mut mtimes, mut unreadable) = (Map::new(), Map::new(), Vec::new());
        let mut agf_names = Vec::new();
        for sub in SUBDIRS {
            let Ok(read) = std::fs::read_dir(self.dir.join(sub)) else { continue };
            let mut names: Vec<String> = read
                .filter_map(Result::ok)
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|n| n.ends_with(FILE_SUFFIX))
                .collect();
            names.sort();
            for name in names {
                if sub == "agf" {
                    agf_names.push(name[..name.len() - FILE_SUFFIX.len()].to_owned());
                }
                let path = self.dir.join(sub).join(&name);
                let mtime = mtime_ms(&path);
                let mut catalog = std::fs::read(&path).ok().and_then(|b| file::document(&b));
                if let Some(value) = &mut catalog {
                    agf_sources::apply(&self.dir.join(sub), value);
                }
                match catalog.as_ref().and_then(|c| c.get("id")).and_then(Value::as_str).filter(|i| !i.is_empty()) {
                    Some(id) => {
                        mtimes.insert(id.to_owned(), json!(mtime));
                        let id = id.to_owned();
                        catalogs.insert(id, catalog.unwrap_or(Value::Null));
                    }
                    None => unreadable.push(format!("{sub}/{name}")),
                }
            }
        }
        json!({ "success": true, "catalogs": catalogs, "mtimes": mtimes, "unreadable": unreadable, "agfNames": agf_names })
    }

    /// Deletes the file of catalog `id`, in every source subfolder so a stale source tag does not
    /// strand it: to the Recycle Bin, or for good where `permanent` says so. A file the bin
    /// refuses stays and the answer is the bin's code.
    pub fn delete(&self, id: &str, permanent: bool) -> Value {
        let mut errors: Vec<String> = Vec::new();
        for sub in SUBDIRS {
            let path = self.dir.join(sub).join(format!("{}{FILE_SUFFIX}", safe_name(id)));
            if !path.exists() {
                continue;
            }
            let agf_files = if sub == "agf" { self.agf_files_of(&path, id) } else { Vec::new() };
            let refusal = if permanent {
                std::fs::remove_file(&path).err().map(|e| e.to_string())
            } else {
                trash::delete(&path).err().map(|_| "no-bin".to_owned())
            };
            match refusal {
                None if !agf_files.is_empty() => self.set_agf_files_removed(&agf_files, true),
                None => {}
                Some(error) if !errors.contains(&error) => errors.push(error),
                Some(_) => {}
            }
        }
        if errors.is_empty() {
            json!({ "success": true })
        } else {
            json!({ "success": false, "error": errors.join("; ") })
        }
    }

    /// The `.agf` files in the agf folder a catalog was made from: the file it names, or, for a
    /// catalog an earlier build made, the files whose name gives its id.
    fn agf_files_of(&self, catalog_path: &Path, id: &str) -> Vec<String> {
        let files = self.agf_file_names();
        let catalog = std::fs::read(catalog_path).ok().and_then(|b| parse_design_bytes(&b).ok());
        if let Some(source) = catalog.as_ref().and_then(|c| c.get("sourceFile")).and_then(Value::as_str) {
            return files.into_iter().filter(|f| f.eq_ignore_ascii_case(source)).collect();
        }
        files.into_iter().filter(|f| legacy_agf_id(f.trim_end_matches(".agf").trim_end_matches(".AGF")) == id).collect()
    }

    fn agf_file_names(&self) -> Vec<String> {
        std::fs::read_dir(self.dir.join("agf"))
            .map(|read| {
                read.filter_map(Result::ok)
                    .filter_map(|e| e.file_name().into_string().ok())
                    .filter(|n| n.to_lowercase().ends_with(".agf"))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn removed_agf_files(&self) -> Vec<String> {
        std::fs::read(self.dir.join(REMOVED_AGF_LIST))
            .ok()
            .and_then(|b| parse_design_bytes(&b).ok())
            .and_then(|v| v.as_array().map(|a| a.iter().filter_map(|n| n.as_str().map(str::to_lowercase)).collect()))
            .unwrap_or_default()
    }

    /// Adds `names` to the list of removed AGF files (`removed`), or takes them off it.
    pub fn set_agf_files_removed(&self, names: &[String], removed: bool) {
        let path = self.dir.join(REMOVED_AGF_LIST);
        let current: Vec<String> = std::fs::read(&path)
            .ok()
            .and_then(|b| parse_design_bytes(&b).ok())
            .and_then(|v| v.as_array().map(|a| a.iter().filter_map(|n| n.as_str().map(str::to_owned)).collect()))
            .unwrap_or_default();
        let wanted: Vec<String> = names.iter().map(|n| n.to_lowercase()).collect();
        let mut next: Vec<String> = current.iter().filter(|n| !wanted.contains(&n.to_lowercase())).cloned().collect();
        if removed {
            next.extend(names.iter().cloned());
        }
        if next != current {
            let _ = std::fs::create_dir_all(&self.dir);
            let _ = write_file_atomic(&path, serde_json::to_string_pretty(&next).unwrap_or_default().as_bytes());
        }
    }

    /// The `.agf` files in the agf folder, with their text and time, except those whose catalog
    /// the user deleted.
    pub fn scan_agf_dir(&self) -> Value {
        let removed = self.removed_agf_files();
        let mut files: Vec<Value> = Vec::new();
        let mut names = self.agf_file_names();
        names.sort();
        for name in names {
            if removed.contains(&name.to_lowercase()) {
                continue;
            }
            let path = self.dir.join("agf").join(&name);
            let (Ok(bytes), Ok(meta)) = (std::fs::read(&path), std::fs::metadata(&path)) else { continue };
            files.push(json!({
                "name": name.rsplit_once('.').map_or(name.as_str(), |(stem, _)| stem),
                "fileName": name,
                "text": decode_text(&bytes),
                "size": meta.len(),
                "mtimeMs": mtime_ms(&path),
            }));
        }
        json!({ "success": true, "files": files })
    }

    /// An `.agf` file picked in a dialog, as the UI parses it. A file picked in the agf folder
    /// itself carries its size and time, and importing it undoes an earlier delete of its catalog.
    pub fn read_agf(&self, path: &Path) -> Value {
        let Ok(bytes) = std::fs::read(path) else {
            return json!({ "success": false, "error": "The file could not be read." });
        };
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let mut picked = json!({
            "success": true,
            "text": decode_text(&bytes),
            "fileName": path.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            "sourceFile": name,
        });
        if path.parent().is_some_and(|dir| same_dir(dir, &self.dir.join("agf"))) {
            if let Ok(meta) = std::fs::metadata(path) {
                picked["size"] = json!(meta.len());
                picked["mtimeMs"] = json!(mtime_ms(path));
            }
            self.set_agf_files_removed(&[name], false);
        }
        picked
    }
}

fn same_dir(a: &Path, b: &Path) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

/// The catalog id the AGF scan gave a file before catalogs recorded their file: the base name
/// lower-cased, every other character an underscore.
fn legacy_agf_id(base: &str) -> String {
    base.to_lowercase().chars().map(|c| if c.is_ascii_lowercase() || c.is_ascii_digit() { c } else { '_' }).collect()
}

/// Material files from other coating programs picked in a dialog, with their text and, for an
/// Essential Macleod file, the units file beside it (`handleImportMaterialFiles`).
pub fn read_material_files(paths: &[PathBuf]) -> Value {
    let mut files = Vec::new();
    for path in paths {
        let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        let dir = path.parent();
        let Ok(bytes) = std::fs::read(path) else {
            return json!({ "success": false, "error": format!("{} could not be read.", path.display()) });
        };
        let mut file = json!({
            "name": path.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            "ext": ext,
            "dir": dir.and_then(Path::file_name).map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            "text": decode_text(&bytes),
        });
        if (ext == "tfx" || ext == "mtx")
            && let Some(units) = dir.map(|d| d.join("units.tfp")).and_then(|u| std::fs::read(u).ok())
        {
            file["unitsText"] = Value::String(decode_text(&units));
        }
        files.push(file);
    }
    json!({ "success": true, "files": files })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-catalogs-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn catalog(id: &str, source: &str) -> Value {
        json!({ "id": id, "name": id, "source": source, "materials": {} })
    }

    #[test]
    fn a_saved_catalog_is_loaded_with_its_time_and_unreadable_files_are_named() {
        let catalogs = Catalogs { dir: scratch("load") };
        let saved = catalogs.save(&catalog("mine", "user"), None, SaveMode::Edit);
        assert_eq!(saved["success"], true);
        assert!(catalogs.dir.join("user/mine.catalog.json").is_file());
        std::fs::write(catalogs.dir.join("user/broken.catalog.json"), "{ nope").unwrap();
        std::fs::write(catalogs.dir.join("user/noid.catalog.json"), "{}").unwrap();
        let loaded = catalogs.load_all();
        assert_eq!(loaded["catalogs"]["mine"]["name"], "mine");
        assert_eq!(loaded["mtimes"]["mine"], saved["mtime"]);
        let unreadable: Vec<&str> = loaded["unreadable"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        assert_eq!(unreadable, ["user/broken.catalog.json", "user/noid.catalog.json"]);
        std::fs::remove_dir_all(&catalogs.dir).unwrap();
    }

    #[test]
    fn a_save_over_a_file_changed_since_is_refused_with_what_the_file_holds() {
        let catalogs = Catalogs { dir: scratch("changed") };
        let first = catalogs.save(&catalog("c", "user"), None, SaveMode::Edit);
        let again = catalogs.save(
            &catalog("c", "user"),
            first["mtime"].as_f64(),
            SaveMode::Edit,
        );
        assert_eq!(again["success"], true);
        let stale = catalogs.save(&catalog("c", "user"), Some(1.0), SaveMode::Edit);
        assert_eq!(stale["error"], "changed-on-disk");
        assert_eq!(stale["catalog"]["id"], "c");
        assert!(stale["mtime"].is_number());
        assert_eq!(
            catalogs.save(&json!({}), None, SaveMode::Edit)["success"],
            false
        );
        std::fs::remove_dir_all(&catalogs.dir).unwrap();
    }

    #[test]
    fn new_agf_catalogs_never_replace_an_unreadable_or_differently_identified_file() {
        let catalogs = Catalogs { dir: scratch("occupied-names") };
        let agf = catalogs.dir.join("agf");
        std::fs::create_dir(&agf).unwrap();
        for (id, bytes) in [("broken", "{unfinished"), ("clash", r#"{"id":"another","materials":{}}"#)] {
            let path = agf.join(format!("{id}.catalog.json"));
            std::fs::write(&path, bytes).unwrap();
            assert_eq!(
                catalogs.save(&catalog(id, "agf"), None, SaveMode::Edit)["success"],
                false
            );
            assert_eq!(std::fs::read(&path).unwrap(), bytes.as_bytes());
        }
        assert_eq!(catalogs.load_all()["agfNames"], json!(["broken", "clash"]));
        std::fs::remove_dir_all(catalogs.dir).unwrap();
    }

    #[test]
    fn a_storage_migration_cannot_replace_an_existing_catalog_with_the_same_id() {
        let catalogs = Catalogs { dir: scratch("storage-migration") };
        let existing = catalog("lab", "user");
        assert_eq!(
            catalogs.save(&existing, None, SaveMode::Create)["success"],
            true
        );
        let path = catalogs.dir.join("user/lab.catalog.json");
        let original = std::fs::read(&path).unwrap();
        let mut migrated = existing;
        migrated["name"] = json!("localStorage version");
        assert_eq!(
            catalogs.save(&migrated, None, SaveMode::Create)["success"],
            false
        );
        assert_eq!(std::fs::read(path).unwrap(), original);
        std::fs::remove_dir_all(catalogs.dir).unwrap();
    }

    #[test]
    fn the_source_stamp_for_an_old_agf_catalog_does_not_change_its_bytes() {
        let catalogs = Catalogs { dir: scratch("legacy-source") };
        let agf = catalogs.dir.join("agf");
        std::fs::create_dir(&agf).unwrap();
        let file = agf.join("old.catalog.json");
        let old = br#"{ "id":"old", "source":"agf", "materials":{} }"#;
        std::fs::write(&file, old).unwrap();
        let loaded = catalogs.load_all();
        let old_uid = loaded["catalogs"]["old"]["uid"].as_str().unwrap();
        let source = json!({"sourceFile":"Lab.agf", "sourceSize":149u64, "sourceMtime":1_687_515_334_421.281_f64});
        agf_sources::remember(&agf, "old", old_uid, &serde_json::from_value(source.clone()).unwrap()).unwrap();
        let reloaded = &catalogs.load_all()["catalogs"]["old"];
        assert_eq!(reloaded["uid"], old_uid);
        assert_eq!(reloaded["sourceFile"], source["sourceFile"]);
        assert_eq!(reloaded["sourceMtime"], source["sourceMtime"]);
        assert_eq!(std::fs::read(file).unwrap(), old);
        std::fs::remove_dir_all(catalogs.dir).unwrap();
    }

    #[test]
    fn deleting_an_agf_catalog_keeps_its_file_from_coming_back() {
        let catalogs = Catalogs { dir: scratch("agf") };
        std::fs::create_dir_all(catalogs.dir.join("agf")).unwrap();
        std::fs::write(catalogs.dir.join("agf/Schott.agf"), "CC Schott").unwrap();
        let mut cat = catalog("schott", "agf");
        cat["sourceFile"] = json!("Schott.agf");
        catalogs.save(&cat, None, SaveMode::Edit);
        assert_eq!(catalogs.scan_agf_dir()["files"][0]["name"], "Schott");
        assert_eq!(catalogs.delete("schott", true)["success"], true);
        assert!(!catalogs.dir.join("agf/schott.catalog.json").exists());
        assert!(catalogs.scan_agf_dir()["files"].as_array().unwrap().is_empty());
        // Importing the file from the agf folder takes it off the list again.
        let picked = catalogs.read_agf(&catalogs.dir.join("agf/Schott.agf"));
        assert_eq!(picked["sourceFile"], "Schott.agf");
        assert!(picked["size"].is_number());
        assert_eq!(catalogs.scan_agf_dir()["files"].as_array().unwrap().len(), 1);
        std::fs::remove_dir_all(&catalogs.dir).unwrap();
    }

    #[test]
    fn material_files_come_with_their_units_file() {
        let dir = scratch("materials");
        std::fs::write(dir.join("TiO2.tfx"), "tfx text").unwrap();
        std::fs::write(dir.join("units.tfp"), "nm").unwrap();
        let answer = read_material_files(&[dir.join("TiO2.tfx")]);
        assert_eq!(answer["files"][0]["ext"], "tfx");
        assert_eq!(answer["files"][0]["unitsText"], "nm");
        assert_eq!(answer["files"][0]["name"], "TiO2");
        assert_eq!(read_material_files(&[dir.join("missing.mat")])["success"], false);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
