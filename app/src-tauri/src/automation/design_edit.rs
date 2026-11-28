use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::{Design, new_layer_id};
use tf_materials::{Catalogs, Library};

use super::design::{bad_value, options};
use super::{CallResult, error, parse_design};

mod cleaner;
mod difference;
mod formula;
mod setup;
mod transform;

#[cfg(test)]
mod tests;

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    match name {
        "newDesign" | "setDesignSetup" => setup::apply(name, args, catalogs),
        "insertLayer" | "deleteLayer" => edit_layer(name, args, catalogs),
        "cleanDesign" => cleaner::apply(args, catalogs),
        "stackFromFormula" => formula::apply(args, catalogs),
        "scaleThicknesses" | "quantize" | "perturb" | "flipLayers" | "copySide" => {
            transform::apply(name, args, catalogs)
        }
        "designDifferences" => difference::compare(args),
        _ => Err(error(format!("Unknown design edit '{name}'"))),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Side {
    Front,
    Back,
}

impl Side {
    pub(super) fn parse(value: &Value) -> Option<Self> {
        match value.as_str()? {
            "front" => Some(Self::Front),
            "back" => Some(Self::Back),
            _ => None,
        }
    }

    pub(super) const fn name(self) -> &'static str {
        match self {
            Self::Front => "front",
            Self::Back => "back",
        }
    }

    pub(super) const fn key(self) -> &'static str {
        match self {
            Self::Front => "frontLayers",
            Self::Back => "backLayers",
        }
    }

    pub(super) fn layers(self, design: &Value) -> &[Value] {
        design[self.key()]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }
}

fn design_arg(args: &[Value], name: &str) -> Result<Value, Value> {
    args.first()
        .filter(|arg| arg.is_object())
        .cloned()
        .ok_or_else(|| error(format!("{name}: give a design object")))
}

pub(super) fn refusal(code: &str, fields: Value, message: impl Into<String>) -> Value {
    json!({ "code": code, "fields": fields, "message": message.into() })
}

fn check(
    call: &str,
    option: &str,
    value: Option<&Value>,
    ok: bool,
    takes: &str,
) -> Result<(), Value> {
    if ok {
        return Ok(());
    }
    if let Some(value) = value {
        return Err(bad_value(call, option, takes, value));
    }
    Err(refusal(
        "badValue",
        json!({ "call": call, "option": option, "takes": takes }),
        format!("{call}: {option} is {takes}, not undefined"),
    ))
}

fn number(
    call: &str,
    option: &str,
    value: Option<&Value>,
    ok: impl FnOnce(f64) -> bool,
    takes: &str,
) -> Result<f64, Value> {
    let read = value
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite() && ok(*n));
    check(call, option, value, read.is_some(), takes)?;
    Ok(read.unwrap_or_default())
}

fn require_material(design: &Design, material: Option<&Value>) -> Result<(), Value> {
    let id = material.and_then(Value::as_str).unwrap_or_default();
    if !id.is_empty() && design.material(id).is_ok() {
        return Ok(());
    }
    let shown = material.map_or_else(|| "undefined".to_owned(), shown);
    let matches = close_material_ids(design, &shown);
    Err(error(format!(
        "Unknown material '{shown}'. Close matches: {matches}"
    )))
}

fn close_material_ids(design: &Design, id: &str) -> String {
    let query = id.to_lowercase();
    let builtin = Library::builtin()
        .materials()
        .iter()
        .map(|m| m.id().to_owned());
    let catalogs = design
        .catalogs
        .iter()
        .flat_map(|catalogs| catalogs.list())
        .flat_map(|catalog| {
            catalog
                .materials()
                .map(|(key, _)| format!("{}:{key}", catalog.id))
        });
    let mut scored: Vec<_> = builtin
        .chain(catalogs)
        .map(|id| {
            let key = id.to_lowercase();
            let shared = query
                .chars()
                .zip(key.chars())
                .filter(|(a, b)| a == b)
                .count();
            let includes = key.contains(&query) || query.contains(&key);
            (100 * usize::from(includes) + shared, id)
        })
        .collect();
    scored.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    let matches: Vec<_> = scored.into_iter().take(5).map(|(_, id)| id).collect();
    if matches.is_empty() {
        "none".to_owned()
    } else {
        matches.join(", ")
    }
}

fn shown(value: &Value) -> String {
    value
        .as_str()
        .map_or_else(|| value.to_string(), str::to_owned)
}

fn truthy(value: &Value) -> bool {
    match value {
        Value::Null | Value::Bool(false) => false,
        Value::Number(n) => n.as_f64().is_some_and(|n| n != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn mode(design: &Value) -> &str {
    design["surfaceMode"]
        .as_str()
        .filter(|mode| !mode.is_empty())
        .unwrap_or("front_only")
}

fn eval_mode(design: &Value) -> &str {
    design["mfEvalMode"]
        .as_str()
        .filter(|mode| !mode.is_empty())
        .unwrap_or("side")
}

fn wavelength(design: &Value) -> f64 {
    design["referenceWavelength"]
        .as_f64()
        .filter(|value| *value != 0.0)
        .unwrap_or(550.0)
}

pub(super) fn open_side(call: &str, design: &Value, side: Side) -> Result<Side, Value> {
    let mode = mode(design);
    let side_alone = eval_mode(design) == "side";
    let side_name = side.name();
    let reason = match (mode, side, side_alone) {
        ("symmetric", Side::Back, _) => {
            "in symmetric mode the back mirrors the front; edit the front".to_owned()
        }
        ("front_only", Side::Back, true) | ("back_only", Side::Front, true) => format!(
            "a {mode} design scored on its side alone does not evaluate the {side_name}; to edit it, make the design both_independent, or score it as the whole part (mfEvalMode 'total'), with setDesignSetup"
        ),
        _ => return Ok(side),
    };
    Err(refusal(
        "closedSide",
        json!({ "call": call, "side": side_name, "surfaceMode": mode }),
        format!("{call}: {reason}"),
    ))
}

fn explicit_side(given: Option<&Value>) -> Result<Side, Value> {
    let Some(given) = given else {
        return Ok(Side::Front);
    };
    Side::parse(given)
        .ok_or_else(|| error(format!("side is 'front' or 'back', not '{}'", shown(given))))
}

fn mirrored(layers: &[Value]) -> Vec<Value> {
    layers
        .iter()
        .rev()
        .cloned()
        .map(|mut layer| {
            let id = layer
                .get("id")
                .map_or_else(|| "undefined".to_owned(), shown);
            if let Some(fields) = layer.as_object_mut() {
                fields.insert("id".to_owned(), Value::String(format!("b-{id}")));
            }
            layer
        })
        .collect()
}

pub(super) fn with_layers(design: &mut Value, side: Side, layers: Vec<Value>) {
    if mode(design) == "symmetric" && side == Side::Front {
        design["backLayers"] = Value::Array(mirrored(&layers));
    }
    design[side.key()] = Value::Array(layers);
}

fn edit_layer(call: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let insert = call == "insertLayer";
    let mut design = design_arg(args, call)?;
    let allowed: &[&str] = if insert {
        &["side", "index", "material", "thickness", "locked"]
    } else {
        &["side", "index"]
    };
    let opts = options(args.get(1), call, allowed)?;
    let side = open_side(call, &design, explicit_side(opts.get("side"))?)?;
    let mut layers = side.layers(&design).to_vec();
    let index = layer_index(call, opts.get("index"), layers.len(), insert)?;
    if insert {
        layers.insert(index, inserted_layer(&design, &opts, catalogs)?);
    } else {
        layers.remove(index);
    }
    with_layers(&mut design, side, layers);
    Ok(design)
}

fn layer_index(
    call: &str,
    value: Option<&Value>,
    len: usize,
    insert: bool,
) -> Result<usize, Value> {
    if insert && value.is_none_or(Value::is_null) {
        return Ok(len);
    }
    let last = len as i64 - i64::from(!insert);
    value
        .and_then(Value::as_f64)
        .filter(|n| *n >= 0.0 && n.fract() == 0.0 && *n <= last as f64)
        .map(|n| n as usize)
        .ok_or_else(|| {
            let given = value.map_or_else(|| "undefined".to_owned(), shown);
            error(format!(
                "{call}: index {given} is outside 0..{last} on this side"
            ))
        })
}

fn inserted_layer(
    design: &Value,
    opts: &Map<String, Value>,
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let call = "insertLayer";
    let material = opts.get("material");
    require_material(&parse_design(design, catalogs)?, material)?;
    let thickness = number(
        call,
        "thickness",
        opts.get("thickness"),
        |n| n > 0.0,
        "a physical thickness in nm above 0",
    )?;
    let locked = opts.get("locked").cloned().unwrap_or(Value::Bool(false));
    check(
        call,
        "locked",
        Some(&locked),
        locked.is_boolean(),
        "true or false",
    )?;
    Ok(
        json!({ "id": new_layer_id(), "material": material, "thickness": thickness, "locked": locked }),
    )
}
