//! The Stress window's analysis: what each film of a design carries and what the coating does to
//! the part (`tf_stress`).

use serde_json::Value;
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;

/// The stress state of `payload.design`, with the coatings `payload.evalMode` ('front', 'back' or
/// 'total') counts, in the form `{ run, substrate, sides, bothSides, rows, whole, missing }`.
pub(super) fn analysis(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let eval_mode = payload
        .get("evalMode")
        .and_then(Value::as_str)
        .unwrap_or("front");
    tf_stress::analyze(&design, eval_mode).map_err(|e| e.to_string())
}
