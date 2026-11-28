//! The commands that start a refinement run and stop it.

use crate::commands::design::AppState;
use crate::error::AppError;
use crate::refinement_run::{RefinementRequest, RunRegistry, execute};
use std::sync::Arc;
use tauri::{AppHandle, State};

/// Starts the refinement of the request's design on a thread of its own and returns the number of
/// the run at once, so the window stays free. The run's messages come as `refinement` events (see
/// [`crate::refinement_run::RefinementEvent`]), the last of them saying how it ended. A request
/// whose settings or design cannot be taken is refused here, before a run is made.
#[tauri::command]
pub fn start_refinement(
    request: RefinementRequest,
    app: AppHandle,
    state: State<'_, AppState>,
    runs: State<'_, Arc<RunRegistry>>,
) -> Result<u32, AppError> {
    let catalogs = state.session().catalogs().cloned();
    request.design(catalogs.clone())?;
    request.settings()?;
    let (run, cancel) = runs.open();
    let registry = Arc::clone(runs.inner());
    std::thread::spawn(move || {
        execute(run, &request, catalogs, &cancel, &app);
        registry.close(run);
    });
    Ok(run)
}

/// Asks run `run` to stop. It ends between iterations with the best design it had reached, which
/// its last message carries. A run that is over, or never was, is left alone.
#[tauri::command]
pub fn stop_refinement(run: u32, runs: State<'_, Arc<RunRegistry>>) -> bool {
    runs.stop(run)
}