//! Commands behind the UI's `electronAPI`: settings, preferences, the project tree and the
//! system file manager. The answers are the `{ success, ... }` objects the JavaScript app's
//! main process gave, so the UI code that reads them is the JavaScript app's own.

use super::design::AppState;
use crate::host::catalogs::{Catalogs, SaveMode};
use crate::host::paths::UserPaths;
use crate::host::portable::Places;
use crate::host::projects::{ProjectAliases, Projects};
use crate::host::seed::Seed;
use crate::host::settings;
use serde_json::{Map, Value, json};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[cfg(target_os = "linux")]
mod file_manager;

/// The places of this run, and the design file the system asked the app to open.
pub struct HostState {
    paths: Mutex<UserPaths>,
    project_aliases: ProjectAliases,
    pending_open: PendingOpenFiles,
    /// Set while the data folder moves: one move at a time, whether a move or a reset.
    moving: AtomicBool,
}

#[derive(Default)]
struct PendingOpenFiles(Mutex<Vec<String>>);

impl PendingOpenFiles {
    fn push(&self, file: String) {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).push(file);
    }

    fn take(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

#[cfg(test)]
#[test]
fn open_files_before_and_between_drains_are_delivered_once_in_order() {
    let files = PendingOpenFiles::default();
    files.push("startup.tfs".to_owned());
    files.push("another.tfs".to_owned());
    assert_eq!(files.take(), ["startup.tfs", "another.tfs"]);
    files.push("later.tfs".to_owned());
    assert_eq!(files.take(), ["later.tfs"]);
    assert!(files.take().is_empty());
}

impl HostState {
    /// Reads `settings.json` from the folder of this copy of the exe to find the data folder this
    /// run uses, makes its subfolders, and writes the bundled materials into it on the first run.
    pub fn new(places: &Places, open_file: Option<PathBuf>) -> std::io::Result<Self> {
        let documents = crate::host::paths::documents_dir()?;
        let paths = UserPaths::for_desktop(places.settings_path(), &documents, &places.exe_dir, places.installed);
        if let Some(seed) = Seed::find() {
            let materials = paths.root.join("Materials");
            crate::host::seed::seed_catalogs(&seed, &materials);
            // The mirror takes seconds to unpack and is only needed once the RII browser opens.
            std::thread::spawn(move || {
                let _ = crate::host::seed::seed_rii_mirror(&seed, &materials);
            });
        }
        let pending = open_file.map(|path| path.to_string_lossy().into_owned());
        Ok(Self {
            paths: Mutex::new(paths),
            project_aliases: ProjectAliases::default(),
            pending_open: PendingOpenFiles(Mutex::new(pending.into_iter().collect())),
            moving: AtomicBool::new(false),
        })
    }

    /// Queue the request before notifying the UI. Its first drain also collects requests that
    /// arrived before it could subscribe.
    pub fn deliver_open_file(&self, app: &AppHandle, file: String) {
        self.pending_open.push(file);
        let _ = app.emit("open-file", ());
    }

    pub(crate) fn paths(&self) -> MutexGuard<'_, UserPaths> {
        self.paths.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The Materials folder this run reads catalogs from.
    pub fn materials_dir(&self) -> PathBuf {
        self.paths().root.join("Materials")
    }

    fn projects(&self) -> Projects {
        let paths = self.paths();
        Projects { dir: paths.projects_dir(), aliases: self.project_aliases.clone(), fallback: paths.rejected.is_some() }
    }
}

fn as_map(value: Option<Value>) -> Option<Map<String, Value>> {
    match value {
        Some(Value::Object(map)) => Some(map),
        _ => None,
    }
}

#[tauri::command]
pub fn host_load_settings(state: State<'_, HostState>) -> Value {
    settings::load_settings(&state.paths().settings_path)
}

#[tauri::command]
pub fn host_save_settings(settings: Value, state: State<'_, HostState>) -> Value {
    settings::save_settings(&state.paths().settings_path, &settings)
}

#[tauri::command]
pub fn host_load_preferences(state: State<'_, HostState>) -> Value {
    let paths = state.paths();
    let dir = paths.get("preferences").unwrap_or_default();
    json!({ "success": true, "prefs": settings::load_preferences(&paths.settings_path, &dir) })
}

#[tauri::command]
pub fn host_save_preferences_block(name: String, block: Value, state: State<'_, HostState>) -> Value {
    let paths = state.paths();
    let dir = paths.get("preferences").unwrap_or_default();
    settings::save_preferences_block(&paths.settings_path, &dir, &name, &block)
}

#[tauri::command]
pub fn host_load_folders(last_seen: Option<Value>, state: State<'_, HostState>) -> Value {
    state.projects().load_folders(as_map(last_seen).as_ref())
}

#[tauri::command]
pub fn host_save_design(folder_id: String, design: Value, expected_mtime: Option<f64>, state: State<'_, HostState>) -> Value {
    state.projects().save_design(&folder_id, &design, expected_mtime)
}

#[tauri::command]
pub fn host_take_pending_open_files(state: State<'_, HostState>) -> Vec<String> {
    state.pending_open.take()
}

#[tauri::command]
pub fn host_open_tfs_path(file_path: String, rows: Option<Value>, state: State<'_, HostState>) -> Value {
    state.projects().open_tfs_path(&file_path, as_map(rows).as_ref())
}

/// Asks for a design file and answers as `host_open_tfs_path` does for the file picked.
#[tauri::command]
pub async fn host_import_tfs(app: AppHandle, rows: Option<Value>, state: State<'_, HostState>) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Open Design (.tfs)")
        .add_filter("TFStudio Design", &["tfs"])
        .blocking_pick_file();
    let Some(file) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let path = path.to_string_lossy().into_owned();
    let mut answer = state.projects().open_tfs_path(&path, as_map(rows).as_ref());
    answer["filePath"] = Value::String(path);
    Ok(answer)
}

/// Asks for design files of TFCalc, Essential Macleod or OptiLayer and answers with their text,
/// and the folders that go with them, for the UI to parse.
#[tauri::command]
pub async fn host_import_design_files(app: AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Import Design Files")
        .add_filter("Design files", &["tfd", "dds", "dsg"])
        .add_filter("TFCalc designs", &["tfd"])
        .add_filter("Essential Macleod designs", &["dds"])
        .add_filter("OptiLayer designs", &["dsg"])
        .blocking_pick_files();
    let Some(files) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let paths: Result<Vec<PathBuf>, String> = files.into_iter().map(|f| f.into_path().map_err(|e| e.to_string())).collect();
    Ok(crate::host::design_import::read_design_files(&paths?))
}

/// Asks for an Essential Macleod materials folder the program did not record.
#[tauri::command]
pub async fn host_pick_macleod_database(app: AppHandle) -> Result<Value, String> {
    let picked = app.dialog().file().set_title("Essential Macleod Materials Database").blocking_pick_folder();
    let Some(folder) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    Ok(crate::host::design_import::picked_macleod_database(&path))
}

#[tauri::command]
pub fn host_delete_item(
    folder_id: String,
    item_name: String,
    design_id: Option<String>,
    options: Option<Value>,
    state: State<'_, HostState>,
) -> Value {
    let permanent = options.as_ref().and_then(|o| o.get("permanent")).and_then(Value::as_bool).unwrap_or(false);
    state.projects().delete_item(&folder_id, &item_name, design_id.as_deref(), permanent)
}

#[tauri::command]
pub fn host_rename_item(
    folder_id: String,
    old_name: String,
    new_name: String,
    design_id: Option<String>,
    expected_mtime: Option<f64>,
    state: State<'_, HostState>,
) -> Value {
    state.projects().rename_item(&folder_id, &old_name, &new_name, design_id.as_deref(), expected_mtime)
}

#[tauri::command]
pub fn host_move_item(
    from_folder_id: String,
    to_folder_id: String,
    item_name: String,
    design_id: Option<String>,
    state: State<'_, HostState>,
) -> Value {
    state.projects().move_item(&from_folder_id, &to_folder_id, &item_name, design_id.as_deref())
}

#[tauri::command]
pub fn host_create_folder(folder_id: String, state: State<'_, HostState>) -> Value {
    state.projects().create_folder(&folder_id)
}

#[tauri::command]
pub fn host_rename_folder(old_id: String, new_id: String, state: State<'_, HostState>) -> Value {
    state.projects().rename_folder(&old_id, &new_id)
}

#[tauri::command]
pub fn host_delete_folder(folder_id: String, options: Option<Value>, state: State<'_, HostState>) -> Value {
    let permanent = options.as_ref().and_then(|o| o.get("permanent")).and_then(Value::as_bool).unwrap_or(false);
    state.projects().delete_folder(&folder_id, permanent)
}

/// Shows a design file, selected in its folder, in the system file manager; with no design
/// name, opens the project folder itself.
#[tauri::command]
pub async fn host_show_in_folder(
    folder_id: String,
    item_name: Option<String>,
    state: State<'_, HostState>,
) -> Result<Value, String> {
    let path = match state.projects().path_to_show(&folder_id, item_name.as_deref()) {
        Ok(path) => path,
        Err(error) => return Ok(json!({ "success": false, "error": error })),
    };
    if !path.exists() {
        let missing = if item_name.is_some() { "File not found" } else { "Folder does not exist" };
        return Ok(json!({ "success": false, "error": missing }));
    }
    let result = tauri::async_runtime::spawn_blocking(move || reveal(&path, item_name.is_some()))
        .await
        .map_err(|error| error.to_string())?;
    Ok(match result {
        Ok(()) => json!({ "success": true }),
        Err(error) => json!({ "success": false, "error": error.to_string() }),
    })
}

#[cfg(windows)]
fn reveal(path: &std::path::Path, select: bool) -> std::io::Result<()> {
    use std::{ffi::OsString, os::windows::process::CommandExt};

    // Explorer treats unquoted commas as separators, including the one after /select.
    let mut argument = OsString::new();
    if select {
        argument.push("/select,");
    }
    argument.push("\"");
    argument.push(path);
    argument.push("\"");

    // explorer.exe exits with 1 even when it opened the folder, so the status is not read.
    std::process::Command::new("explorer.exe")
        .raw_arg(argument)
        .spawn()
        .map(|_| ())
}

#[cfg(target_os = "linux")]
use file_manager::reveal;

#[cfg(target_os = "macos")]
fn reveal(path: &std::path::Path, select: bool) -> std::io::Result<()> {
    finder_open(path, select).spawn().map(|_| ())
}

#[cfg(any(test, target_os = "macos"))]
fn finder_open(path: &std::path::Path, select: bool) -> std::process::Command {
    let mut command = std::process::Command::new("/usr/bin/open");
    if select {
        command.arg("-R");
    }
    command.arg(path);
    command
}

#[cfg(test)]
#[test]
fn finder_selects_a_design_and_opens_a_project_folder() {
    use std::{ffi::OsStr, path::Path};

    let file = Path::new("/Users/test/Film Projects/Mirror.tfs");
    let reveal = finder_open(file, true);
    assert_eq!(reveal.get_program(), OsStr::new("/usr/bin/open"));
    assert!(reveal.get_args().eq([OsStr::new("-R"), file.as_os_str()]));

    let folder = file.parent().unwrap();
    let open = finder_open(folder, false);
    assert_eq!(open.get_program(), OsStr::new("/usr/bin/open"));
    assert!(open.get_args().eq([folder.as_os_str()]));
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn reveal(path: &std::path::Path, select: bool) -> std::io::Result<()> {
    let target = if select { path.parent().unwrap_or(path) } else { path };
    std::process::Command::new("xdg-open").arg(target).spawn().map(|_| ())
}

/// The data folder and its subfolders, for the Data folder pane of Preferences.
#[tauri::command]
pub fn host_list_user_paths(state: State<'_, HostState>) -> Value {
    json!({ "success": true, "folders": state.paths().list() })
}

/// What startup found about the data folder that the user is told: the chosen folder that was
/// not found or could not be used while the default is in use. Given once.
#[tauri::command]
pub fn host_take_data_folder_notices(state: State<'_, HostState>) -> Value {
    Value::Array(state.paths().take_notices())
}

/// Asks for a folder to move the data to; it only picks, the move is `host_set_user_path`.
#[tauri::command]
pub async fn host_choose_user_path(app: AppHandle, state: State<'_, HostState>) -> Result<Value, String> {
    let start = state.paths().root.clone();
    let picked = app.dialog().file().set_directory(start).blocking_pick_folder();
    let Some(folder) = picked else { return Ok(json!({ "success": true, "canceled": true })) };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    Ok(json!({ "success": true, "path": path.to_string_lossy() }))
}

/// Moves the data folder to `dir`, and reads the catalogs of the new place for the analyses.
#[tauri::command]
pub async fn host_set_user_path(
    dir: String,
    state: State<'_, HostState>,
    app_state: State<'_, crate::commands::design::AppState>,
) -> Result<Value, String> {
    if state.moving.swap(true, Ordering::SeqCst) {
        return Ok(json!({ "success": false, "error": "data folder move already in progress" }));
    }
    let answer = crate::host::data_folder::set_root(&state.paths, std::path::Path::new(&dir));
    state.moving.store(false, Ordering::SeqCst);
    app_state.load_catalogs(&state.materials_dir());
    Ok(answer)
}

/// Puts the data folder back to `Documents\TFStudio`.
#[tauri::command]
pub async fn host_reset_user_path(
    state: State<'_, HostState>,
    app_state: State<'_, crate::commands::design::AppState>,
) -> Result<Value, String> {
    if state.moving.swap(true, Ordering::SeqCst) {
        return Ok(json!({ "success": false, "error": "data folder move already in progress" }));
    }
    let answer = crate::host::data_folder::reset_root(&state.paths);
    state.moving.store(false, Ordering::SeqCst);
    app_state.load_catalogs(&state.materials_dir());
    Ok(answer)
}

/// The paths guard serializes library edits across windows and with the start of a data move.
fn with_script_library<T>(
    window: &tauri::WebviewWindow,
    state: &HostState,
    run: impl FnOnce(&std::path::Path) -> Result<T, String>,
) -> Result<T, String> {
    if !crate::main_window::is_main_app_page(window) {
        return Err("unavailable".into());
    }
    let paths = state.paths();
    if state.moving.load(Ordering::SeqCst) {
        return Err("unavailable".into());
    }
    run(&paths.get("scripts").ok_or("unavailable")?)
}

#[tauri::command]
pub async fn script_console_library(
    window: tauri::WebviewWindow,
    state: State<'_, HostState>,
    request: crate::host::scripts::Request,
) -> Result<Value, String> {
    with_script_library(&window, &state, |dir| request.execute(dir))
}

#[tauri::command]
pub async fn script_console_reveal(
    window: tauri::WebviewWindow,
    state: State<'_, HostState>,
    name: String,
) -> Result<(), String> {
    let path = with_script_library(&window, &state, |dir| {
        crate::host::scripts::path_to_show(dir, &name)
    })?;
    tauri::async_runtime::spawn_blocking(move || reveal(&path, true))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/// Opens the data folder, or one of its subfolders, in the file manager.
#[tauri::command]
pub fn host_reveal_user_path(key: Option<String>, state: State<'_, HostState>) -> Value {
    let path = match key {
        Some(key) => state.paths().get(&key),
        None => Some(state.paths().root.clone()),
    };
    let Some(path) = path else {
        return json!({ "success": false, "error": "No such folder." });
    };
    match reveal(&path, false) {
        Ok(()) => json!({ "success": true }),
        Err(error) => json!({ "success": false, "error": error.to_string() }),
    }
}

fn catalogs_of(state: &HostState) -> Catalogs {
    Catalogs { dir: state.materials_dir() }
}

fn reload_catalogs(source: Catalogs, app_state: &AppState, analysis_override: Option<PathBuf>) -> Value {
    let response = source.load_all();
    if let Some(path) = analysis_override {
        app_state.load_catalogs(&path);
    } else {
        // Use the same records for native analysis and the renderer so a
        // refresh cannot mix current catalog data with the startup snapshot.
        let mut analysis_catalogs = tf_materials::Catalogs::default();
        for value in response["catalogs"].as_object().into_iter().flat_map(Map::values) {
            if let Ok(catalog) = tf_materials::Catalog::from_value(value.clone()) {
                analysis_catalogs.insert(catalog);
            }
        }
        app_state.session().set_catalogs(Arc::new(analysis_catalogs));
    }
    response
}

#[tauri::command]
pub fn host_load_catalogs(state: State<'_, HostState>, app_state: State<'_, AppState>) -> Value {
    let paths = state.paths();
    let source = Catalogs { dir: paths.root.join("Materials") };
    reload_catalogs(source, &app_state, crate::desktop::analysis_materials_override())
}

#[cfg(test)]
#[test]
fn a_catalog_reload_replaces_the_material_used_in_native_spectra() {
    let dir = std::env::temp_dir().join(format!("tf-refresh-catalogs-{}", std::process::id()));
    let user = dir.join("user");
    std::fs::create_dir_all(&user).unwrap();
    let file = user.join("lab.catalog.json");
    let state = AppState::default();
    for (index, expected) in [(1.5, 0.04), (2.0, 1.0 / 9.0)] {
        let glass = json!({"id": "Glass", "name": "Glass", "formulaNum": 102, "coefficients": [index]});
        let catalog = json!({"id": "lab", "name": "Lab", "source": "user", "uid": "same-uid",
            "materials": {"Glass": glass}});
        std::fs::write(&file, catalog.to_string()).unwrap();
        let refreshed = reload_catalogs(Catalogs { dir: dir.clone() }, &state, None);
        assert_eq!(refreshed["catalogs"]["lab"], catalog);
        assert_catalog_reflectance(&state, expected);
    }
    std::fs::remove_file(file).unwrap();
    std::fs::remove_dir(user).unwrap();
    std::fs::remove_dir(dir).unwrap();
}

#[cfg(test)]
fn assert_catalog_reflectance(state: &AppState, expected: f64) {
    let payload = json!({
        "designs": [{"name": "Uncoated glass", "incidentMedium": "builtin:Air",
            "substrate": {"material": "lab:Glass", "thickness": 1},
            "materials": {"lab:Glass": {"id": "Glass", "name": "Glass", "catalogUid": "same-uid",
                "formulaNum": 102, "coefficients": [1.5]}}}],
        "params": {"lambdas": [550]}, "evalModes": ["front"],
    });
    let catalogs = state.session().catalogs().cloned();
    let spectrum = crate::analysis::evaluate("opticalSpectra", payload, catalogs).unwrap();
    let reflected = spectrum[0]["series"][0]["R"][0].as_f64().unwrap();
    assert!((reflected - expected).abs() < 1e-12, "expected R={expected}, got R={reflected}");
}

#[cfg(test)]
#[test]
fn saving_and_deleting_a_catalog_update_native_spectra_without_refreshing() {
    let dir = std::env::temp_dir().join(format!("tf-save-catalog-{}", std::process::id()));
    let source = Catalogs { dir: dir.clone() };
    let state = AppState::default();
    let mut catalog = json!({"id": "lab", "name": "Lab", "source": "user", "uid": "same-uid",
        "materials": {"Glass": {"id": "Glass", "name": "Glass", "formulaNum": 102, "coefficients": [1.5]}}});
    assert_eq!(source.save(&catalog, None, SaveMode::Edit)["success"], true);
    reload_catalogs(Catalogs { dir: dir.clone() }, &state, None);
    assert_catalog_reflectance(&state, 0.04);

    catalog["materials"]["Glass"]["coefficients"][0] = json!(2.0);
    let refused = save_catalog(&source, &catalog, Some(-1.0), SaveMode::Edit, Some(&state));
    assert_eq!(refused["error"], "changed-on-disk");
    assert_catalog_reflectance(&state, 0.04);
    let saved = save_catalog(&source, &catalog, refused["mtime"].as_f64(), SaveMode::Edit, Some(&state));
    assert_eq!(saved["success"], true);
    assert_catalog_reflectance(&state, 1.0 / 9.0);

    assert_eq!(delete_catalog(&source, "lab", true, Some(&state))["success"], true);
    assert_catalog_reflectance(&state, 0.04);
    std::fs::remove_dir(dir.join("user")).unwrap();
    std::fs::remove_dir(dir).unwrap();
}

fn edit_analysis_catalogs(app_state: &AppState, edit: impl FnOnce(&mut tf_materials::Catalogs)) {
    let mut session = app_state.session();
    let mut catalogs = session.catalogs().map(|catalogs| (**catalogs).clone()).unwrap_or_default();
    edit(&mut catalogs);
    session.set_catalogs(Arc::new(catalogs));
}

fn save_catalog(source: &Catalogs, catalog: &Value, expected_mtime: Option<f64>, mode: SaveMode, app_state: Option<&AppState>) -> Value {
    let answer = source.save(catalog, expected_mtime, mode);
    if let Some(app_state) = app_state {
        let saved = if answer["success"] == true {
            source.read_saved(catalog)
        } else {
            // The renderer may adopt this disk version after declining to overwrite it.
            answer.get("catalog").cloned()
        };
        if let Some(saved) = saved.and_then(|value| tf_materials::Catalog::from_value(value).ok()) {
            edit_analysis_catalogs(app_state, |catalogs| catalogs.insert(saved));
        }
    }
    answer
}

#[tauri::command]
pub fn host_save_catalog(
    catalog: Value, expected_mtime: Option<f64>, mode: Option<SaveMode>,
    state: State<'_, HostState>, app_state: State<'_, AppState>,
) -> Value {
    let paths = state.paths();
    let source = Catalogs { dir: paths.root.join("Materials") };
    let analysis = crate::desktop::analysis_materials_override().is_none().then_some(&*app_state);
    save_catalog(&source, &catalog, expected_mtime, mode.unwrap_or_default(), analysis)
}

#[tauri::command]
pub(crate) fn host_record_agf_source(
    id: String, uid: String, source: crate::host::catalogs::agf_sources::AgfSource, state: State<'_, HostState>,
) -> Result<(), String> {
    crate::host::catalogs::agf_sources::remember(&state.materials_dir().join("agf"), &id, &uid, &source)
        .map_err(|e| e.to_string())
}

fn delete_catalog(source: &Catalogs, id: &str, permanent: bool, app_state: Option<&AppState>) -> Value {
    let answer = source.delete(id, permanent);
    if let Some(app_state) = app_state
        && answer["success"] == true
    {
        edit_analysis_catalogs(app_state, |catalogs| catalogs.remove(id));
    }
    answer
}

#[tauri::command]
pub fn host_delete_catalog(
    catalog_id: String, options: Option<Value>, state: State<'_, HostState>, app_state: State<'_, AppState>,
) -> Value {
    let permanent = options.as_ref().and_then(|o| o.get("permanent")).and_then(Value::as_bool).unwrap_or(false);
    let paths = state.paths();
    let source = Catalogs { dir: paths.root.join("Materials") };
    let analysis = crate::desktop::analysis_materials_override().is_none().then_some(&*app_state);
    delete_catalog(&source, &catalog_id, permanent, analysis)
}

#[tauri::command]
pub fn host_catalogs_dir(state: State<'_, HostState>) -> String {
    state.materials_dir().to_string_lossy().into_owned()
}

#[tauri::command]
pub fn host_scan_agf_dir(state: State<'_, HostState>) -> Value {
    catalogs_of(&state).scan_agf_dir()
}

/// Asks for a Zemax glass catalog and answers with its text for the UI to parse.
#[tauri::command]
pub async fn host_import_catalog_agf(app: AppHandle, state: State<'_, HostState>) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Import Zemax Glass Catalog (.agf)")
        .add_filter("Zemax Glass Catalog", &["agf", "AGF"])
        .blocking_pick_file();
    let Some(file) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    Ok(catalogs_of(&state).read_agf(&path))
}

/// Asks for material files from TFCalc, Essential Macleod or OptiLayer and answers with their
/// text for the UI to parse.
#[tauri::command]
pub async fn host_import_material_files(app: AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Import Material Files")
        .add_filter("Material files", &["mat", "tfx", "mtx", "lm", "sub"])
        .add_filter("TFCalc materials", &["mat"])
        .add_filter("Essential Macleod materials", &["tfx", "mtx"])
        .add_filter("OptiLayer materials", &["lm", "sub"])
        .blocking_pick_files();
    let Some(files) = picked else { return Ok(json!({ "success": false, "canceled": true })) };
    let paths: Result<Vec<PathBuf>, String> = files.into_iter().map(|f| f.into_path().map_err(|e| e.to_string())).collect();
    Ok(crate::host::catalogs::read_material_files(&paths?))
}

/// A page of RefractiveIndex.info fetched over HTTPS and parsed.
#[tauri::command]
pub async fn host_rii_fetch_yaml(url: String) -> Value {
    tauri::async_runtime::spawn_blocking(move || crate::host::rii::fetch_yaml(&url))
        .await
        .unwrap_or_else(|e| json!({ "success": false, "error": e.to_string() }))
}

/// A page of the offline mirror, parsed.
#[tauri::command]
pub fn host_rii_read_local(relative_path: String, state: State<'_, HostState>) -> Value {
    crate::host::rii::read_local(&crate::host::rii::mirror_dir(&state.materials_dir()), &relative_path)
}

/// Caches a fetched page in the offline mirror.
#[tauri::command]
pub fn host_rii_write_local(relative_path: String, text: String, state: State<'_, HostState>) -> Value {
    crate::host::rii::write_local(&crate::host::rii::mirror_dir(&state.materials_dir()), &relative_path, &text)
}

/// How old the offline mirror is and where it came from.
#[tauri::command]
pub fn host_rii_status(state: State<'_, HostState>) -> Value {
    crate::host::rii::status(&crate::host::rii::mirror_dir(&state.materials_dir()))
}

/// Replaces the offline mirror with the latest database from GitHub, reporting its phases on the
/// `rii:update-progress` event.
#[tauri::command]
pub async fn host_rii_update(app: AppHandle, state: State<'_, HostState>) -> Result<Value, String> {
    let mirror = crate::host::rii::mirror_dir(&state.materials_dir());
    tauri::async_runtime::spawn_blocking(move || {
        crate::host::rii::update(&mirror, &|event| {
            let _ = app.emit("rii:update-progress", event);
        })
    })
    .await
    .map_err(|e| e.to_string())
}

/// Runs a named analysis on a payload that carries a design: what the windows ask for as
/// `useAnalysisEvaluation`. An operation the backend does not have yet is refused by name.
#[tauri::command]
pub async fn host_analysis_evaluate(
    operation: String,
    payload: Value,
    state: State<'_, crate::commands::design::AppState>,
) -> Result<Value, String> {
    let catalogs = state.session().catalogs().cloned();
    if matches!(operation.as_str(),
        "edgeSearchRun" | "monitoringRun" | "monitoringPlan" | "monitoringPreview" |
        "pulseAnalysisRun" | "plotPointsRun" | "fieldMap" | "monteCarloRun" | "monteCarloView"
    ) {
        return tauri::async_runtime::spawn_blocking(move || crate::analysis::evaluate(&operation, payload, catalogs))
            .await.map_err(|error| error.to_string())?;
    }
    crate::analysis::evaluate(&operation, payload, catalogs)
}

fn external_url(value: &str) -> Result<tauri::Url, String> {
    if value.chars().any(char::is_control) {
        return Err("The address contains control characters.".into());
    }
    let url = tauri::Url::parse(value).map_err(|error| error.to_string())?;
    let allowed = match url.scheme() {
        "http" | "https" => url.has_host(),
        "mailto" => url.cannot_be_a_base() && !url.path().is_empty(),
        _ => false,
    };
    allowed
        .then_some(url)
        .ok_or_else(|| "Only web and email addresses are opened.".into())
}

/// Opens a web address or a draft email with its default handler.
#[tauri::command]
pub fn host_open_external(url: String) -> Result<(), String> {
    open_external_url(&external_url(&url)?)
}

#[cfg(windows)]
fn open_external_url(url: &tauri::Url) -> Result<(), String> {
    use windows::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    use windows::core::{PCWSTR, w};

    let address: Vec<u16> = url.as_str().encode_utf16().chain(Some(0)).collect();
    // SAFETY: the address is NUL terminated and remains live for the call.
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(address.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    let status = result.0 as isize;
    if status <= 32 {
        return Err(format!("Could not open the address (ShellExecuteW returned {status})."));
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_external_url(url: &tauri::Url) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let opener = "/usr/bin/open";
    #[cfg(not(target_os = "macos"))]
    let opener = if url.scheme() == "mailto" {
        "xdg-email"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(url.as_str())
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
#[test]
fn external_open_accepts_only_web_addresses_and_mail_drafts() {
    let draft = "mailto:coatings@example.test?subject=Film&body=One%0D%0ATwo";
    assert_eq!(external_url(draft).unwrap().as_str(), draft);
    assert!(external_url("https://example.test/").is_ok());
    for rejected in [
        "file:///tmp/file",
        "javascript:alert(1)",
        "mailto:",
        "mailto://example.test/path",
        "mailto:coatings@example.test\n",
    ] {
        assert!(external_url(rejected).is_err(), "{rejected:?} should be refused");
    }
}

#[tauri::command]
pub fn host_open_help(
    anchor: Option<String>,
    locale: Option<String>,
    manual: State<'_, crate::host::manual::Manual>,
) -> Result<String, String> {
    let url = manual.url(anchor.as_deref().unwrap_or("index"), locale.as_deref().unwrap_or("en"));
    host_open_external(url.clone())?;
    Ok(url)
}

#[tauri::command]
pub async fn host_check_for_updates(app: AppHandle) -> Result<Value, String> {
    let current = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || crate::host::updates::check(&current))
        .await
        .map_err(|error| error.to_string())
}

/// Opens the developer tools of the main window, or closes them where they are open. Every build
/// has them (the `devtools` feature of tauri), so a white window can be looked into in the release
/// exe too. WebView2 can neither close them nor say whether they are open, so on Windows this
/// opens them, or brings them forward, and they close from their own window.
#[tauri::command]
pub fn host_toggle_devtools(app: AppHandle) {
    let Some(main) = app.get_webview_window(crate::float_windows::MAIN_LABEL) else {
        return;
    };
    if main.is_devtools_open() {
        main.close_devtools();
    } else {
        main.open_devtools();
    }
}
