use super::progress::Run;
use serde_json::{Value, json};
use std::sync::{Arc, atomic::Ordering};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_monitor::{
    MonitorError, SimulationSettings, Simulator, monitor_plan, monitor_preview, simulate_monitoring,
};

fn inputs(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<(Design, SimulationSettings), String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    if design.surface_mode.as_deref() == Some("back_only") {
        design.front_layers = design.back_layers.iter().rev().cloned().collect();
    }
    let settings = serde_json::from_value(
        payload
            .get("settings")
            .cloned()
            .unwrap_or_else(|| json!({})),
    )
    .map_err(|e| e.to_string())?;
    Ok((design, settings))
}

fn simulator(payload: &Value) -> Result<Simulator, String> {
    serde_json::from_value(payload["simulator"].clone()).map_err(|e| e.to_string())
}

pub(super) fn run(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let (design, settings) = inputs(payload, catalogs)?;
    let simulator = simulator(payload)?;
    let job = Run::begin("monitoring", payload)?;
    job.update(0, design.front_layers.len());
    let result = simulate_monitoring(
        &design,
        simulator,
        &settings,
        job.stop_flag(),
        |done, total| job.update(done, total),
    );
    match result {
        Ok(layers) if !job.stop_flag().load(Ordering::Relaxed) => Ok(json!({ "layers": layers })),
        Ok(_) | Err(MonitorError::Stopped) => Ok(json!({ "stopped": true })),
        Err(e) => Err(e.to_string()),
    }
}

pub(super) fn plan(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let (design, settings) = inputs(payload, catalogs)?;
    let full_search = payload["fullSearch"].as_bool().unwrap_or(false);
    monitor_plan(&design, &settings, full_search)
        .map(|plan| json!(plan))
        .map_err(|e| e.to_string())
}

pub(super) fn preview(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let (design, settings) = inputs(payload, catalogs)?;
    let layer = payload["layer"].as_u64().unwrap_or(0) as usize;
    let revision = payload["revision"].as_u64().unwrap_or(0) as u32;
    monitor_preview(&design, simulator(payload)?, &settings, layer, revision)
        .map(|preview| json!(preview))
        .map_err(|e| e.to_string())
}
