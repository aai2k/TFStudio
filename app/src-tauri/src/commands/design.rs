//! Commands on the open design: create, open, save, edit.

use crate::error::AppError;
use crate::session::{DESIGN_EXTENSION, Session};
use crate::view::{DesignEdit, DesignView, Edited, MaterialList, Startup};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

/// What the commands share: the open design, and why the file given on the command
/// line did not open, until the UI asks.
#[derive(Default)]
pub struct AppState {
    session: Mutex<Session>,
    startup_error: Mutex<Option<String>>,
}

impl AppState {
    pub(super) fn session(&self) -> MutexGuard<'_, Session> {
        // A command that panicked half way leaves the design as the last whole edit
        // made it, so the lock is taken back.
        self.session.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Reads the catalogs under `materials_dir` and gives them to every design opened
    /// from now on, and to the one that is open.
    pub fn load_catalogs(&self, materials_dir: &Path) {
        let load = tf_design::load_catalogs(materials_dir);
        self.session().set_catalogs(Arc::new(load.catalogs));
    }

    /// Opens the first `.tfs` file on the command line, as the system does for a
    /// double click, and remembers why when it will not open.
    pub fn open_command_line_file(&self, args: impl Iterator<Item = std::ffi::OsString>) {
        let wanted = args
            .map(PathBuf::from)
            .find(|path| path.extension().is_some_and(|e| e.eq_ignore_ascii_case(DESIGN_EXTENSION)));
        if let Some(path) = wanted
            && let Err(error) = self.session().open(&path)
        {
            *self
                .startup_error
                .lock()
                .unwrap_or_else(PoisonError::into_inner) = Some(error.to_string());
        }
    }
}

/// The design the app opened with and, once, the reason it could not open its file.
#[tauri::command]
pub fn startup_state(state: State<'_, AppState>) -> Startup {
    let error = state
        .startup_error
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take();
    Startup {
        design: state.session().view(),
        error,
    }
}

#[tauri::command]
pub fn new_design(state: State<'_, AppState>) -> DesignView {
    state.session().new_design()
}

#[tauri::command]
pub fn open_design(path: String, state: State<'_, AppState>) -> Result<DesignView, AppError> {
    state.session().open(Path::new(&path))
}

/// Asks for a design file and opens it. `None` when the dialog is cancelled.
#[tauri::command]
pub async fn open_design_dialog(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<DesignView>, AppError> {
    let picked = app
        .dialog()
        .file()
        .add_filter("TFStudio design", &[DESIGN_EXTENSION])
        .blocking_pick_file();
    let Some(file) = picked else { return Ok(None) };
    let path = file.into_path().map_err(|e| AppError::Dialog(e.to_string()))?;
    state.session().open(&path).map(Some)
}

/// Saves the open design to its file, asking for one first when it has none. `None`
/// when that dialog is cancelled.
#[tauri::command]
pub async fn save_design(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<DesignView>, AppError> {
    let has_file = state.session().path().is_some();
    if has_file {
        return state.session().save().map(Some);
    }
    save_with_dialog(&app, state.inner())
}

/// Asks where to save the open design and saves it there. `None` when the dialog is
/// cancelled.
#[tauri::command]
pub async fn save_design_as(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<DesignView>, AppError> {
    save_with_dialog(&app, state.inner())
}

fn save_with_dialog(app: &AppHandle, state: &AppState) -> Result<Option<DesignView>, AppError> {
    let suggested = state.session().suggested_file_name();
    let picked = app
        .dialog()
        .file()
        .add_filter("TFStudio design", &[DESIGN_EXTENSION])
        .set_file_name(suggested)
        .blocking_save_file();
    let Some(file) = picked else { return Ok(None) };
    let mut path = file.into_path().map_err(|e| AppError::Dialog(e.to_string()))?;
    if path.extension().is_none() {
        path.set_extension(DESIGN_EXTENSION);
    }
    state.session().save_as(&path).map(Some)
}

#[tauri::command]
pub fn edit_design(edit: DesignEdit, state: State<'_, AppState>) -> Result<Edited, AppError> {
    state.session().apply(edit)
}

/// The materials the layer and medium pickers list: the built-in library and the
/// catalogs of this computer.
#[tauri::command]
pub fn list_materials(state: State<'_, AppState>) -> MaterialList {
    let session = state.session();
    MaterialList::with_catalogs(session.catalogs().map(|c| c.as_ref()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    fn args(list: &[&str]) -> impl Iterator<Item = OsString> {
        list.iter().map(OsString::from).collect::<Vec<_>>().into_iter()
    }

    #[test]
    fn a_tfs_file_on_the_command_line_is_opened() {
        let state = AppState::default();
        let fixture = format!(
            "{}/../../crates/tf-design/tests/data/designs/back-only-side.tfs",
            env!("CARGO_MANIFEST_DIR")
        );
        state.open_command_line_file(args(&["tf-app.exe", "--flag", &fixture]));
        let view = state.session().view().expect("the file was opened");
        assert_eq!(view.name, "back-only-side");
        assert!(state.startup_error.lock().unwrap().is_none());
    }

    #[test]
    fn the_spectrum_command_reads_the_design_the_session_holds() {
        use crate::spectrum_view::{SpectrumRequest, SpectrumView};
        let state = AppState::default();
        assert!(state.session().design().is_none());
        let fixture = format!(
            "{}/../../crates/tf-design/tests/data/designs/front-only-total-mode.tfs",
            env!("CARGO_MANIFEST_DIR")
        );
        state.open_command_line_file(args(&["tf-app.exe", &fixture]));
        let design = state.session().design().expect("the file was opened");
        let request = SpectrumRequest {
            lambda_start_nm: 400.0,
            lambda_end_nm: 700.0,
            lambda_step_nm: 100.0,
            angles_deg: vec![0.0],
        };
        let view = SpectrumView::compute(&design, &request).unwrap();
        assert_eq!(view.wavelengths_nm, [400.0, 500.0, 600.0, 700.0]);
        assert_eq!(view.angles[0].average.reflectance.len(), 4);
    }

    fn fixture(relative: &str) -> String {
        format!(
            "{}/../../crates/tf-design/tests/data/{relative}",
            env!("CARGO_MANIFEST_DIR")
        )
    }

    #[test]
    fn a_catalog_material_of_a_design_is_found_when_this_computer_has_the_catalog() {
        let design = fixture("designs/user-catalog-no-copy.tfs");
        let catalogs = fixture("catalogs/user-catalog-no-copy/catalog-present");

        let without = AppState::default();
        without.open_command_line_file(args(&["tf-app.exe", &design]));
        let view = without.session().view().unwrap();
        assert!(view.front_layers.iter().any(|l| l.material.missing));

        let state = AppState::default();
        state.load_catalogs(Path::new(&catalogs));
        state.open_command_line_file(args(&["tf-app.exe", &design]));
        let view = state.session().view().unwrap();
        assert!(view.front_layers.iter().all(|l| !l.material.missing));
        assert_eq!(view.front_layers[0].material.id, "user_lab:Ta2O5");
        assert!(view.front_layers[0].optical_thickness_nm.is_some());

        // Catalogs read after the design is open reach it, and a new design gets them.
        without.load_catalogs(Path::new(&catalogs));
        let view = without.session().view().unwrap();
        assert!(view.front_layers.iter().all(|l| !l.material.missing));
        without.session().new_design();
        assert!(without.session().design().unwrap().catalogs.is_some());
    }

    #[test]
    fn the_material_list_carries_the_catalogs_as_groups_of_their_own() {
        let state = AppState::default();
        state.load_catalogs(Path::new(&fixture("catalogs/user-catalog-no-copy/catalog-present")));
        let session = state.session();
        let list = MaterialList::with_catalogs(session.catalogs().map(|c| c.as_ref()));
        assert_eq!(list.groups.last().map(String::as_str), Some("Lab"));
        let lab: Vec<_> = list.materials.iter().filter(|m| m.group == "Lab").collect();
        assert_eq!(lab.len(), 1);
        assert_eq!(lab[0].id, "user_lab:Ta2O5");
        assert_eq!(lab[0].color, "#f5cba7");
        assert_eq!(list.materials.len(), MaterialList::builtin().materials.len() + 1);
    }

    #[test]
    fn a_file_that_will_not_open_is_reported_once() {
        let state = AppState::default();
        state.open_command_line_file(args(&["tf-app.exe", "no such folder/missing.tfs"]));
        assert!(state.session().view().is_none());
        let error = state.startup_error.lock().unwrap().take();
        assert!(error.unwrap().contains("missing.tfs"));
    }

    #[test]
    fn no_file_on_the_command_line_opens_nothing() {
        let state = AppState::default();
        state.open_command_line_file(args(&["tf-app.exe", "notes.txt"]));
        assert!(state.session().view().is_none());
        assert!(state.startup_error.lock().unwrap().is_none());
    }
}
