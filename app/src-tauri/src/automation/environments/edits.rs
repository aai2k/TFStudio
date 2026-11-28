use std::collections::HashSet;

use serde_json::{Map, Value, json};
use tf_design::Design;

use super::super::design::options;
use super::validation::{OPTIONS, check_values};
use super::{BASE, CallResult, canonical, entries, error, select};

const BASE_OPTIONS: &[&str] = &["name", "enabled"];

fn stored_fields(mut fields: Map<String, Value>) -> Map<String, Value> {
    let substrate = [
        ("substrate", "material"),
        ("substrateThicknessMm", "thickness"),
    ]
    .into_iter()
    .filter_map(|(option, key)| Some((key.to_string(), fields.shift_remove(option)?)))
    .collect::<Map<_, _>>();
    if !substrate.is_empty() {
        fields.insert("substrate".into(), Value::Object(substrate));
    }
    fields
}

fn merged_field(key: &str, held: &Value, given: Value) -> Value {
    let Value::Object(changes) = given else {
        return given;
    };
    let lookup: fn(&str) -> &str = match key {
        "materialSwaps" | "thicknessFactors" => canonical,
        _ => |key| key,
    };
    let mut kept = held.as_object().cloned().unwrap_or_default();
    for (name, value) in changes {
        kept.retain(|held, _| lookup(held) != lookup(&name));
        if !value.is_null() {
            kept.insert(name, value);
        }
    }
    if kept.is_empty() {
        Value::Null
    } else {
        Value::Object(kept)
    }
}

fn with_fields(entry: &Value, fields: Map<String, Value>) -> Value {
    let mut next = entry.clone();
    for (key, given) in stored_fields(fields) {
        let given = merged_field(&key, &next[&key], given);
        if given.is_null() || (key == "enabled" && given == true) {
            next.as_object_mut().unwrap().shift_remove(&key);
        } else {
            next[key] = given;
        }
    }
    next
}

pub(super) fn add(raw: &Value, given: Option<&Value>, design: &Design) -> CallResult {
    let call = "addEnvironment";
    let fields = options(given, call, OPTIONS)?;
    check_values(call, &fields, design)?;
    let mut list = entries(raw).to_vec();
    let number = list
        .iter()
        .filter_map(|env| env["id"].as_str()?.strip_prefix("env"))
        .filter(|suffix| !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_digit()))
        .filter_map(|suffix| suffix.parse::<u64>().ok())
        .max()
        .unwrap_or(1)
        .max(1);
    let number = number
        .checked_add(1)
        .ok_or_else(|| error("addEnvironment: no larger environment number is available"))?;
    list.push(with_fields(&json!({"id": format!("env{number}")}), fields));
    let mut next = raw.clone();
    next["environments"] = Value::Array(list);
    Ok(next)
}

pub(super) fn set(
    raw: &Value,
    selector: Option<&Value>,
    given: Option<&Value>,
    design: &Design,
) -> CallResult {
    let call = "setEnvironment";
    let fields = options(given, call, OPTIONS)?;
    let list = entries(raw);
    let (number, env) = select(list, selector.unwrap_or(&Value::Null), call, "environment")?;
    if env["id"] == BASE {
        if let Some(option) = fields
            .keys()
            .find(|key| !BASE_OPTIONS.contains(&key.as_str()))
        {
            return Err(json!({
                "code": "baseEnvironment", "fields": {"call": call, "option": option},
                "message": format!("{call}: environment 1 is the design itself and takes name and enabled alone, not {option}; setDesignSetup changes the design's own media, substrate, cone, other side and temperature"),
            }));
        }
        if let Some(option) = fields.keys().next().filter(|_| list.len() == 1) {
            return Err(json!({
                "code": "oneEnvironment", "fields": {"call": call, "option": option},
                "message": format!("{call}: a design with one environment holds no {option} for it; add another environment first"),
            }));
        }
    }
    check_values(call, &fields, design)?;
    let mut next = raw.clone();
    if !fields.is_empty() {
        next["environments"][number - 1] = with_fields(env, fields);
    }
    Ok(next)
}

pub(super) fn remove(raw: &Value, selector: Option<&Value>) -> CallResult {
    let call = "removeEnvironment";
    let list = entries(raw);
    let (number, env) = select(list, selector.unwrap_or(&Value::Null), call, "environment")?;
    let id = &env["id"];
    if id == BASE {
        return Err(json!({
            "code": "baseEnvironment", "fields": {"call": call},
            "message": "removeEnvironment: environment 1 is the design itself and cannot be removed",
        }));
    }
    let mut next = raw.clone();
    if let Some(operands) = next.get_mut("meritOperands").and_then(Value::as_array_mut) {
        remove_operands(operands, id);
    }
    if let Some(checks) = next.get_mut("qualifiers").and_then(Value::as_array_mut) {
        checks.retain(|entry| &entry["env"] != id);
    }
    if list.len() == 2 {
        next.as_object_mut().unwrap().shift_remove("environments");
        for key in ["meritOperands", "qualifiers"] {
            if let Some(rows) = next.get_mut(key).and_then(Value::as_array_mut) {
                for row in rows.iter_mut().filter_map(Value::as_object_mut) {
                    row.shift_remove("env");
                }
            }
        }
    } else {
        next["environments"]
            .as_array_mut()
            .unwrap()
            .remove(number - 1);
    }
    Ok(next)
}

fn remove_operands(operands: &mut Vec<Value>, env: &Value) {
    let mut removed = operands
        .iter()
        .filter(|op| &op["env"] == env)
        .map(|op| op.get("id"))
        .collect::<HashSet<_>>();
    loop {
        let before = removed.len();
        for op in operands.iter().filter(|op| {
            matches!(
                op["type"].as_str(),
                Some(
                    "OPGT"
                        | "OPLT"
                        | "OPVA"
                        | "ABSO"
                        | "ABGT"
                        | "ABLT"
                        | "DIFF"
                        | "SUMM"
                        | "PROD"
                        | "PPEF"
                )
            )
        }) {
            if ["refId", "refId1", "refId2"]
                .iter()
                .any(|key| removed.contains(&op.get(*key)))
            {
                removed.insert(op.get("id"));
            }
        }
        if removed.len() == before {
            break;
        }
    }
    let removed = removed
        .into_iter()
        .map(|id| id.cloned())
        .collect::<HashSet<_>>();
    operands.retain(|op| !removed.contains(&op.get("id").cloned()));
}
