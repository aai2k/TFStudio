//! Design files from other coating programs, read for the UI to parse: TFCalc (`.tfd`),
//! Essential Macleod (`.dds`) and OptiLayer (`.dsg`) (`handleImportDesignFiles` and the Macleod
//! database lookup of `main/ipc/projects.js` of the JavaScript app).
//!
//! The UI parses the texts and resolves the materials. An OptiLayer design names its materials
//! only by abbreviation, so the problem folder travels with it: the project file and the `.lm` and
//! `.sub` material files beside the design. An Essential Macleod design finds its materials in one
//! database folder, which is read once per pick.

use super::text::decode_text;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

fn read_text(path: &Path) -> Result<String, String> {
    std::fs::read(path).map(|bytes| decode_text(&bytes)).map_err(|e| e.to_string())
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .map(|read| read.filter_map(Result::ok).filter_map(|e| e.file_name().into_string().ok()).collect())
        .unwrap_or_default();
    names.sort();
    names
}

fn extension_of(name: &str) -> String {
    Path::new(name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

fn stem_of(name: &str) -> String {
    Path::new(name).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}

/// The problem folder of an OptiLayer design: its project file and its material files.
fn optilayer_folder(dir: &Path) -> Value {
    let names = names_in(dir);
    let project = names.iter().find(|n| extension_of(n) == "olproj");
    let siblings: Vec<Value> = names
        .iter()
        .filter(|n| matches!(extension_of(n).as_str(), "lm" | "sub"))
        .filter_map(|n| {
            let text = read_text(&dir.join(n)).ok()?;
            Some(json!({ "name": stem_of(n), "ext": extension_of(n), "text": text }))
        })
        .collect();
    let project_text = project.and_then(|n| read_text(&dir.join(n)).ok()).unwrap_or_default();
    json!({ "projectText": project_text, "siblings": siblings })
}

/// Every material file of an Essential Macleod database folder with the folder's `units.tfp`,
/// which records the wavelength unit the files are written in.
pub fn read_macleod_database(dir: &Path) -> Value {
    let names = names_in(dir);
    let siblings: Vec<Value> = names
        .iter()
        .filter(|n| extension_of(n) == "tfx")
        .filter_map(|n| {
            let text = read_text(&dir.join(n)).ok()?;
            Some(json!({ "name": stem_of(n), "ext": "tfx", "text": text }))
        })
        .collect();
    let units = names
        .iter()
        .find(|n| n.eq_ignore_ascii_case("units.tfp"))
        .and_then(|n| read_text(&dir.join(n)).ok())
        .unwrap_or_default();
    json!({ "dir": dir.to_string_lossy(), "siblings": siblings, "unitsText": units })
}

#[cfg(windows)]
fn registry_value(key: &str, name: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg")
        .args(["query", key, "/v", name])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    let line = text.lines().find(|l| l.trim_start().to_lowercase().starts_with(&name.to_lowercase()))?;
    let value = line.split("REG_SZ").nth(1).or_else(|| line.split("REG_EXPAND_SZ").nth(1))?.trim();
    Some(value.to_owned())
}

#[cfg(not(windows))]
fn registry_value(_key: &str, _name: &str) -> Option<String> {
    None
}

/// The Essential Macleod materials database on this machine: the folder the program records in
/// the registry, else the installer's default under the public profile, whichever comes first
/// that holds a material file.
fn find_macleod_database() -> Option<Value> {
    let recorded = registry_value(
        r"HKCU\Software\Thin Film Center Inc.\The Essential Macleod\Material",
        "MaterialsDirectory",
    );
    let public = std::env::var("PUBLIC").unwrap_or_else(|_| r"C:\Users\Public".to_owned());
    let default = format!(r"{public}\Documents\Thin Film Center\Materials\Standard");
    [recorded, Some(default)]
        .into_iter()
        .flatten()
        .map(PathBuf::from)
        .filter(|dir| dir.is_dir())
        .map(|dir| read_macleod_database(&dir))
        .find(|database| database["siblings"].as_array().is_some_and(|s| !s.is_empty()))
}

/// The files picked, each with its text, or with its error when it cannot be read, so the UI lists
/// it as unreadable and the rest of the pick still imports.
pub fn read_design_files(paths: &[PathBuf]) -> Value {
    let mut optilayer: HashMap<PathBuf, Value> = HashMap::new();
    let mut macleod: Option<Option<Value>> = None;
    let files: Vec<Value> = paths
        .iter()
        .map(|path| {
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let ext = extension_of(&name);
            let dir = path.parent().map(Path::to_path_buf).unwrap_or_default();
            let mut file = json!({
                "name": stem_of(&name),
                "ext": ext,
                "dir": dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            });
            match read_text(path) {
                Ok(text) => file["text"] = Value::String(text),
                Err(error) => {
                    file["text"] = Value::Null;
                    file["error"] = Value::String(error);
                    return file;
                }
            }
            if ext == "dsg" {
                let folder = optilayer.entry(dir.clone()).or_insert_with(|| optilayer_folder(&dir));
                file["projectText"] = folder["projectText"].clone();
                file["siblings"] = folder["siblings"].clone();
            }
            if ext == "dds"
                && let Some(database) = macleod.get_or_insert_with(find_macleod_database)
            {
                file["siblings"] = database["siblings"].clone();
                file["unitsText"] = database["unitsText"].clone();
                file["databaseDir"] = database["dir"].clone();
            }
            file
        })
        .collect();
    json!({ "success": true, "files": files })
}

/// A database folder picked by the user, or the reason it holds no materials.
pub fn picked_macleod_database(dir: &Path) -> Value {
    let database = read_macleod_database(dir);
    if database["siblings"].as_array().is_some_and(Vec::is_empty) {
        return json!({ "success": false, "error": "no-materials", "dir": dir.to_string_lossy() });
    }
    json!({ "success": true, "database": database })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-import-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn an_optilayer_design_comes_with_its_problem_folder() {
        let dir = scratch("optilayer");
        std::fs::write(dir.join("AR.dsg"), "design").unwrap();
        std::fs::write(dir.join("Problem.olproj"), "project").unwrap();
        std::fs::write(dir.join("TiO2.lm"), "tio2").unwrap();
        std::fs::write(dir.join("BK7.sub"), "bk7").unwrap();
        std::fs::write(dir.join("notes.txt"), "no").unwrap();
        let answer = read_design_files(&[dir.join("AR.dsg")]);
        let file = &answer["files"][0];
        assert_eq!(file["name"], "AR");
        assert_eq!(file["ext"], "dsg");
        assert_eq!(file["text"], "design");
        assert_eq!(file["projectText"], "project");
        let siblings: Vec<&str> = file["siblings"].as_array().unwrap().iter().filter_map(|s| s["name"].as_str()).collect();
        assert_eq!(siblings, ["BK7", "TiO2"]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_file_that_cannot_be_read_is_listed_with_its_error() {
        let dir = scratch("missing");
        std::fs::write(dir.join("ok.tfd"), "tfcalc").unwrap();
        let answer = read_design_files(&[dir.join("gone.tfd"), dir.join("ok.tfd")]);
        assert!(answer["files"][0]["text"].is_null());
        assert!(answer["files"][0]["error"].is_string());
        assert_eq!(answer["files"][1]["text"], "tfcalc");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_macleod_database_is_read_with_its_units_and_an_empty_folder_is_refused() {
        let dir = scratch("macleod");
        assert_eq!(picked_macleod_database(&dir)["error"], "no-materials");
        std::fs::write(dir.join("MgF2.tfx"), "mgf2").unwrap();
        std::fs::write(dir.join("Units.tfp"), "nm").unwrap();
        let answer = picked_macleod_database(&dir);
        assert_eq!(answer["database"]["siblings"][0]["name"], "MgF2");
        assert_eq!(answer["database"]["unitsText"], "nm");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
