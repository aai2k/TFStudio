use serde_json::{Map, Value, json};

use super::{Stats, array, at, items, merge, range, take};

pub(super) fn adapt(name: &str, mut raw: Value, values: bool) -> Value {
    match name {
        "processSteps" => return process_steps(raw, values),
        "monitorWorksheet" => {
            let mut flagged = 0;
            for row in items(&mut raw, "rows") {
                flagged += usize::from(row["poor"] == true);
                if !values {
                    take(row, "curve");
                }
            }
            raw["flagged"] = json!(flagged);
        }
        "needleProfile" => needle_profile(&mut raw, values),
        "pulseAnalysis" => pulse(&mut raw, values),
        "inhomogeneities" | "roughness" => return interfaces(name, raw, values),
        _ => {}
    }
    raw
}

fn process_steps(mut raw: Value, values: bool) -> Value {
    let span = range(array(&raw["wavelength"]), "pointCount");
    if !values {
        take(&mut raw, "wavelength");
        raw["bare"] = Stats::of(&raw["bare"]).view();
        for step in items(&mut raw, "steps") {
            let samples = take(step, "values");
            *step = merge(step.take(), Stats::of(&samples).view());
        }
    }
    merge(raw, span)
}

fn needle_profile(raw: &mut Value, values: bool) {
    let candidates = array(&raw["candidates"]);
    let count = candidates.len();
    let mut steepest = Map::new();
    let mut improving = 0;
    for candidate in candidates {
        let material = candidate["material"].as_str().unwrap_or_default();
        let gradient = candidate["gradient"].as_f64();
        improving += usize::from(gradient.is_some_and(|value| value < 0.0));
        let best = steepest
            .entry(material)
            .or_insert_with(|| candidate.clone());
        if gradient
            .zip(best["gradient"].as_f64())
            .is_some_and(|(gradient, best)| gradient < best)
        {
            *best = candidate.clone();
        }
    }
    raw["count"] = json!(count);
    raw["improving"] = json!(improving);
    raw["steepest"] = json!(
        steepest
            .into_iter()
            .map(|(_, value)| value)
            .collect::<Vec<_>>()
    );
    if !values {
        take(raw, "candidates");
    }
}

fn pulse(raw: &mut Value, values: bool) {
    let mut spectrum = take(raw, "spectrum");
    let band = take(&mut spectrum, "band");
    raw["band"] = band;
    if values {
        raw["spectrum"] = spectrum;
    } else {
        let counts = |curves: &Value| -> Map<String, Value> {
            curves
                .as_object()
                .into_iter()
                .flatten()
                .filter_map(|(name, curve)| {
                    let samples = curve
                        .get("t")
                        .or_else(|| curve.get("wavelength"))?
                        .as_array()?;
                    Some((name.clone(), json!(samples.len())))
                })
                .collect()
        };
        raw["samples"] = json!({"time": counts(&take(raw, "time")), "spectrum": counts(&spectrum)});
    }
}

fn interfaces(name: &str, mut raw: Value, values: bool) -> Value {
    let span = range(array(&raw["wavelength"]), "pointCount");
    if values {
        return merge(raw, span);
    }
    let xs = take(&mut raw, "wavelength");
    if name == "roughness" {
        for key in ["smooth", "rough"] {
            raw[key] = json!({"T": Stats::of(&raw[key]["T"]).mean(), "R": Stats::of(&raw[key]["R"]).mean()});
        }
        let loss = Stats::of(&raw["loss"]);
        raw["loss"] = json!({"mean": loss.mean(), "max": loss.max(), "at": at(&xs, loss.max)});
    } else {
        let largest = |before: &Value, after: &Value| {
            let mut best: Option<(usize, f64)> = None;
            for (i, (a, b)) in array(before).iter().zip(array(after)).enumerate() {
                if let Some((a, b)) = a.as_f64().zip(b.as_f64())
                    && best.is_none_or(|(_, best)| (b - a).abs() > best.abs())
                {
                    best = Some((i, b - a));
                }
            }
            json!({"change": best.map(|(_, change)| change), "at": at(&xs, best)})
        };
        let mut changes = Map::new();
        for channel in ["T", "R", "A"] {
            changes.insert(
                channel.into(),
                largest(&raw["homogeneous"][channel], &raw["graded"][channel]),
            );
        }
        raw["largestChange"] = Value::Object(changes);
        for key in ["homogeneous", "graded"] {
            raw[key] = json!({
                "T": Stats::of(&raw[key]["T"]).view(),
                "R": Stats::of(&raw[key]["R"]).view(),
                "A": Stats::of(&raw[key]["A"]).view(),
            });
        }
    }
    merge(raw, span)
}
