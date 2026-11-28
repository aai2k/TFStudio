//! The commands that start a synthesis of the Optimizer Benchmark and stop it.

use crate::benchmark_run::{BenchmarkRequest, execute};
use crate::commands::design::AppState;
use crate::error::AppError;
use crate::refinement_run::RunRegistry;
use std::sync::Arc;
use tauri::{AppHandle, State};

/// Starts the run of the request on a thread of its own and returns the number of the run at
/// once, so the window stays free. The run's messages come as `benchmark` events (see
/// [`crate::benchmark_run::BenchmarkEvent`]), the last of them saying how it ended. A request no
/// run can be made from is refused here, before a run is made.
#[tauri::command]
pub fn start_benchmark(
    request: BenchmarkRequest,
    app: AppHandle,
    state: State<'_, AppState>,
    runs: State<'_, Arc<RunRegistry>>,
) -> Result<u32, AppError> {
    let catalogs = state.session().catalogs().cloned();
    request.check(catalogs.clone())?;
    let (run, cancel) = runs.open();
    let registry = Arc::clone(runs.inner());
    std::thread::spawn(move || {
        execute(run, &request, catalogs, &cancel, &app);
        registry.close(run);
    });
    Ok(run)
}

/// Asks the run `run` to stop. It ends at the next refinement iteration, with no answer. A run
/// that is over, or never was, is left alone.
#[tauri::command]
pub fn stop_benchmark(run: u32, runs: State<'_, Arc<RunRegistry>>) -> bool {
    runs.stop(run)
}
