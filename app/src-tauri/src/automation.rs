//! Automation operations and the desktop transport.

#[cfg(not(target_arch = "wasm32"))]
mod analysis_reports;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod appearance;
#[cfg(not(target_arch = "wasm32"))]
mod batch_measurements;
#[cfg(not(target_arch = "wasm32"))]
mod coating_files;
mod design;
mod design_edit;
pub(crate) mod edge_filter;
mod environments;
#[cfg(not(target_arch = "wasm32"))]
mod live;
#[cfg(not(target_arch = "wasm32"))]
mod measured;
#[cfg(not(target_arch = "wasm32"))]
mod measured_difference;
#[cfg(not(target_arch = "wasm32"))]
mod measurement_readers;
mod optical_reports;
mod optics;
#[cfg(not(target_arch = "wasm32"))]
mod production;
mod refine;
#[cfg(not(target_arch = "wasm32"))]
mod routes;
mod scoring;
mod synthesis;
#[cfg(not(target_arch = "wasm32"))]
mod tolerancing;
mod wire;

#[cfg(not(target_arch = "wasm32"))]
mod server;
#[cfg(not(target_arch = "wasm32"))]
pub use server::start_if_requested;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) use server::{call, data_folder, run_job};
#[cfg(not(target_arch = "wasm32"))]
pub(crate) use live::live_options;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) use tolerancing::{recorded_trial_design, recorded_view};
pub(crate) use refine::run_recipe_refinement;
pub(crate) use optical_reports::standalone;
pub(crate) use scoring::{evaluate_groups, grouped_merits};
pub(crate) use synthesis::candidate_environment::{
    candidate_environments, synthesis_environments, synthesis_rows,
};
pub(crate) use synthesis::manual_groups::Groups as ManualNeedleGroups;
use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
pub(crate) use wire::json_compatible;
type CallResult = Result<Value, Value>;

fn error(message: impl Into<String>) -> Value {
    json!({ "message": message.into() })
}

fn parse_design(raw: &Value, catalogs: &Arc<Catalogs>) -> Result<Design, Value> {
    let mut design = Design::from_json(&raw.to_string()).map_err(|err| error(err.to_string()))?;
    design.catalogs = Some(Arc::clone(catalogs));
    Ok(design)
}
