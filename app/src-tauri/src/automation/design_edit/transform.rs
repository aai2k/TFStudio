use std::collections::HashMap;
use std::collections::hash_map::RandomState;
use std::hash::BuildHasher;

use tf_refine::Rng;

use super::{
    Arc, CallResult, Catalogs, Map, Side, Value, check, design_arg, mode, number, open_side,
    options, parse_design, shown, truthy, wavelength, with_layers,
};
use serde_json::json;
use tf_design::new_layer_id;

pub(super) fn apply(call: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let design = design_arg(args, call)?;
    match call {
        "copySide" => copy_side(design, args.get(1)),
        "scaleThicknesses" => scale(design, args.get(1)),
        "quantize" => quantize(design, args.get(1), catalogs),
        "perturb" => perturb(design, args.get(1)),
        _ => flip(design, args.get(1)),
    }
}

fn edited_side(call: &str, design: &Value, opt: Option<&Value>) -> Result<Side, Value> {
    let default = Value::from(if mode(design) == "back_only" {
        "back"
    } else {
        "front"
    });
    let chosen = opt.filter(|value| !value.is_null()).unwrap_or(&default);
    let side = Side::parse(chosen);
    check(
        call,
        "side",
        Some(chosen),
        side.is_some(),
        "'front' or 'back'",
    )?;
    open_side(call, design, side.unwrap_or(Side::Front))
}

fn scaled_layers(
    design: &Value,
    side: Side,
    mut scale: impl FnMut(&Value) -> Option<f64>,
) -> Vec<Value> {
    side.layers(design)
        .iter()
        .cloned()
        .map(|mut layer| {
            if !truthy(&layer["locked"])
                && let Some(thickness) = scale(&layer)
                && let Some(fields) = layer.as_object_mut()
            {
                fields.insert("thickness".to_owned(), json!(thickness));
            }
            layer
        })
        .collect()
}

fn scale(mut design: Value, input: Option<&Value>) -> CallResult {
    let call = "scaleThicknesses";
    let opts = options(input, call, &["factor", "side"])?;
    let factor = number(
        call,
        "factor",
        opts.get("factor"),
        |n| n > 0.0,
        "a number above 0",
    )?;
    let side = edited_side(call, &design, opts.get("side"))?;
    let layers = scaled_layers(&design, side, |layer| Some(thickness(layer) * factor));
    with_layers(&mut design, side, layers);
    Ok(design)
}

pub(super) fn thickness(layer: &Value) -> f64 {
    let Some(d) = layer.get("thickness") else {
        return f64::NAN;
    };
    match d {
        Value::Null | Value::Bool(false) => 0.0,
        Value::Bool(true) => 1.0,
        Value::String(s) if s.trim().is_empty() => 0.0,
        Value::String(s) => s.trim().parse().unwrap_or(f64::NAN),
        _ => d.as_f64().unwrap_or(f64::NAN),
    }
}

const QUANTIZE: &str = "quantize";

#[derive(Clone, Copy)]
enum Rounding {
    Decimals(f64),
    Step(f64),
    Wave(f64),
}

fn rounding(opts: &Map<String, Value>) -> Result<Rounding, Value> {
    let mode = opts.get("mode").and_then(Value::as_str);
    let value = opts.get("value").filter(|value| !value.is_null());
    let positive = |n| n > 0.0;
    match mode {
        Some("decimals") => {
            let places = number(
                QUANTIZE,
                "value",
                value.or(Some(&Value::from(2))),
                |n| (0.0..=8.0).contains(&n) && n.fract() == 0.0,
                "a whole number of decimal places from 0 to 8",
            )?;
            Ok(Rounding::Decimals(10_f64.powi(places as i32)))
        }
        Some("qwot") => Ok(Rounding::Wave(number(
            QUANTIZE,
            "value",
            value.or(Some(&Value::from(1))),
            positive,
            "a number of quarter waves above 0",
        )?)),
        Some("step") => Ok(Rounding::Step(number(
            QUANTIZE,
            "value",
            value.or(Some(&Value::from(0.1))),
            positive,
            "a step in nm above 0",
        )?)),
        _ => {
            check(
                QUANTIZE,
                "mode",
                opts.get("mode"),
                false,
                "'decimals', 'step' or 'qwot'",
            )?;
            unreachable!()
        }
    }
}

fn quantize(mut raw: Value, input: Option<&Value>, catalogs: &Arc<Catalogs>) -> CallResult {
    let mut opts = options(input, QUANTIZE, &["mode", "value", "side"])?;
    opts.entry("mode").or_insert(Value::from("step"));
    let rounding = rounding(&opts)?;
    let side = edited_side(QUANTIZE, &raw, opts.get("side"))?;
    let design = match rounding {
        Rounding::Wave(_) => Some(parse_design(&raw, catalogs)?),
        _ => None,
    };
    let lambda = wavelength(&raw);
    let layers = scaled_layers(&raw, side, |layer| {
        let old = thickness(layer);
        if !old.is_finite() {
            return None;
        }
        let next = match rounding {
            Rounding::Decimals(scale) => round_js(old * scale) / scale,
            Rounding::Step(step) => round_js(old / step) * step,
            Rounding::Wave(multiple) => {
                let n = design
                    .as_ref()?
                    .material(layer["material"].as_str().unwrap_or_default())
                    .ok()?
                    .nk(lambda)
                    .n;
                if !(n.is_finite() && n > 0.0 && lambda > 0.0) {
                    return None;
                }
                let step = multiple * lambda / (4.0 * n);
                round_js(old / step) * step
            }
        };
        if (next - old).abs() < 1e-12 {
            None
        } else {
            Some(nonnegative(next))
        }
    });
    with_layers(&mut raw, side, layers);
    Ok(raw)
}

fn round_js(n: f64) -> f64 {
    let floor = n.floor();
    if n - floor >= 0.5 { floor + 1.0 } else { floor }
}

fn nonnegative(n: f64) -> f64 {
    if n < 0.0 { 0.0 } else { n }
}

fn perturb(mut design: Value, input: Option<&Value>) -> CallResult {
    let call = "perturb";
    let opts = options(input, call, &["percent", "side", "seed"])?;
    let percent = number(
        call,
        "percent",
        opts.get("percent").or(Some(&Value::from(2))),
        |n| n > 0.0 && n <= 100.0,
        "a percentage above 0 and up to 100",
    )?;
    let seed = opts
        .get("seed")
        .filter(|v| !v.is_null())
        .map(|value| {
            number(
                call,
                "seed",
                Some(value),
                |n| (1.0..=f64::from(u32::MAX)).contains(&n) && n.fract() == 0.0,
                "a whole number from 1 to 2^32 - 1, or null for a fresh one",
            )
        })
        .transpose()?;
    let side = edited_side(call, &design, opts.get("side"))?;
    let seed = seed.map_or_else(
        || (RandomState::new().hash_one(0_u32) as u32).max(1),
        |seed| seed as u32,
    );
    let mut rng = Rng::new(seed);
    let kicks: HashMap<String, f64> = side
        .layers(&design)
        .iter()
        .map(|layer| (id_key(layer), rng.uniform() * 2.0 - 1.0))
        .collect();
    let layers = scaled_layers(&design, side, |layer| {
        let kick = kicks.get(&id_key(layer))?;
        Some(nonnegative(
            thickness(layer) * (1.0 + percent / 100.0 * kick),
        ))
    });
    with_layers(&mut design, side, layers);
    Ok(json!({ "design": design, "seed": seed }))
}

fn id_key(layer: &Value) -> String {
    layer
        .get("id")
        .map_or_else(|| "undefined".to_owned(), shown)
}

fn copy_side(mut design: Value, input: Option<&Value>) -> CallResult {
    let call = "copySide";
    let opts = options(input, call, &["from"])?;
    let from = opts.get("from");
    let side = from.and_then(Side::parse);
    check(call, "from", from, side.is_some(), "'front' or 'back'")?;
    let side = open_side(call, &design, side.unwrap_or(Side::Front))?;
    let other = if side == Side::Front {
        Side::Back
    } else {
        Side::Front
    };
    let layers = side
        .layers(&design)
        .iter()
        .rev()
        .map(|layer| {
            let mut layer = layer.as_object().cloned().unwrap_or_default();
            layer.insert("id".to_owned(), Value::from(new_layer_id()));
            Value::Object(layer)
        })
        .collect();
    design[other.key()] = Value::Array(layers);
    Ok(design)
}

fn flip(mut design: Value, input: Option<&Value>) -> CallResult {
    let call = "flipLayers";
    let opts = options(input, call, &["side"])?;
    let side = edited_side(call, &design, opts.get("side"))?;
    let layers = side.layers(&design).iter().rev().cloned().collect();
    with_layers(&mut design, side, layers);
    Ok(design)
}
