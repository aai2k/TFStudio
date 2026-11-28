use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::Design;
use tf_materials::Catalogs;

use super::super::parse_design;
use super::{CallResult, bad_value, error, options};

pub(super) fn set(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let name = "setLayer";
    let mut design = args
        .first()
        .filter(|arg| arg.is_object())
        .cloned()
        .ok_or_else(|| error("setLayer: give a design object"))?;
    let options = options(
        args.get(1),
        name,
        &["side", "index", "material", "thickness", "qwot", "locked"],
    )?;
    let key = open_side(&design, options.get("side"))?;
    let symmetric = design["surfaceMode"] == "symmetric";
    let layers = design[key].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let index = options.get("index");
    let at = index
        .and_then(Value::as_f64)
        .filter(|at| *at >= 0.0 && at.fract() == 0.0 && *at < layers.len() as f64)
        .map(|at| at as usize)
        .ok_or_else(|| {
            let given = index.map_or_else(|| "undefined".to_owned(), Value::to_string);
            let last = layers.len() as i64 - 1;
            error(format!(
                "setLayer: index {given} is outside 0..{last} on this side"
            ))
        })?;
    let mut layer = layers[at]
        .as_object()
        .cloned()
        .ok_or_else(|| error("setLayer: the layer is not an object"))?;
    apply_layer_options(&mut layer, &options, &design, catalogs)?;
    design[key][at] = Value::Object(layer);
    if symmetric {
        design["backLayers"] = Value::Array(mirror_front(&design["frontLayers"]));
    }
    Ok(design)
}

fn open_side(design: &Value, side: Option<&Value>) -> Result<&'static str, Value> {
    let side = match side {
        None => "front",
        Some(value) => value
            .as_str()
            .ok_or_else(|| error(format!("side is 'front' or 'back', not '{value}'")))?,
    };
    let key = match side {
        "front" => "frontLayers",
        "back" => "backLayers",
        _ => return Err(error(format!("side is 'front' or 'back', not '{side}'"))),
    };
    let mode = design["surfaceMode"]
        .as_str()
        .filter(|mode| !mode.is_empty())
        .unwrap_or("front_only");
    let side_alone = design["mfEvalMode"]
        .as_str()
        .is_none_or(|mode| mode.is_empty() || mode == "side");
    let reopen = "; to edit it, make the design both_independent, or score it as the whole part (mfEvalMode 'total'), with setDesignSetup";
    let reason = match (mode, side, side_alone) {
        ("symmetric", "back", _) => {
            "in symmetric mode the back mirrors the front; edit the front".to_owned()
        }
        ("front_only", "back", true) | ("back_only", "front", true) => {
            format!("a {mode} design scored on its side alone does not evaluate the {side}{reopen}")
        }
        _ => return Ok(key),
    };
    Err(json!({
        "code": "closedSide",
        "fields": { "call": "setLayer", "side": side, "surfaceMode": mode },
        "message": format!("setLayer: {reason}"),
    }))
}

fn apply_layer_options(
    layer: &mut Map<String, Value>,
    options: &Map<String, Value>,
    raw: &Value,
    catalogs: &Arc<Catalogs>,
) -> Result<(), Value> {
    let material = options.get("material");
    let qwot = options.get("qwot");
    let design = if material.is_some() || qwot.is_some() {
        Some(parse_design(raw, catalogs)?)
    } else {
        None
    };
    if let (Some(material), Some(design)) = (material, &design) {
        let id = material.as_str().unwrap_or_default();
        if id.is_empty() || design.material(id).is_err() {
            let shown = material
                .as_str()
                .map_or_else(|| material.to_string(), str::to_owned);
            return Err(error(format!("Unknown material '{shown}'")));
        }
        layer.insert("material".into(), material.clone());
    }
    let mut thickness = options.get("thickness").cloned();
    if let (Some(qwot), Some(design)) = (qwot, &design) {
        if thickness.is_some() {
            return Err(error("setLayer: give thickness or qwot, not both"));
        }
        let id = layer
            .get("material")
            .and_then(Value::as_str)
            .unwrap_or_default();
        thickness = Some(qwot_thickness(design, id, qwot)?);
    }
    if let Some(value) = thickness {
        positive("thickness", "a physical thickness in nm above 0", &value)?;
        layer.insert("thickness".into(), value);
    }
    if let Some(value) = options.get("locked") {
        if !value.is_boolean() {
            return Err(bad_value("setLayer", "locked", "true or false", value));
        }
        layer.insert("locked".into(), value.clone());
    }
    Ok(())
}

fn positive(option: &str, takes: &str, value: &Value) -> Result<f64, Value> {
    value
        .as_f64()
        .filter(|value| value.is_finite() && *value > 0.0)
        .ok_or_else(|| bad_value("setLayer", option, takes, value))
}

fn qwot_thickness(design: &Design, id: &str, value: &Value) -> CallResult {
    let qwot = positive("qwot", "a quarter-wave optical thickness above 0", value)?;
    let wavelength = design.reference_wavelength_nm();
    let wavelength = if wavelength == 0.0 { 550.0 } else { wavelength };
    let index = design
        .material(id)
        .ok()
        .map(|material| material.nk(wavelength).n);
    if let Some(n) = index.filter(|n| n.is_finite() && *n > 0.0) {
        return Ok(json!(qwot * wavelength / (4.0 * n)));
    }
    let reason = index.map_or_else(
        || "resolves to nothing".to_owned(),
        |n| format!("has n = {n} at {wavelength} nm"),
    );
    Err(json!({
        "code": "noQwot",
        "fields": { "call": "setLayer", "material": id, "wavelength": wavelength, "n": index },
        "message": format!("setLayer: the layer's material '{id}' {reason}, so it has no quarter wave; give its thickness in nm"),
    }))
}

fn mirror_front(front: &Value) -> Vec<Value> {
    front
        .as_array()
        .into_iter()
        .flatten()
        .rev()
        .cloned()
        .map(|mut layer| {
            if let Some(fields) = layer.as_object_mut() {
                let id = fields.get("id").map_or_else(
                    || "undefined".to_owned(),
                    |id| id.as_str().map_or_else(|| id.to_string(), str::to_owned),
                );
                fields.insert("id".into(), Value::from(format!("b-{id}")));
            }
            layer
        })
        .collect()
}
