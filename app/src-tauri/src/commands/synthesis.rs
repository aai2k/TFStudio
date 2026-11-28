//! The command that grows a design by needle optimization.

use crate::commands::design::AppState;
use crate::deep_run::DeepRunRequest;
use crate::error::AppError;
use crate::gradual_run::GradualRunRequest;
use crate::gradual_view::{GradualRequest, GradualView};
use crate::refinement_run::RunRegistry;
use crate::structural_run::StructuralRunRequest;
use crate::synthesis_run::{NeedleRunRequest, execute};
use crate::synthesis_view::{NeedleRequest, NeedleView};
use std::sync::Arc;
use tauri::{AppHandle, State};

/// Grows the design of the request by needle optimization against its merit function rows and
/// reports every generation the run accepted, with the layers it ends on. The design is not
/// changed anywhere: the interface applies the layers it is given.
#[tauri::command]
pub async fn needle_synthesis(
    request: NeedleRequest,
    state: State<'_, AppState>,
) -> Result<NeedleView, AppError> {
    let catalogs = state.session().catalogs().cloned();
    let design = request.design(catalogs)?;
    NeedleView::compute(&design, &request)
}

/// Evolves the design of the request by gradual evolution against its merit function rows and
/// reports every row of the run's history, with the layers it ends on. The design is not changed
/// anywhere: the interface applies the layers it is given.
#[tauri::command]
pub async fn gradual_evolution(
    request: GradualRequest,
    state: State<'_, AppState>,
) -> Result<GradualView, AppError> {
    let catalogs = state.session().catalogs().cloned();
    let design = request.design(catalogs)?;
    GradualView::compute(&design, &request)
}

/// Starts the needle optimization of the request's design on a thread of its own and returns the
/// number of the run at once, so the window stays free. The run's messages come as `synthesis`
/// events (see [`crate::synthesis_run::SynthesisEvent`]), the last of them saying how it ended. A
/// request whose design or settings cannot be taken is refused here, before a run is made.
#[tauri::command]
pub fn start_needle(
    request: NeedleRunRequest,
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

/// Asks the synthesis run `run` to stop. It ends between the iterations of its refinement; the
/// generations it had accepted were reported. A run that is over, or never was, is left alone.
#[tauri::command]
pub fn stop_synthesis(run: u32, runs: State<'_, Arc<RunRegistry>>) -> bool {
    runs.stop(run)
}

/// Starts the gradual evolution of the request's design on a thread of its own and returns the
/// number of the run at once, so the window stays free. The run's messages come as `synthesis`
/// events (see [`crate::synthesis_run::SynthesisEvent`]), the last of them saying how it ended. A
/// request whose design or settings cannot be taken is refused here, before a run is made.
#[tauri::command]
pub fn start_gradual(
    request: GradualRunRequest,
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
        crate::gradual_run::execute(run, &request, catalogs, &cancel, &app);
        registry.close(run);
    });
    Ok(run)
}

/// Starts the structural optimization of the request's design on a thread of its own and
/// returns the number of the run at once, so the window stays free. The run's messages come as
/// `synthesis` events (see [`crate::synthesis_run::SynthesisEvent`]), the last of them saying how
/// it ended. A request whose design or settings cannot be taken is refused here, before a run is
/// made.
#[tauri::command]
pub fn start_structural(
    request: StructuralRunRequest,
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
        crate::structural_run::execute(run, &request, catalogs, &cancel, &app);
        registry.close(run);
    });
    Ok(run)
}

/// Starts the deep synthesis of the request's design on a thread of its own and returns the number
/// of the run at once, so the window stays free. The run's messages come as `synthesis` events (see
/// [`crate::synthesis_run::SynthesisEvent`]), the last of them saying how it ended. A request whose
/// design or settings cannot be taken is refused here, before a run is made.
#[tauri::command]
pub fn start_deep(
    request: DeepRunRequest,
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
        crate::deep_run::execute(run, &request, catalogs, &cancel, &app);
        registry.close(run);
    });
    Ok(run)
}
