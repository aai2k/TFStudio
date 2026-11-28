//! Machine-local settings and the preferences kept with the user's data folder.
//! Settings edits replace only the fields the caller changed.
//!
//! The preferences file lives under the data folder, so it survives a reinstall and can be
//! copied to another machine. It holds three blocks (`analysis`, `quickAccess`, `toolState`),
//! and a block written by a later release is carried through a save as it was.

use super::paths::write_file_atomic;
use serde_json::{Map, Value, json};
use std::io::{self, ErrorKind};
use std::path::Path;
use std::sync::Mutex;

type Object = Map<String, Value>;
static SETTINGS_WRITE: Mutex<()> = Mutex::new(());
static PREFERENCES_WRITE: Mutex<()> = Mutex::new(());

fn read_object(path: &Path) -> io::Result<Option<Object>> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == ErrorKind::NotFound => {
            // A broken link is still a user's directory entry.
            if std::fs::symlink_metadata(path).is_err_and(|e| e.kind() == ErrorKind::NotFound) {
                return Ok(None);
            }
            return Err(error);
        }
        Err(error) => return Err(error),
    };
    let (encoding, bom) = encoding_rs::Encoding::for_bom(&bytes).unwrap_or((encoding_rs::UTF_8, 0));
    let text = encoding.decode_without_bom_handling_and_without_replacement(&bytes[bom..])
        .ok_or_else(|| io::Error::new(ErrorKind::InvalidData, "Invalid settings file encoding"))?;
    match serde_json::from_str::<Value>(&text).map_err(|e| io::Error::new(ErrorKind::InvalidData, e))? {
        Value::Object(fields) => Ok(Some(fields)),
        _ => Err(io::Error::new(ErrorKind::InvalidData, "Expected a JSON object")),
    }
}

fn write_object(path: &Path, fields: &Object) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    write_file_atomic(path, &serde_json::to_vec_pretty(fields)?)
}

/// `settings.json` as it is, or the shipped default with the reason when it cannot be read.
pub fn load_settings(path: &Path) -> Value {
    let default = json!({ "theme": "Light", "locale": "en" });
    match read_object(path) {
        Ok(Some(settings)) => json!({ "success": true, "exists": true, "settings": settings }),
        Ok(None) => json!({ "success": true, "exists": false, "settings": default }),
        Err(error) => json!({ "success": false, "error": error.to_string(), "settings": default }),
    }
}

/// Serializes edits from the renderer, folder chooser and startup so they see the latest values.
pub(crate) fn update_settings(path: &Path, update: impl FnOnce(&mut Object)) -> Result<(), String> {
    let _lock = SETTINGS_WRITE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let current = read_object(path).map_err(|e| format!("{}: {e}", path.display()))?.unwrap_or_default();
    let mut next = current.clone();
    update(&mut next);
    if next != current {
        write_object(path, &next).map_err(|e| format!("{}: {e}", path.display()))?;
    }
    Ok(())
}

pub fn save_settings(path: &Path, settings: &Value) -> Value {
    let Some(fields) = settings.as_object() else {
        return json!({ "success": false, "error": "Expected settings fields" });
    };
    match update_settings(path, |current| current.extend(fields.clone())) {
        Ok(()) => json!({ "success": true }),
        Err(error) => json!({ "success": false, "error": error }),
    }
}

/// The name of the preferences file under the Preferences folder.
pub const PREFERENCES_FILE: &str = "window-defaults.json";

/// Bumped when the shape changes in a way a reader has to know about. A file from a newer
/// version is left alone rather than rewritten, so downgrading does not destroy settings the
/// older release cannot represent.
pub const PREFERENCES_VERSION: i64 = 1;

fn empty_preferences() -> Object {
    Object::from_iter([
        ("version".into(), json!(PREFERENCES_VERSION)),
        ("analysis".into(), json!({})),
        ("quickAccess".into(), Value::Null),
        ("toolState".into(), json!({})),
    ])
}

fn plain_object(value: Option<&Value>) -> Value {
    match value {
        Some(v) if v.is_object() => v.clone(),
        _ => json!({}),
    }
}

/// `null` means "never chosen", so the app can fall back to its own default list.
fn string_list(value: Option<&Value>) -> Value {
    match value {
        Some(Value::Array(items)) => Value::Array(
            items.iter().filter(|e| e.as_str().is_some_and(|s| !s.is_empty())).cloned().collect(),
        ),
        _ => Value::Null,
    }
}

/// A known block of the wrong shape falls back to its shipped value; a block this release does
/// not know is kept as it is.
fn normalize(mut fields: Object) -> Value {
    let version = fields.get("version").and_then(Value::as_i64).unwrap_or(PREFERENCES_VERSION);
    fields.insert("version".into(), json!(version));
    fields.insert("analysis".into(), plain_object(fields.get("analysis")));
    fields.insert("quickAccess".into(), string_list(fields.get("quickAccess")));
    fields.insert("toolState".into(), plain_object(fields.get("toolState")));
    Value::Object(fields)
}

/// An explicit save can recover malformed preferences only after keeping an exact copy.
fn keep_unreadable(file: &Path) -> io::Result<()> {
    let mut original = std::fs::File::open(file)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let mut aside = file.as_os_str().to_owned();
    aside.push(format!(".unreadable-{stamp}"));
    let mut backup = std::fs::File::create_new(aside)?;
    io::copy(&mut original, &mut backup)?;
    backup.sync_all()
}

/// The analysis block that releases before the preferences file kept in settings.json moves
/// into the preferences file once, and leaves settings.json.
fn migrate_from_settings(settings_path: &Path, file: &Path) -> Object {
    let mut prefs = empty_preferences();
    let Ok(Some(settings)) = read_object(settings_path) else { return prefs };
    if let Some(analysis) = settings.get("analysis").filter(|v| v.as_object().is_some_and(|o| !o.is_empty())) {
        prefs.insert("analysis".into(), analysis.clone());
        if write_object(file, &prefs).is_ok() {
            let _ = update_settings(settings_path, |latest| {
                if latest.get("analysis") == Some(analysis) {
                    latest.shift_remove("analysis");
                }
            });
        }
    }
    prefs
}

/// The current preferences, moving a pre-existing settings.json block on the first run.
pub fn load_preferences(settings_path: &Path, dir: &Path) -> Value {
    let _lock = PREFERENCES_WRITE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let file = dir.join(PREFERENCES_FILE);
    match read_object(&file) {
        Ok(Some(fields)) => normalize(fields),
        Ok(None) => Value::Object(migrate_from_settings(settings_path, &file)),
        Err(_) => Value::Object(empty_preferences()),
    }
}

/// Replaces one top-level block of the preferences file, leaving the others as they are on
/// disk. Writes nothing when the file is from a newer release.
pub fn save_preferences_block(settings_path: &Path, dir: &Path, name: &str, block: &Value) -> Value {
    let value = match name {
        "analysis" | "toolState" => plain_object(Some(block)),
        "quickAccess" => string_list(Some(block)),
        _ => return json!({ "success": false, "error": format!("unknown preferences block: {name}") }),
    };
    let _lock = PREFERENCES_WRITE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let file = dir.join(PREFERENCES_FILE);
    let mut current = match read_object(&file) {
        Ok(Some(fields)) => fields,
        Ok(None) => migrate_from_settings(settings_path, &file),
        Err(error) if error.kind() == ErrorKind::InvalidData => {
            if let Err(error) = keep_unreadable(&file) {
                return json!({ "success": false, "error": error.to_string() });
            }
            migrate_from_settings(settings_path, &file)
        }
        Err(error) => return json!({ "success": false, "error": error.to_string() }),
    };
    if current.get("version").is_some_and(|version| version.as_i64().is_none_or(|v| v > PREFERENCES_VERSION)) {
        return json!({
            "success": false,
            "error": format!("{PREFERENCES_FILE} was written by a newer release of TFStudio and is left as it is"),
        });
    }
    current.insert("version".into(), json!(PREFERENCES_VERSION));
    current.insert(name.to_owned(), value);
    match write_object(&file, &current) {
        Ok(()) => json!({ "success": true, "prefs": normalize(current) }),
        Err(error) => json!({ "success": false, "error": error.to_string() }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    pub(super) fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-settings-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_missing_settings_file_gives_the_defaults() {
        let dir = scratch("missing");
        let answer = load_settings(&dir.join("settings.json"));
        assert_eq!(answer["settings"], json!({ "theme": "Light", "locale": "en" }));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_save_keeps_the_keys_the_ui_does_not_send() {
        let dir = scratch("merge");
        let path = dir.join("settings.json");
        std::fs::write(&path, r#"{"theme":"Dark","folders":{"root":"D:\\Data"},"lastDocuments":"C:\\Docs"}"#).unwrap();
        assert_eq!(save_settings(&path, &json!({ "theme": "Charcoal", "locale": "ru" }))["success"], true);
        let read = load_settings(&path)["settings"].clone();
        assert_eq!(read["theme"], "Charcoal");
        assert_eq!(read["locale"], "ru");
        assert_eq!(read["folders"]["root"], "D:\\Data");
        assert_eq!(read["lastDocuments"], "C:\\Docs");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_explicit_folder_change_or_reset_preserves_other_settings() {
        let dir = scratch("owned");
        let path = dir.join("settings.json");
        std::fs::write(&path, r#"{"theme":"Dark","folders":{"root":"D:/Old","other":1}}"#).unwrap();
        update_settings(&path, |cfg| { cfg.insert("folders".into(), json!({ "root": "E:/New" })); }).unwrap();
        let read = load_settings(&path)["settings"].clone();
        assert_eq!(read["folders"], json!({ "root": "E:/New" }));
        assert_eq!(read["theme"], "Dark");
        update_settings(&path, |cfg| { cfg.shift_remove("folders"); }).unwrap();
        let read = load_settings(&path)["settings"].clone();
        assert!(read.get("folders").is_none());
        assert_eq!(read["theme"], "Dark");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn preferences_blocks_are_read_back_and_unknown_blocks_survive() {
        let dir = scratch("prefs");
        let settings = dir.join("settings.json");
        let prefs_dir = dir.join("Preferences");
        std::fs::create_dir_all(&prefs_dir).unwrap();
        std::fs::write(prefs_dir.join(PREFERENCES_FILE), r#"{"version":1,"later":{"x":1}}"#).unwrap();
        let loaded = load_preferences(&settings, &prefs_dir);
        assert_eq!(loaded["quickAccess"], Value::Null);
        assert_eq!(loaded["later"]["x"], 1);
        let saved = save_preferences_block(&settings, &prefs_dir, "quickAccess", &json!(["save", "", 3, "undo"]));
        assert_eq!(saved["prefs"]["quickAccess"], json!(["save", "undo"]));
        assert_eq!(saved["prefs"]["later"]["x"], 1);
        assert_eq!(save_preferences_block(&settings, &prefs_dir, "nope", &json!({}))["success"], false);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_preferences_file_from_a_newer_release_is_left_alone() {
        let dir = scratch("newer");
        let settings = dir.join("settings.json");
        let prefs_dir = dir.join("Preferences");
        std::fs::create_dir_all(&prefs_dir).unwrap();
        let text = r#"{"version":9,"analysis":{"a":1}}"#;
        std::fs::write(prefs_dir.join(PREFERENCES_FILE), text).unwrap();
        let saved = save_preferences_block(&settings, &prefs_dir, "toolState", &json!({ "w": 1 }));
        assert_eq!(saved["success"], false);
        assert_eq!(std::fs::read_to_string(prefs_dir.join(PREFERENCES_FILE)).unwrap(), text);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_analysis_block_of_an_old_settings_file_moves_into_the_preferences() {
        let dir = scratch("migrate");
        let settings = dir.join("settings.json");
        std::fs::write(&settings, r#"{"theme":"Dark","analysis":{"optical-eval":{"a":1}}}"#).unwrap();
        let prefs = load_preferences(&settings, &dir.join("Preferences"));
        assert_eq!(prefs["analysis"]["optical-eval"]["a"], 1);
        let after = load_settings(&settings)["settings"].clone();
        assert!(after.get("analysis").is_none());
        assert_eq!(after["theme"], "Dark");
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[cfg(test)]
mod upgrade_tests;
