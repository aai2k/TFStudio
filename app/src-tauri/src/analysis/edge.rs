use super::progress::Run;
use crate::automation::{edge_filter, json_compatible};
use serde_json::{Value, json};
use std::sync::{Arc, atomic::Ordering};
use tf_materials::Catalogs;

pub(super) fn run(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let catalogs = catalogs.unwrap_or_default();
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let search = Run::begin("edge", payload)?;
    let result = edge_filter::call_on_design(
        "edgeFilter",
        raw,
        payload.get("options"),
        &catalogs,
        |done, total| {
            search.update(done, total);
            !search.stop_flag().load(Ordering::Relaxed)
        },
    );
    let mut found = result.map_err(|error| {
        error["message"]
            .as_str()
            .unwrap_or("The edge search failed.")
            .to_owned()
    })?;
    json_compatible(&mut found);
    found["stopped"] = json!(search.stop_flag().load(Ordering::Relaxed));
    Ok(found)
}
