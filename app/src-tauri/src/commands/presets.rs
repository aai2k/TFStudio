//! Commands behind the UI's `electronAPI` for the presets the windows keep (merit functions,
//! qualifiers, coatings, custom integrals) and the text files of measured spectra. The answers
//! are the `{ success, ... }` objects the JavaScript app's main process gave.

use crate::commands::host::HostState;
use crate::host::presets::{self, Store};
use crate::host::report_files;
use serde_json::{Value, json};
use std::path::PathBuf;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

fn directory(state: &HostState, key: &str) -> PathBuf {
    state.paths().get(key).unwrap_or_default()
}

/// The store a name from the UI says, with the folder it keeps its files in; the answer for a
/// name that is none.
fn store(name: &str, state: &HostState) -> Result<(Store, PathBuf), Value> {
    match Store::from_name(name) {
        Some(found) => Ok((found, directory(state, found.directory_key()))),
        None => Err(json!({ "success": false, "error": format!("There is no preset store called {name}.") })),
    }
}

fn flag(options: &Option<Value>, name: &str) -> bool {
    options.as_ref().and_then(|o| o.get(name)).and_then(Value::as_bool).unwrap_or(false)
}

#[tauri::command]
pub fn host_preset_list(store_name: String, state: State<'_, HostState>) -> Value {
    match store(&store_name, &state) {
        Ok((found, dir)) => presets::list(&dir, found),
        Err(answer) => answer,
    }
}

#[tauri::command]
pub fn host_preset_load(store_name: String, name: String, state: State<'_, HostState>) -> Value {
    match store(&store_name, &state) {
        Ok((found, dir)) => presets::load(&dir, found, &name),
        Err(answer) => answer,
    }
}

#[tauri::command]
pub fn host_preset_save(
    store_name: String,
    preset: Value,
    options: Option<Value>,
    state: State<'_, HostState>,
) -> Value {
    match store(&store_name, &state) {
        Ok((found, dir)) => presets::save(&dir, found, &preset, flag(&options, "overwrite")),
        Err(answer) => answer,
    }
}

#[tauri::command]
pub fn host_preset_delete(
    store_name: String,
    name: String,
    options: Option<Value>,
    state: State<'_, HostState>,
) -> Value {
    match store(&store_name, &state) {
        Ok((found, dir)) => presets::delete(&dir, found, &name, flag(&options, "permanent")),
        Err(answer) => answer,
    }
}

#[tauri::command]
pub fn host_report_list_presets(state: State<'_, HostState>) -> Value {
    report_files::list(&directory(&state, "reportPresets"))
}

#[tauri::command]
pub fn host_report_load_preset(name: String, state: State<'_, HostState>) -> Value {
    report_files::load(&directory(&state, "reportPresets"), &name)
}

#[tauri::command]
pub fn host_report_save_preset(preset: Value, state: State<'_, HostState>) -> Value {
    report_files::save(&directory(&state, "reportPresets"), &preset)
}

#[tauri::command]
pub fn host_report_delete_preset(name: String, state: State<'_, HostState>) -> Value {
    report_files::delete(&directory(&state, "reportPresets"), &name)
}

#[tauri::command]
pub fn host_report_load_branding(state: State<'_, HostState>) -> Value {
    report_files::load_branding(&directory(&state, "branding"))
}

#[tauri::command]
pub fn host_report_save_branding(branding: Value, state: State<'_, HostState>) -> Value {
    report_files::save_branding(&directory(&state, "branding"), &branding)
}

#[tauri::command]
pub fn host_integrals_load_all(state: State<'_, HostState>) -> Value {
    presets::integrals_load_all(&directory(&state, "integrals"))
}

#[tauri::command]
pub fn host_integrals_save(preset: Value, state: State<'_, HostState>) -> Value {
    presets::integrals_save(&directory(&state, "integrals"), &preset)
}

#[tauri::command]
pub fn host_integrals_delete(key: String, state: State<'_, HostState>) -> Value {
    presets::integrals_delete(&directory(&state, "integrals"), &key)
}

/// Asks for a spectrum text file and reads it, whatever encoding wrote it.
#[tauri::command]
pub async fn host_spectrum_pick_file(app: AppHandle, multiple: Option<bool>) -> Result<Value, String> {
    let dialog = app
        .dialog()
        .file()
        .set_title("Import Measured Spectrum")
        .add_filter("Spectrum Text Files", &["csv", "txt", "asc", "prn", "dx", "jdx", "dat", "tsv"])
        .add_filter("All Files", &["*"]);
    if multiple == Some(true) {
        let Some(files) = dialog.blocking_pick_files() else {
            return Ok(json!({ "success": false, "canceled": true }));
        };
        let results: Vec<_> = files.into_iter().map(|file| match file.into_path() {
            Ok(path) => {
                let mut result = presets::read_spectrum_file(&path);
                result["fileName"] = json!(path.file_name().map(|name| name.to_string_lossy()));
                result
            }
            Err(error) => json!({ "success": false, "error": error.to_string() }),
        }).collect();
        return Ok(json!({ "success": true, "files": results }));
    }
    let picked = dialog.blocking_pick_file();
    let Some(file) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    Ok(presets::read_spectrum_file(&path))
}

/// Opens a VS Code JSON or JSONC colour theme for the appearance settings.
#[tauri::command]
pub async fn host_import_vscode_theme(app: AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Import VS Code Theme")
        .add_filter("VS Code Theme", &["json", "jsonc"])
        .blocking_pick_file();
    let Some(file) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|error| error.to_string())?;
    Ok(presets::read_spectrum_file(&path))
}

/// Asks for a coating file of Zemax (COATING.DAT, which Zemax writes in UTF-16) and reads it,
/// starting in the folder Zemax keeps its coatings in when there is one.
#[tauri::command]
pub async fn host_zemax_pick_coating_file(app: AppHandle) -> Result<Value, String> {
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Import Zemax Coating File (COATING.DAT)")
        .add_filter("Zemax Coating File", &["dat", "DAT"])
        .add_filter("All Files", &["*"]);
    let zemax = std::env::var_os("USERPROFILE")
        .map(|home| PathBuf::from(home).join("Documents").join("Zemax").join("Coatings"))
        .filter(|dir| dir.is_dir());
    if let Some(dir) = zemax {
        dialog = dialog.set_directory(dir);
    }
    let Some(file) = dialog.blocking_pick_file() else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    Ok(presets::read_spectrum_file(&path))
}

/// Asks where to save a Zemax coating file and writes `text` as UTF-8.
#[tauri::command]
pub async fn host_zemax_save_coating_file(
    text: String,
    suggested_name: Option<String>,
    app: AppHandle,
) -> Result<Value, String> {
    save_text(&app, text, "Export Zemax Coating File", suggested_name.unwrap_or_else(|| "COATING.DAT".to_owned()),
        &[("Zemax Coating File", &["dat"])])
}

/// Asks for a CODE V coating (a `.seq` command file or a `.mul` file) and reads it.
#[tauri::command]
pub async fn host_codev_pick_coating_file(app: AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Import CODE V Coating (.seq, .mul)")
        .add_filter("CODE V Coating", &["seq", "mul", "SEQ", "MUL"])
        .add_filter("CODE V Sequence File", &["seq", "SEQ"])
        .add_filter("CODE V MUL File", &["mul", "MUL"])
        .add_filter("All Files", &["*"])
        .blocking_pick_file();
    let Some(file) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    Ok(presets::read_spectrum_file(&path))
}

/// Asks where to save a CODE V coating and writes `text` as UTF-8.
#[tauri::command]
pub async fn host_codev_save_coating_file(
    text: String,
    suggested_name: Option<String>,
    app: AppHandle,
) -> Result<Value, String> {
    save_text(&app, text, "Export CODE V Coating", suggested_name.unwrap_or_else(|| "coating.seq".to_owned()),
        &[("CODE V Sequence File", &["seq"])])
}

#[tauri::command]
pub async fn host_coating_pack(
    text: String,
    suggested_name: String,
    title: String,
    app: AppHandle,
) -> Result<Value, String> {
    save_text(&app, text, &title, suggested_name, &[("JSON", &["json"])])
}

/// The save dialog and one UTF-8 write: the answer is `{ success, filePath }`, `canceled` when the
/// dialog is dismissed, or the error. Nothing to write is refused before the dialog opens.
fn save_text(
    app: &AppHandle,
    text: String,
    title: &str,
    name: String,
    filters: &[(&str, &[&str])],
) -> Result<Value, String> {
    if text.is_empty() {
        return Ok(json!({ "success": false, "error": "Nothing to write" }));
    }
    let mut dialog = app.dialog().file().set_title(title).set_file_name(name);
    for (label, extensions) in filters {
        dialog = dialog.add_filter(*label, extensions);
    }
    let Some(file) = dialog.blocking_save_file() else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    Ok(presets::write_text_file(&path, &text))
}

/// Asks where to save `text` and writes it as UTF-8.
#[tauri::command]
pub async fn host_spectrum_save_file(
    text: String,
    suggested_name: Option<String>,
    app: AppHandle,
) -> Result<Value, String> {
    if text.is_empty() {
        return Ok(json!({ "success": false, "error": "Nothing to write" }));
    }
    let picked = app
        .dialog()
        .file()
        .set_title("Export Spectrum (CSV)")
        .set_file_name(suggested_name.unwrap_or_else(|| "spectrum.csv".to_owned()))
        .add_filter("CSV", &["csv"])
        .add_filter("JCAMP-DX", &["dx", "jdx"])
        .add_filter("Text", &["txt"])
        .blocking_save_file();
    let Some(file) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    Ok(presets::write_text_file(&path, &text))
}
