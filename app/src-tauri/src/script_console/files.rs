use super::{Language, allowed};
use crate::host::{paths::write_file_atomic, text::decode_text};
use serde_json::{Value, json};
use std::{fs, path::Path};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

fn filename(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

#[tauri::command]
pub async fn script_console_open(window: WebviewWindow) -> Result<Value, String> {
    if !allowed(&window) {
        return Ok(json!({ "success": false, "canceled": true }));
    }
    let file = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Open Script")
        .add_filter("Scripts", &["js", "py"])
        .add_filter("JavaScript", &["js"])
        .add_filter("Python", &["py"])
        .add_filter("All Files", &["*"])
        .blocking_pick_file();
    let Some(file) = file else {
        return Ok(json!({ "success": false, "canceled": true }));
    };
    let path = file.into_path().map_err(|error| error.to_string())?;
    Ok(match fs::read(&path) {
        Ok(bytes) => {
            json!({ "success": true, "text": decode_text(&bytes), "fileName": filename(&path), "filePath": path })
        }
        Err(error) => json!({ "success": false, "error": error.to_string() }),
    })
}

#[tauri::command]
pub async fn script_console_save(
    window: WebviewWindow,
    text: String,
    suggested_name: String,
    language: Language,
) -> Result<Value, String> {
    if !allowed(&window) {
        return Ok(json!({ "success": false, "canceled": true }));
    }
    let (filter, extension) = match language {
        Language::JavaScript => ("JavaScript", "js"),
        Language::Python => ("Python", "py"),
    };
    let suggested = Path::new(&suggested_name);
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Save Script")
        .set_file_name(filename(suggested))
        .add_filter(filter, &[extension]);
    if let Some(folder) = suggested
        .parent()
        .filter(|folder| folder.is_absolute() && folder.is_dir())
    {
        dialog = dialog.set_directory(folder);
    }
    let file = dialog.blocking_save_file();
    let Some(file) = file else {
        return Ok(json!({ "success": false, "canceled": true }));
    };
    let path = file.into_path().map_err(|error| error.to_string())?;
    Ok(match write_file_atomic(&path, text.as_bytes()) {
        Ok(()) => json!({ "success": true, "filePath": path, "fileName": filename(&path) }),
        Err(error) => json!({ "success": false, "error": error.to_string() }),
    })
}

#[tauri::command]
pub async fn script_console_choose_python(window: WebviewWindow) -> Result<Value, String> {
    if !allowed(&window) {
        return Ok(json!({ "canceled": true }));
    }
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Python");
    if cfg!(windows) {
        dialog = dialog.add_filter("Python", &["exe"]);
    }
    let Some(file) = dialog.blocking_pick_file() else {
        return Ok(json!({ "canceled": true }));
    };
    let path = file.into_path().map_err(|error| error.to_string())?;
    Ok(json!({ "path": path }))
}
