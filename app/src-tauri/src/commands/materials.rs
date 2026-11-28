//! Commands that read the material library.

use crate::commands::design::AppState;
use crate::error::AppError;
use crate::material_view::MaterialCurves;
use tauri::State;

/// n and k of a library or catalog material over its range, for the Materials window's
/// plot.
#[tauri::command]
pub fn material_curves(id: String, state: State<'_, AppState>) -> Result<MaterialCurves, AppError> {
    let session = state.session();
    MaterialCurves::of_id(&id, session.catalogs().map(|c| c.as_ref()))
}
