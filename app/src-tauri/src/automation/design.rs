#[cfg(not(target_arch = "wasm32"))]
use std::sync::Arc;

use serde_json::{Map, Value, json};
#[cfg(not(target_arch = "wasm32"))]
use tf_materials::Catalogs;

use super::error;
#[cfg(not(target_arch = "wasm32"))]
use super::CallResult;

#[cfg(not(target_arch = "wasm32"))]
mod file;
#[cfg(not(target_arch = "wasm32"))]
mod layer;

#[cfg(not(target_arch = "wasm32"))]
pub(super) use file::{embed_catalog_records, write_new};

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    match name {
        "openDesign" => file::open(args.first(), catalogs),
        "saveDesign" => file::save(args, catalogs),
        "setLayer" => layer::set(args, catalogs),
        _ => Err(error(format!("Unknown design call '{name}'"))),
    }
}

pub(super) fn options(
    arg: Option<&Value>,
    call: &str,
    allowed: &[&str],
) -> Result<Map<String, Value>, Value> {
    let Some(given) = arg.filter(|value| !value.is_null()) else {
        return Ok(Map::new());
    };
    let names = allowed.join(", ");
    let fields = given
        .as_object()
        .ok_or_else(|| error(format!("{call}: the options are an object of {names}")))?;
    if let Some(option) = fields.keys().find(|key| !allowed.contains(&key.as_str())) {
        return Err(json!({
            "code": "unknownOption",
            "fields": { "call": call, "option": option, "options": allowed },
            "message": format!("{call}: unknown option '{option}'; the options are {names}"),
        }));
    }
    Ok(fields.clone())
}

pub(super) fn bad_value(call: &str, option: &str, takes: &str, value: &Value) -> Value {
    json!({
        "code": "badValue",
        "fields": { "call": call, "option": option, "takes": takes, "value": value },
        "message": format!("{call}: {option} is {takes}, not {value}"),
    })
}
