//! Named JSON files the windows keep beside the designs, one file each: merit functions
//! (`.tfsm`), qualifiers (`.tfsq`), coatings (`.tfsc`) and the custom integrals
//! (`IntegralPresets\<key>.json`), and the text of a measured spectrum read from a file the
//! user picks (`main/ipc/jsonPresetStore.js`, `integrals.js` and `spectrum.js` of the
//! JavaScript app).
//!
//! The answers are the `{ success, ... }` objects the JavaScript app's main process gave, so
//! the windows that read them are the JavaScript app's own.

use crate::host::paths::{safe_name, write_file_atomic};
use crate::host::text::decode_text;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

/// The answer when a save would write over a preset already saved.
const EXISTS: &str = "exists";
/// The answer when the Recycle Bin refuses a file.
const NO_BIN: &str = "no-bin";

/// One kind of preset store: where the files are named (the data folder subfolder key), their
/// extension, the key of the list inside a preset, and whether the whole record is written.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Store {
    MeritFunctions,
    Qualifiers,
    Coatings,
}

impl Store {
    pub fn from_name(name: &str) -> Option<Store> {
        match name {
            "meritFunctions" => Some(Store::MeritFunctions),
            "qualifiers" => Some(Store::Qualifiers),
            "coatings" => Some(Store::Coatings),
            _ => None,
        }
    }

    /// The key of the subfolder in the data folder, as the UI names it.
    pub fn directory_key(self) -> &'static str {
        match self {
            Store::MeritFunctions => "meritFunctions",
            Store::Qualifiers => "qualifiers",
            Store::Coatings => "coatings",
        }
    }

    fn extension(self) -> &'static str {
        match self {
            Store::MeritFunctions => ".tfsm",
            Store::Qualifiers => ".tfsq",
            Store::Coatings => ".tfsc",
        }
    }

    fn items_key(self) -> &'static str {
        match self {
            Store::MeritFunctions => "operands",
            Store::Qualifiers => "qualifiers",
            Store::Coatings => "layers",
        }
    }

    /// A coating is more than its layer list (substrate, band, materials, claims), so the whole
    /// record is written and listed, not just name and items.
    fn whole_record(self) -> bool {
        self == Store::Coatings
    }
}

/// `value` without `extension`, whatever the case of the extension.
fn strip_extension(value: &str, extension: &str) -> String {
    let lower = value.to_lowercase();
    if lower.ends_with(extension) { value[..value.len() - extension.len()].to_owned() } else { value.to_owned() }
}

/// The file a preset `name` (or file name) is saved under.
fn preset_path(dir: &Path, store: Store, file_or_name: &str) -> PathBuf {
    let base = strip_extension(file_or_name, store.extension());
    dir.join(format!("{}{}", safe_name(&base), store.extension()))
}

/// The file names in `dir` with `extension`, in the order a directory listing of Windows gives.
fn files_with(dir: &Path, extension: &str) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .map(|entries| entries.filter_map(|e| e.ok()?.file_name().into_string().ok()).collect())
        .unwrap_or_default();
    names.retain(|n| n.to_lowercase().ends_with(extension));
    names.sort_by_key(|n| n.to_lowercase());
    names
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&decode_text(&std::fs::read(path).ok()?)).ok()
}

fn failure(message: impl Into<String>) -> Value {
    json!({ "success": false, "error": message.into() })
}

fn truthy_text(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str).filter(|s| !s.is_empty())
}

/// The presets of `store` in `dir`: each preset's name, description, file and number of items,
/// the whole record for a coating.
pub fn list(dir: &Path, store: Store) -> Value {
    let presets: Vec<Value> = files_with(dir, store.extension())
        .into_iter()
        .filter_map(|file| {
            let preset = read_json(&dir.join(&file))?;
            let items = preset.get(store.items_key())?.as_array()?.len();
            let mut entry = Map::new();
            entry.insert("name".into(), json!(truthy_text(preset.get("name")).map_or_else(|| strip_extension(&file, store.extension()), str::to_owned)));
            entry.insert("description".into(), json!(truthy_text(preset.get("description")).unwrap_or("")));
            entry.insert("file".into(), json!(file));
            entry.insert("count".into(), json!(items));
            if store.whole_record() {
                entry.insert("record".into(), preset);
            }
            Some(Value::Object(entry))
        })
        .collect();
    json!({ "success": true, "presets": presets })
}

/// The preset `file_or_name` names.
pub fn load(dir: &Path, store: Store, file_or_name: &str) -> Value {
    let file = preset_path(dir, store, file_or_name);
    if !file.exists() {
        return failure("not found");
    }
    match read_json(&file) {
        Some(preset) => json!({ "success": true, "preset": preset }),
        None => failure("The file does not hold a preset."),
    }
}

/// The name of the preset a file holds, or its file name where it holds none that can be read.
fn stored_name(file: &Path, store: Store) -> String {
    if let Some(name) = read_json(file).and_then(|p| truthy_text(p.get("name")).map(str::to_owned)) {
        return name;
    }
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    strip_extension(&name, store.extension())
}

// On case-sensitive disks, keep the same overwrite prompt and reuse the file
// the user confirmed. Older versions could create more than one spelling.
fn save_path(dir: &Path, store: Store, name: &str) -> Result<PathBuf, &'static str> {
    let path = preset_path(dir, store, name);
    if path.exists() {
        return Ok(path);
    }
    let wanted = path.file_name().unwrap().to_string_lossy().to_lowercase();
    let mut matching = files_with(dir, store.extension()).into_iter().filter(|n| n.to_lowercase() == wanted);
    match (matching.next(), matching.next()) {
        (None, _) => Ok(path),
        (Some(file), None) => Ok(dir.join(file)),
        _ => Err("More than one preset matches. Use the exact name."),
    }
}

/// Saves `preset`. It never writes over a preset already saved unless `overwrite` says so: it
/// answers `exists`, for the window to word, with the name of the preset already there. Whether
/// one exists is decided by the file the save would write, so a name that differs only in case,
/// or leads to the same file name once what a file name cannot hold is replaced, is taken.
pub fn save(dir: &Path, store: Store, preset: &Value, overwrite: bool) -> Value {
    let Some(name) = truthy_text(preset.get("name")) else {
        return failure("preset.name required");
    };
    if !preset.get(store.items_key()).is_some_and(Value::is_array) {
        return failure(format!("preset.{} required", store.items_key()));
    }
    let file = match save_path(dir, store, name) {
        Ok(path) => path,
        Err(message) => return failure(message),
    };
    if !overwrite && file.exists() {
        return json!({ "success": false, "error": EXISTS, "name": stored_name(&file, store) });
    }
    let mut output = Map::new();
    output.insert("ver".into(), json!(1));
    if store.whole_record() {
        for (key, value) in preset.as_object().into_iter().flatten() {
            output.insert(key.clone(), value.clone());
        }
    } else {
        output.insert("name".into(), json!(name));
        output.insert("description".into(), json!(truthy_text(preset.get("description")).unwrap_or("")));
        output.insert(store.items_key().into(), preset[store.items_key()].clone());
    }
    let text = serde_json::to_string_pretty(&Value::Object(output)).unwrap_or_default();
    match std::fs::create_dir_all(dir).and_then(|()| write_file_atomic(&file, text.as_bytes())) {
        Ok(()) => json!({ "success": true }),
        Err(error) => failure(error.to_string()),
    }
}

/// Deletes the preset: the file goes to the Recycle Bin, and where the bin refuses it the file
/// stays and the answer is the bin's code, for the window to ask about; `permanent` deletes for
/// good.
pub fn delete(dir: &Path, store: Store, file_or_name: &str, permanent: bool) -> Value {
    let file = preset_path(dir, store, file_or_name);
    if !file.exists() {
        return json!({ "success": true });
    }
    let refusal = if permanent {
        std::fs::remove_file(&file).err().map(|e| e.to_string())
    } else {
        trash::delete(&file).err().map(|_| NO_BIN.to_owned())
    };
    match refusal {
        Some(code) => failure(code),
        None => json!({ "success": true }),
    }
}

/// Every custom integral saved in `dir`, each `{ key, label, char, sourceSpec, detectorSpec,
/// band }`, as the window holds it.
pub fn integrals_load_all(dir: &Path) -> Value {
    let presets: Vec<Value> = files_with(dir, ".json")
        .into_iter()
        .filter_map(|file| read_json(&dir.join(file)))
        .filter(|preset| truthy_text(preset.get("key")).is_some())
        .collect();
    json!({ "success": true, "presets": presets })
}

/// Saves a custom integral under its key.
pub fn integrals_save(dir: &Path, preset: &Value) -> Value {
    let Some(key) = truthy_text(preset.get("key")) else {
        return failure("preset.key required");
    };
    let file = dir.join(format!("{}.json", safe_name(key)));
    let text = serde_json::to_string_pretty(preset).unwrap_or_default();
    match std::fs::create_dir_all(dir).and_then(|()| write_file_atomic(&file, text.as_bytes())) {
        Ok(()) => json!({ "success": true }),
        Err(error) => failure(error.to_string()),
    }
}

/// Deletes the custom integral `key`.
pub fn integrals_delete(dir: &Path, key: &str) -> Value {
    let file = dir.join(format!("{}.json", safe_name(key)));
    match if file.exists() { std::fs::remove_file(&file) } else { Ok(()) } {
        Ok(()) => json!({ "success": true }),
        Err(error) => failure(error.to_string()),
    }
}

/// The text of a spectrum file the user picked, whatever encoding wrote it, with the name and
/// path of the file.
pub fn read_spectrum_file(path: &Path) -> Value {
    match std::fs::read(path) {
        Ok(bytes) => json!({
            "success": true,
            "text": decode_text(&bytes),
            "fileName": path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            "filePath": path.to_string_lossy(),
        }),
        Err(error) => failure(error.to_string()),
    }
}

/// Writes `text` as UTF-8 to `path`, the file a save dialog gave.
pub fn write_text_file(path: &Path, text: &str) -> Value {
    if text.is_empty() {
        return failure("Nothing to write");
    }
    match std::fs::write(path, text) {
        Ok(()) => json!({ "success": true, "filePath": path.to_string_lossy() }),
        Err(error) => failure(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-presets-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn merit(name: &str) -> Value {
        json!({ "name": name, "description": "d", "operands": [{ "type": "T" }, { "type": "R" }] })
    }

    #[test]
    fn a_preset_is_listed_loaded_and_kept_from_being_written_over() {
        let dir = scratch("merit");
        assert_eq!(save(&dir, Store::MeritFunctions, &merit("AR"), false), json!({ "success": true }));
        assert!(dir.join("AR.tfsm").is_file());
        let listed = list(&dir, Store::MeritFunctions);
        assert_eq!(listed["presets"][0]["name"], "AR");
        assert_eq!(listed["presets"][0]["file"], "AR.tfsm");
        assert_eq!(listed["presets"][0]["count"], 2);
        assert!(listed["presets"][0].get("record").is_none());
        // The file as the JavaScript writes it: the version first, then name, description, rows.
        let text = std::fs::read_to_string(dir.join("AR.tfsm")).unwrap();
        assert!(text.starts_with("{\n  \"ver\": 1,\n  \"name\": \"AR\""), "{text}");
        assert_eq!(load(&dir, Store::MeritFunctions, "AR.tfsm")["preset"]["operands"][1]["type"], "R");
        // Saving the same name again, in other case, asks first and names what is there.
        let again = save(&dir, Store::MeritFunctions, &merit("ar"), false);
        assert_eq!((again["error"].as_str(), again["name"].as_str()), (Some("exists"), Some("AR")));
        assert_eq!(save(&dir, Store::MeritFunctions, &merit("ar"), true)["success"], true);
        assert_eq!(files_with(&dir, ".tfsm"), ["AR.tfsm"]);
        assert_eq!(load(&dir, Store::MeritFunctions, "AR.tfsm")["preset"]["name"], "ar");
        assert_eq!(load(&dir, Store::MeritFunctions, "nothing")["error"], "not found");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_preset_needs_a_name_and_its_list_and_a_file_name_is_made_safe() {
        let dir = scratch("refuse");
        assert_eq!(save(&dir, Store::Qualifiers, &json!({ "qualifiers": [] }), false)["error"], "preset.name required");
        assert_eq!(save(&dir, Store::Qualifiers, &json!({ "name": "x" }), false)["error"], "preset.qualifiers required");
        assert_eq!(save(&dir, Store::Qualifiers, &json!({ "name": "a/b", "qualifiers": [] }), false)["success"], true);
        assert!(dir.join("a_b.tfsq").is_file());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_coating_keeps_its_whole_record_and_is_listed_with_it() {
        let dir = scratch("coating");
        let coating = json!({ "name": "BBAR", "type": "AR", "layers": [{ "m": "SiO2" }], "band": [400, 700] });
        assert_eq!(save(&dir, Store::Coatings, &coating, false)["success"], true);
        let listed = list(&dir, Store::Coatings);
        assert_eq!(listed["presets"][0]["record"]["band"], json!([400, 700]));
        assert_eq!(listed["presets"][0]["record"]["ver"], 1);
        // A file with no list of items is not a preset of the store.
        std::fs::write(dir.join("junk.tfsc"), "{\"name\":\"junk\"}").unwrap();
        assert_eq!(list(&dir, Store::Coatings)["presets"].as_array().unwrap().len(), 1);
        assert_eq!(delete(&dir, Store::Coatings, "BBAR", true), json!({ "success": true }));
        assert!(!dir.join("BBAR.tfsc").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_shared_json_attachment_loads_as_a_coating_entry() {
        let dir = scratch("shared-coating");
        let payload = json!({
            "name": "Lab AR",
            "layers": [{"material": "user_lab:Film", "thickness": 87.5}, {"material": "MgF2", "thickness": 95}],
            "materials": {
                "user_lab:Film": {"id": "Film", "name": "Film", "formulaNum": -1, "tabData": [[400, 2.3, 0], [800, 2.3, 0]]}
            }
        });
        let attachment = dir.join("lab-ar.tfsc.json");
        let text = serde_json::to_string_pretty(&payload).unwrap();
        assert_eq!(write_text_file(&attachment, &text)["success"], true);
        assert_eq!(std::fs::read_to_string(&attachment).unwrap(), text);

        std::fs::rename(attachment, dir.join("lab-ar.tfsc")).unwrap();
        assert_eq!(load(&dir, Store::Coatings, "lab-ar")["preset"], payload);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn integral_presets_are_saved_by_key_and_listed_when_they_have_one() {
        let dir = scratch("integrals");
        let preset = json!({ "key": "custom_1", "label": "Mine", "char": "T" });
        assert_eq!(integrals_save(&dir, &preset)["success"], true);
        assert_eq!(integrals_save(&dir, &json!({ "label": "x" }))["error"], "preset.key required");
        std::fs::write(dir.join("keyless.json"), "{\"label\":\"y\"}").unwrap();
        let listed = integrals_load_all(&dir);
        assert_eq!(listed["presets"], json!([preset]));
        assert_eq!(integrals_delete(&dir, "custom_1")["success"], true);
        assert_eq!(integrals_delete(&dir, "custom_1")["success"], true);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_spectrum_file_is_read_in_whatever_encoding_and_a_write_needs_text() {
        let dir = scratch("spectrum");
        let file = dir.join("s.csv");
        std::fs::write(&file, b"\xEF\xBB\xBFwavelength,T\n400,0.5\n").unwrap();
        let read = read_spectrum_file(&file);
        assert_eq!(read["text"], "wavelength,T\n400,0.5\n");
        assert_eq!(read["fileName"], "s.csv");
        assert_eq!(write_text_file(&dir.join("out.csv"), "a,b\n")["success"], true);
        assert_eq!(write_text_file(&dir.join("none.csv"), "")["error"], "Nothing to write");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
