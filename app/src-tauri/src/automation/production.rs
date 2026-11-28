mod export;
mod monitor;
mod stress;
mod surfaces;

use super::{CallResult, error, parse_design};
use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    if name == "inhomogeneities" {
        return inhomogeneities(args, args.first().unwrap_or(&Value::Null), catalogs);
    }
    let design = parse_design(args.first().unwrap_or(&Value::Null), catalogs)?;
    let options = args
        .get(usize::from(name == "exportProcess") + 1)
        .unwrap_or(&Value::Null);
    match name {
        "processSteps" => monitor::process_steps(&design, options),
        "exportProcess" => {
            export::export_process(&design, args.get(1).unwrap_or(&Value::Null), options)
        }
        "monitorWorksheet" => monitor::worksheet(&design, options),
        "stress" => stress::stress(&design, options),
        "roughness" => surfaces::roughness(&design, options),
        _ => Err(error(format!("Unknown production call '{name}'."))),
    }
}

pub(super) fn inhomogeneities(
    args: &[Value],
    original: &Value,
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let design = parse_design(args.first().unwrap_or(&Value::Null), catalogs)?;
    let options = args.get(1).unwrap_or(&Value::Null);
    surfaces::inhomogeneities(&design, options, original, catalogs)
}

pub(super) fn check_options(call: &str, options: &Value, known: &[&str]) -> Result<(), Value> {
    if !options.is_null() && !options.is_object() {
        return Err(error(format!(
            "{call}: the options are an object of {}",
            known.join(", ")
        )));
    }
    check_keys(call, options, known, "")
}

fn check_keys(call: &str, options: &Value, known: &[&str], prefix: &str) -> Result<(), Value> {
    if let Some(key) = options
        .as_object()
        .and_then(|object| object.keys().find(|key| !known.contains(&key.as_str())))
    {
        let option = format!("{prefix}{key}");
        let choices: Vec<_> = known
            .iter()
            .map(|key| {
                if prefix == "chips." {
                    format!("{prefix}{key}")
                } else {
                    (*key).to_owned()
                }
            })
            .collect();
        return Err(json!({
            "code": "unknownOption",
            "message": format!("{call}: unknown option '{option}'; the options are {}", choices.join(", ")),
            "fields": { "call": call, "option": option, "options": choices },
        }));
    }
    Ok(())
}

fn bad_value(call: &str, option: &str, takes: &str, value: &Value) -> Value {
    json!({
        "code": "badValue",
        "message": format!("{call}: {option} is {takes}, not {value}"),
        "fields": { "call": call, "option": option, "takes": takes, "value": value },
    })
}

fn number(
    (call, options): (&str, &Value),
    key: &str,
    default: f64,
    takes: &str,
    allowed: impl FnOnce(f64) -> bool,
) -> Result<f64, Value> {
    let Some(value) = options.get(key) else {
        return Ok(default);
    };
    value
        .as_f64()
        .filter(|&n| allowed(n))
        .ok_or_else(|| bad_value(call, key, takes, value))
}

fn choice<'a>(
    call: &str,
    options: &'a Value,
    key: &str,
    default: &'a str,
    choices: &[&str],
) -> Result<&'a str, Value> {
    let Some(value) = options.get(key) else {
        return Ok(default);
    };
    value
        .as_str()
        .filter(|text| choices.contains(text))
        .ok_or_else(|| {
            let terms: Vec<_> = choices.iter().map(|term| format!("'{term}'")).collect();
            let (last, first) = terms
                .split_last()
                .expect("choice has at least one allowed value");
            bad_value(call, key, &format!("{} or {last}", first.join(", ")), value)
        })
}

fn require_resolved(design: &Design) -> Result<(), Value> {
    let missing = design.unresolved_materials();
    if !missing.is_empty() {
        return Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )));
    }
    Ok(())
}

fn wavelength_band(
    call: &str,
    options: &Value,
    keys: [&str; 2],
    defaults: [f64; 3],
) -> Result<[f64; 3], Value> {
    let [first, last] = keys;
    let [start, end] = [first, last].map(|key| options.get(key));
    let from = start.map_or(Some(defaults[0]), Value::as_f64);
    let to = end.map_or(Some(defaults[1]), Value::as_f64);
    let Some((from, to)) = from.zip(to).filter(|(from, to)| *from > 0.0 && from < to) else {
        return Err(json!({
            "code": "wavelengthRange",
            "message": format!("{call}: {first} and {last} are wavelengths in nm, 0 < {first} < {last}"),
            "fields": { "call": call, "from": from, "to": to },
        }));
    };
    let step = number(
        (call, options),
        "step",
        defaults[2],
        "a wavelength step in nm above 0",
        |n| n > 0.0,
    )?;
    let points = ((to - from) / step).floor() + 1.0;
    if points > 1_000_000.0 {
        return Err(error(format!(
            "{call}: {points} points (wavelengths times angles) is more than 1000000; take a larger step"
        )));
    }
    Ok([from, to, step])
}
