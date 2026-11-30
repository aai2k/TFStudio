//! Commands behind the UI's `electronAPI`: settings, preferences, the project tree and the
//! system file manager. The answers are the `{ success, ... }` objects the JavaScript app's
//! main process gave, so the UI code that reads them is the JavaScript app's own.

use crate::host::paths::UserPaths;
use crate::host::portable::Places;
use crate::host::projects::{ProjectAliases, Projects};
use crate::host::seed::Seed;
use crate::host::settings;
use serde_json::{Map, Value, json};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// The places of this run, and the design file the system asked the app to open.
pub struct HostState {
    paths: Mutex<UserPaths>,
    project_aliases: ProjectAliases,
    pending_open: Mutex<Option<String>>,
    /// Set once the UI has asked for the design file of the start: a design file that a later
    /// start hands over goes to it as an event from then on.
    open_files_to_ui: AtomicBool,
    /// Set while the data folder moves: one move at a time, whether a move or a reset.
    moving: AtomicBool,
}

impl HostState {
    /// Reads `settings.json` from the folder of this copy of the exe to find the data folder this
    /// run uses, makes its subfolders, and writes the bundled materials into it on the first run.
    pub fn new(places: &Places) -> std::io::Result<Self> {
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
        let pending = std::env::args_os()
            .skip(1)
            .map(PathBuf::from)
            .find(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("tfs")))
            .map(|p| p.to_string_lossy().into_owned());
        Ok(Self {
            paths: Mutex::new(paths),
            project_aliases: ProjectAliases::default(),
            pending_open: Mutex::new(pending),
            open_files_to_ui: AtomicBool::new(false),
            moving: AtomicBool::new(false),
        })
    }

    /// A design file another start of the app asked this one to open: sent to the UI when it is
    /// listening, else kept for it to take when it asks for the file of the start.
    pub fn deliver_open_file(&self, app: &AppHandle, file: String) {
        if self.open_files_to_ui.load(Ordering::SeqCst) {
            let _ = app.emit("open-file", file);
        } else {
            *self.pending_open.lock().unwrap_or_else(PoisonError::into_inner) = Some(file);
        }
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
pub fn host_take_pending_open_file(state: State<'_, HostState>) -> Option<String> {
    state.open_files_to_ui.store(true, Ordering::SeqCst);
    state.pending_open.lock().unwrap_or_else(PoisonError::into_inner).take()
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
pub fn host_show_in_folder(folder_id: String, item_name: Option<String>, state: State<'_, HostState>) -> Value {
    let path = match state.projects().path_to_show(&folder_id, item_name.as_deref()) {
        Ok(path) => path,
        Err(error) => return json!({ "success": false, "error": error }),
    };
    if !path.exists() {
        let missing = if item_name.is_some() { "File not found" } else { "Folder does not exist" };
        return json!({ "success": false, "error": missing });
    }
    match reveal(&path, item_name.is_some()) {
        Ok(()) => json!({ "success": true }),
        Err(error) => json!({ "success": false, "error": error.to_string() }),
    }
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

#[cfg(not(windows))]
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

fn catalogs_of(state: &HostState) -> crate::host::catalogs::Catalogs {
    crate::host::catalogs::Catalogs { dir: state.materials_dir() }
}

#[tauri::command]
pub fn host_load_catalogs(state: State<'_, HostState>) -> Value {
    catalogs_of(&state).load_all()
}

#[tauri::command]
pub fn host_save_catalog(catalog: Value, expected_mtime: Option<f64>, mode: Option<crate::host::catalogs::SaveMode>, state: State<'_, HostState>) -> Value {
    catalogs_of(&state).save(&catalog, expected_mtime, mode.unwrap_or_default())
}

#[tauri::command]
pub(crate) fn host_record_agf_source(
    id: String, uid: String, source: crate::host::catalogs::agf_sources::AgfSource, state: State<'_, HostState>,
) -> Result<(), String> {
    crate::host::catalogs::agf_sources::remember(&state.materials_dir().join("agf"), &id, &uid, &source)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn host_delete_catalog(catalog_id: String, options: Option<Value>, state: State<'_, HostState>) -> Value {
    let permanent = options.as_ref().and_then(|o| o.get("permanent")).and_then(Value::as_bool).unwrap_or(false);
    catalogs_of(&state).delete(&catalog_id, permanent)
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
    if matches!(operation.as_str(), "edgeSearchRun" | "monitoringRun" | "monitoringPlan" | "monitoringPreview") {
        return tauri::async_runtime::spawn_blocking(move || crate::analysis::evaluate(&operation, payload, catalogs))
            .await.map_err(|error| error.to_string())?;
    }
    crate::analysis::evaluate(&operation, payload, catalogs)
}

/// Opens a web address in the default browser.
#[tauri::command]
pub fn host_open_external(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Only web addresses are opened.".to_owned());
    }
    #[cfg(windows)]
    let result = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).spawn();
    #[cfg(not(windows))]
    let result = std::process::Command::new("xdg-open").arg(&url).spawn();
    result.map(|_| ()).map_err(|e| e.to_string())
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
