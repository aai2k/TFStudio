//! The command that refines the open design.

use crate::commands::design::AppState;
use crate::error::AppError;
use crate::refine_view::{RefineRequest, RefineView};
use tauri::State;

/// Refines the open design against its merit function rows by damped least squares, and
/// reports what the run came to; with `apply` it writes the thicknesses it found into the
/// design. The design is copied out of the session first, so an edit made while the run
/// computes is not held up; a design edited meanwhile does not take the result.
#[tauri::command]
pub async fn refine_design(
    request: RefineRequest,
    state: State<'_, AppState>,
) -> Result<RefineView, AppError> {
    let design = state.session().design().ok_or(AppError::NoDesign)?;
    let mut view = RefineView::compute(&design, &request)?;
    if request.apply {
        let mut session = state.session();
        if session.design().as_ref() != Some(&design) {
            return Err(AppError::ChangedDuringRefinement);
        }
        view.applied = Some(session.set_variable_thicknesses(&view.thicknesses_nm)?);
    }
    Ok(view)
}
