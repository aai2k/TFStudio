//! The command that reads the merit function of a design.

use crate::commands::design::AppState;
use crate::error::AppError;
use crate::merit_view::{MeritRequest, MeritView};
use tauri::State;

/// The value of each merit function row on the design of the request, each row's share of the
/// merit, and the MF and OMF, for the Merit Function Editor and the Refinement window. The
/// design is not changed.
#[tauri::command]
pub async fn merit_values(
    request: MeritRequest,
    state: State<'_, AppState>,
) -> Result<MeritView, AppError> {
    let catalogs = state.session().catalogs().cloned();
    let design = request.design(catalogs)?;
    MeritView::compute(&design, &request)
}