use serde_json::json;

use super::transform::thickness;
use super::{CallResult, Side, Value, eval_mode, mode, refusal, truthy, wavelength};

pub(super) fn compare(args: &[Value]) -> CallResult {
    let left = difference_arg(args.first(), "design")?;
    let right = difference_arg(args.get(1), "other")?;
    let setup = setup_differences(left, right);
    let layers: Vec<_> = [Side::Front, Side::Back]
        .into_iter()
        .flat_map(|side| layer_differences(side, left, right))
        .collect();
    let environments = environment_differences(left, right);
    Ok(
        json!({ "same": setup.is_empty() && layers.is_empty() && environments.is_empty(), "setup": setup, "layers": layers, "environments": environments }),
    )
}

fn difference_arg<'a>(value: Option<&'a Value>, option: &str) -> Result<&'a Value, Value> {
    value.filter(|d| d["frontLayers"].is_array()).ok_or_else(|| {
        let kind = match value { None => "undefined", Some(Value::Null) => "null", Some(Value::Bool(_)) => "boolean", Some(Value::Number(_)) => "number", Some(Value::String(_)) => "string", _ => "object" };
        refusal("badValue", json!({ "call": "designDifferences", "option": option, "takes": "a design", "value": kind }),
            format!("designDifferences: {option} is a design, as openDesign or newDesign give one"))
    })
}

fn setup_differences(left: &Value, right: &Value) -> Vec<Value> {
    let before = settings(left);
    let after = settings(right);
    before
        .into_iter()
        .zip(after)
        .filter_map(|((key, left), (_, right))| {
            if equal(left.as_ref(), right.as_ref()) {
                return None;
            }
            let mut change = json!({ "setting": key });
            if let Some(left) = left {
                change["before"] = left
            }
            if let Some(right) = right {
                change["after"] = right
            }
            Some(change)
        })
        .collect()
}

fn settings(design: &Value) -> [(&'static str, Option<Value>); 11] {
    [
        ("incidentMedium", design.get("incidentMedium").cloned()),
        ("exitMedium", design.get("exitMedium").cloned()),
        ("substrate", design["substrate"].get("material").cloned()),
        (
            "substrateThicknessMm",
            design["substrate"].get("thickness").cloned(),
        ),
        ("referenceWavelength", Some(json!(wavelength(design)))),
        ("surfaceMode", Some(json!(mode(design)))),
        ("mfEvalMode", Some(json!(eval_mode(design)))),
        (
            "stressTemperatureC",
            Some(design["stress"]["temperatureC"].clone()),
        ),
        (
            "depositionTemperatureC",
            Some(design["stress"]["depositionTemperatureC"].clone()),
        ),
        (
            "substrateDiameterMm",
            Some(design["substrate"]["diameterMm"].clone()),
        ),
        (
            "temperatureC",
            Some(
                design
                    .get("temperatureC")
                    .filter(|t| !t.is_null())
                    .cloned()
                    .unwrap_or(json!(20)),
            ),
        ),
    ]
}

fn layer_state(layer: Option<&Value>) -> Value {
    let Some(layer) = layer else {
        return Value::Null;
    };
    let mut state = json!({ "locked": truthy(&layer["locked"]) });
    for field in ["material", "thickness"] {
        if let Some(value) = layer.get(field) {
            state[field] = value.clone()
        }
    }
    state
}

fn layer_differences(side: Side, left: &Value, right: &Value) -> Vec<Value> {
    let left = side.layers(left);
    let right = side.layers(right);
    let from_substrate = |layers: &[Value], index| {
        if side == Side::Front {
            layers.len().checked_sub(index + 1)
        } else {
            Some(index)
        }
    };
    (0..left.len().max(right.len())).filter_map(|index| {
        let before = layer_state(from_substrate(left, index).and_then(|i| left.get(i)));
        let after = layer_state(from_substrate(right, index).and_then(|i| right.get(i)));
        if equal(Some(&before), Some(&after)) { return None }
        let change = if before.is_null() || after.is_null() { Value::Null } else { json!(thickness(&after) - thickness(&before)) };
        Some(json!({ "side": side.name(), "number": index + 1, "before": before, "after": after, "change": change }))
    }).collect()
}

fn environment_differences(left: &Value, right: &Value) -> Vec<usize> {
    let base = [json!({ "id": "base" })];
    let before = left["environments"]
        .as_array()
        .map(Vec::as_slice)
        .filter(|v| !v.is_empty())
        .unwrap_or(&base);
    let after = right["environments"]
        .as_array()
        .map(Vec::as_slice)
        .filter(|v| !v.is_empty())
        .unwrap_or(&base);
    (0..before.len().max(after.len()))
        .filter(|&i| !equal(before.get(i), after.get(i)))
        .map(|i| i + 1)
        .collect()
}

fn equal(left: Option<&Value>, right: Option<&Value>) -> bool {
    match (left, right) {
        (Some(Value::Number(l)), Some(Value::Number(r))) => l.as_f64() == r.as_f64(),
        (Some(Value::Array(l)), Some(Value::Array(r))) => {
            l.len() == r.len() && l.iter().zip(r).all(|(l, r)| equal(Some(l), Some(r)))
        }
        (Some(Value::Object(l)), Some(Value::Object(r))) => {
            l.len() == r.len() && l.iter().all(|(k, l)| equal(Some(l), r.get(k)))
        }
        _ => left == right,
    }
}
