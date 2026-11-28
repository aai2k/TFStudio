//! The commands that start an n, k and thickness fit and stop it.

use crate::commands::design::AppState;
use crate::error::AppError;
use crate::nk_run::{CharacterizationRequest, execute};
use crate::refinement_run::RunRegistry;
use std::sync::Arc;
use tauri::{AppHandle, State};

/// Starts the fit of the request on a thread of its own and returns the number of the run at
/// once, so the window stays free. The run's messages come as `characterization` events (see
/// [`crate::nk_run::CharacterizationEvent`]), the last of them saying how it ended. A request
/// whose curves or witness cannot be taken is refused here, before a run is made.
#[tauri::command]
pub fn start_characterization(
    request: CharacterizationRequest,
    app: AppHandle,
    state: State<'_, AppState>,
    runs: State<'_, Arc<RunRegistry>>,
) -> Result<u32, AppError> {
    let catalogs = state.session().catalogs().cloned();
    request.fit_request(catalogs.clone())?;
    let (run, cancel) = runs.open();
    let registry = Arc::clone(runs.inner());
    std::thread::spawn(move || {
        execute(run, &request, catalogs, &cancel, &app);
        registry.close(run);
    });
    Ok(run)
}

/// Asks the fit `run` to stop. It ends at once, with no answer. A run that is over, or never
/// was, is left alone.
#[tauri::command]
pub fn stop_characterization(run: u32, runs: State<'_, Arc<RunRegistry>>) -> bool {
    runs.stop(run)
}
