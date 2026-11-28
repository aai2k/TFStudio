mod band;
mod pulse;
mod stack;

use super::wire::wire_number;
use super::{CallResult, error};
use serde_json::{Map, Value, json};
use std::sync::Arc;
use tf_materials::Catalogs;

const QUANTITIES: [&str; 9] = ["R", "T", "A", "Rs", "Rp", "Ts", "Tp", "As", "Ap"];

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    match name {
        "summarize" => summarize(args),
        "bandFeature" | "edgeShift" => band::call(name, args, catalogs),
        "indexProfile" | "layerThicknesses" | "designFacts" => stack::call(name, args, catalogs),
        "pulseAnalysis" | "setPulseSpectrum" => pulse::call(name, args, catalogs),
        _ => Err(error(format!("Unknown analysis call '{name}'."))),
    }
}

fn options<'a>(
    name: &str,
    args: &'a [Value],
    keys: &[&str],
) -> Result<Option<&'a Map<String, Value>>, Value> {
    let Some(raw) = args.get(1).filter(|raw| !raw.is_null()) else {
        return Ok(None);
    };
    let opts = raw.as_object().ok_or_else(|| {
        error(format!(
            "{name}: the options are an object of {}",
            keys.join(", ")
        ))
    })?;
    if let Some(key) = opts.keys().find(|key| !keys.contains(&key.as_str())) {
        return Err(json!({
            "code": "unknownOption",
            "message": format!("{name}: unknown option '{key}'; the options are {}", keys.join(", ")),
            "fields": {"call": name, "option": key, "options": keys},
        }));
    }
    Ok(Some(opts))
}

fn bad_value(name: &str, key: &str, takes: &str, given: Option<&Value>) -> Value {
    let shown = given.map_or_else(|| "undefined".to_string(), Value::to_string);
    let mut fields = json!({"call": name, "option": key, "takes": takes});
    if let Some(given) = given {
        fields["value"] = given.clone();
    }
    json!({
        "code": "badValue",
        "message": format!("{name}: {key} is {takes}, not {shown}"),
        "fields": fields,
    })
}

struct ReportOptions<'a> {
    name: &'a str,
    values: Option<&'a Map<String, Value>>,
}

impl<'a> ReportOptions<'a> {
    fn parse(name: &'a str, args: &'a [Value], keys: &[&str]) -> Result<Self, Value> {
        Ok(Self {
            name,
            values: options(name, args, keys)?,
        })
    }

    fn get(&self, key: &str) -> Option<&'a Value> {
        self.values.and_then(|values| values.get(key))
    }

    fn bad_value(&self, key: &str, takes: &str) -> Value {
        bad_value(self.name, key, takes, self.get(key))
    }

    fn float(
        &self,
        key: &str,
        default: f64,
        takes: &str,
        valid: impl FnOnce(f64) -> bool,
    ) -> Result<f64, Value> {
        match self.get(key) {
            None => Ok(default),
            Some(value) => value
                .as_f64()
                .filter(|&n| valid(n))
                .ok_or_else(|| self.bad_value(key, takes)),
        }
    }

    fn string(
        &self,
        key: &str,
        default: &'a str,
        valid: &[&str],
        takes: &str,
    ) -> Result<&'a str, Value> {
        match self.get(key) {
            None => Ok(default),
            Some(value) => value
                .as_str()
                .filter(|v| valid.contains(v))
                .ok_or_else(|| self.bad_value(key, takes)),
        }
    }
}

fn summarize(args: &[Value]) -> CallResult {
    let result = args.first().unwrap_or(&Value::Null);
    if result.get("environments").is_some() {
        return Err(error(
            "summarize: result is one spectrum; summarize each entry of a spectrum with env: 'all' apart",
        ));
    }
    let opts = options("summarize", args, &["bands"])?;
    let invalid = || error("summarize: result is a spectrum with wavelengths and angle series");
    let lambda = result["lambda"].as_array().ok_or_else(invalid)?;
    let from = lambda.first().and_then(Value::as_f64).ok_or_else(invalid)?;
    let to = lambda.last().and_then(Value::as_f64).ok_or_else(invalid)?;
    let mut ranges = vec![(from, to)];
    if let Some(bands) = opts.and_then(|opts| opts.get("bands")) {
        let bad_bands = || error("summarize: bands is a list of { from, to } in nm, from <= to");
        for band in bands.as_array().ok_or_else(bad_bands)? {
            let bounds = band["from"].as_f64().zip(band["to"].as_f64());
            ranges.push(
                bounds
                    .filter(|(from, to)| from <= to)
                    .ok_or_else(bad_bands)?,
            );
        }
    }
    let mut summaries = Map::new();
    for (angle, series) in result["angles"].as_object().ok_or_else(invalid)? {
        let mut rows = Vec::new();
        for &(from, to) in &ranges {
            let mut row = json!({"from": from, "to": to});
            for quantity in QUANTITIES {
                let values = series[quantity].as_array().ok_or_else(invalid)?;
                row[quantity] = band_stats(lambda, values, from, to);
            }
            rows.push(row);
        }
        summaries.insert(angle.clone(), json!(rows));
    }
    Ok(Value::Object(summaries))
}

fn band_stats(lambda: &[Value], values: &[Value], from: f64, to: f64) -> Value {
    let mut sum = 0.0;
    let mut count = 0;
    let mut minimum = (f64::INFINITY, 0.0);
    let mut maximum = (f64::NEG_INFINITY, 0.0);
    for (wavelength, value) in lambda.iter().zip(values) {
        let Some(x) = wavelength.as_f64().filter(|x| (from..=to).contains(x)) else {
            continue;
        };
        let y = value.as_f64().unwrap_or(0.0);
        count += 1;
        sum += y;
        if y < minimum.0 {
            minimum = (y, x);
        }
        if y > maximum.0 {
            maximum = (y, x);
        }
    }
    if count == 0 {
        Value::Null
    } else {
        json!({"mean": wire_number(sum / f64::from(count)), "min": minimum.0, "minAt": minimum.1, "max": maximum.0, "maxAt": maximum.1})
    }
}
