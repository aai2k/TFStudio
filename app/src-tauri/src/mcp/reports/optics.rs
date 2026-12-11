use serde_json::{Map, Value, json};

use super::{Stats, array, at, counted, extremes, items, merge, range, take};

pub(super) fn adapt(name: &str, mut raw: Value, values: bool) -> Value {
    match name {
        "indexProfile" => counted(&mut raw, "layers", "layerCount", values),
        "layerThicknesses" => counted(&mut raw, "rows", "rowCount", values),
        "designFacts" => {
            if !values {
                take(&mut raw, "qwot");
            }
        }
        "color" => {
            if !values {
                for key in ["white", "whiteXy", "luv", "uv1976", "uv1960", "hunterLab"] {
                    take(&mut raw, key);
                }
            }
        }
        "integrals" => {
            for row in items(&mut raw, "rows").filter(|_| !values) {
                if let Some(row) = row.as_object_mut() {
                    row.retain(|key, _| {
                        ["key", "quantity", "value", "covered"].contains(&key.as_str())
                    });
                }
            }
        }
        "measuredDifference" => return measured_difference(raw, values),
        "edgeShift" => edge_shift(&mut raw, values),
        "edgeFilter" => {
            let solutions = array(&raw["solutions"]);
            let count = solutions.len();
            if !values {
                let best = solutions.first().cloned().unwrap_or_default();
                take(&mut raw, "solutions");
                raw["best"] = best;
            }
            raw["count"] = json!(count);
        }
        "designDifferences" if !values => return design_differences(raw),
        "admittance" => admittance(&mut raw, values),
        "electricField" => field(&mut raw, values),
        "ellipsometry" => return ellipsometry(raw, values),
        "ellipsometryVsAngle" => {
            let count = array(&raw["angle"]).len();
            if !values {
                let angles = take(&mut raw, "angle");
                for field in ["psi", "delta"] {
                    raw[field] = extremes(&angles, &raw[field]);
                }
            }
            raw["pointCount"] = json!(count);
        }
        "groupDelay" | "materialDispersion" => return dispersion(name, raw, values),
        _ => {}
    }
    raw
}

pub(in crate::mcp) fn antireflection_limit(mut raw: Value, values: bool) -> Value {
    if !values {
        let rows = array(&raw["rows"]);
        let (first, last) = (rows.first().cloned(), rows.last().cloned());
        raw["first"] = json!(first);
        raw["last"] = json!(last);
    }
    counted(&mut raw, "rows", "rowCount", values);
    raw
}

pub(in crate::mcp) fn tilted_admittances(mut raw: Value, values: bool) -> Value {
    let span = range(array(&raw["wavelength"]), "pointCount");
    if !values {
        let wavelengths = take(&mut raw, "wavelength");
        for material in items(&mut raw, "series") {
            let outside = take(material, "outside");
            material["outsideCount"] =
                json!(array(&outside).iter().filter(|v| **v == true).count());
            for pol in ["s", "p"] {
                for part in ["re", "im"] {
                    material[pol][part] = extremes(&wavelengths, &material[pol][part]);
                }
            }
        }
    }
    merge(raw, span)
}

fn edge_shift(raw: &mut Value, values: bool) {
    raw["angleCount"] = json!(array(&raw["angles"]).len());
    raw["notCrossedCount"] = json!(
        array(&raw["edge"])
            .iter()
            .filter(|value| value.is_null())
            .count()
    );
    if !values {
        let angles = take(raw, "angles");
        for key in ["edge", "shift"] {
            raw[key] = extremes(&angles, &raw[key]);
        }
        for key in ["peak", "peakValue", "levelValue", "reason"] {
            take(raw, key);
        }
    }
}

fn design_differences(mut raw: Value) -> Value {
    let differences = take(&mut raw, "layers");
    let layers = array(&differences);
    let count = |side| layers.iter().filter(|layer| layer["side"] == side).count();
    let mut largest: Option<(f64, &Value)> = None;
    for layer in layers {
        if let Some(change) = layer["change"].as_f64()
            && largest.is_none_or(|(best, _)| change.abs() > best)
        {
            largest = Some((change.abs(), layer));
        }
    }
    raw["layersDiffering"] = json!({"front": count("front"), "back": count("back")});
    raw["largestChange"] = largest.map_or(Value::Null, |(_, layer)| {
        json!({
            "side": layer["side"], "number": layer["number"], "change": layer["change"],
        })
    });
    raw["environmentsDiffering"] = take(&mut raw, "environments");
    raw
}

fn measured_difference(mut raw: Value, values: bool) -> Value {
    let span = range(array(&raw["wavelength"]), "points");
    if !values {
        let xs = take(&mut raw, "wavelength");
        raw["deviation"] = extremes(&xs, &raw["deviation"]);
        take(&mut raw, "measured");
        take(&mut raw, "design");
    }
    merge(raw, span)
}

fn admittance(raw: &mut Value, values: bool) {
    raw["layerCount"] = json!(array(&raw["s"]["arcs"]).len());
    if !values {
        for pol in ["s", "p"] {
            let locus = take(raw, pol);
            let end = array(&locus["boundaries"]).last().unwrap_or(&Value::Null);
            let square = |key| end["gamma"][key].as_f64().map(|part| part * part);
            raw[pol] = json!({
                "eta0": locus["eta0"], "etaSubstrate": locus["etaSubstrate"], "Y": end["Y"],
                "gamma": end["gamma"], "R": square("re").zip(square("im")).map(|(re, im)| re + im),
            });
        }
    }
}

fn field(raw: &mut Value, values: bool) {
    raw["layerCount"] = json!(array(&raw["layers"]).len());
    raw["sampleCount"] = json!(array(&raw["z"]).len());
    let mut peaks = Map::new();
    for pol in ["s", "p", "avg"] {
        let point = Stats::of(&raw[pol]["e2"]).max;
        let z = at(&raw["z"], point).and_then(Value::as_f64);
        let layers = array(&raw["layers"]);
        let layer = layers
            .iter()
            .find(|layer| {
                z.zip(layer["end"].as_f64())
                    .is_some_and(|(z, end)| z <= end)
            })
            .or_else(|| layers.last())
            .unwrap_or(&Value::Null);
        peaks.insert(pol.into(), json!({
            "e2": point.map(|(_, e2)| e2), "amplitude": at(&raw[pol]["amplitude"], point),
            "z": z, "depth": at(&raw["depth"], point), "layer": layer["number"], "material": layer["material"],
        }));
    }
    raw["peak"] = Value::Object(peaks);
    if !values {
        for key in ["z", "depth", "layers", "s", "p", "avg"] {
            take(raw, key);
        }
    }
}

fn ellipsometry(mut raw: Value, values: bool) -> Value {
    let span = range(array(&raw["wavelength"]), "pointCount");
    if !values {
        let xs = take(&mut raw, "wavelength");
        for angle in items(&mut raw, "angles") {
            *angle = json!({"angle": angle["angle"], "psi": extremes(&xs, &angle["psi"]), "delta": extremes(&xs, &angle["delta"])});
        }
    }
    merge(raw, span)
}

fn reasons(hits: &Value) -> Vec<&Value> {
    let mut reasons = Vec::new();
    for hit in array(hits) {
        if let Some(reason) = hit.get("reason")
            && !reasons.contains(&reason)
        {
            reasons.push(reason);
        }
    }
    reasons
}

fn dispersion(name: &str, mut raw: Value, values: bool) -> Value {
    let span = range(array(&raw["wavelength"]), "pointCount");
    raw["knotCount"] = json!(array(&raw["knots"]).len());
    let (special_curve, hits) = if name == "groupDelay" {
        raw["invalidCount"] = json!(array(&raw["invalid"]).len());
        raw["invalidReasons"] = json!(reasons(&raw["invalid"]));
        ("phase", "invalid")
    } else {
        raw["outsideCount"] = json!(
            array(&raw["outside"])
                .iter()
                .filter(|item| !item.is_null())
                .count()
        );
        raw["maskedCount"] = json!(array(&raw["masked"]).len());
        raw["maskedReasons"] = json!(reasons(&raw["masked"]));
        raw["maskedThicknessLimit"] = json!(
            array(&raw["masked"])
                .iter()
                .filter_map(|hit| hit["maximumThickness"].as_f64())
                .min_by(f64::total_cmp)
        );
        ("groupIndex", "masked")
    };
    if !values {
        let xs = take(&mut raw, "wavelength");
        for key in ["outside", "knots", hits] {
            take(&mut raw, key);
        }
        for key in ["phase", "gd", "gdd", "cdc", "tod"] {
            raw[key] = extremes(&xs, &raw[key]);
        }
        if special_curve != "phase" {
            raw[special_curve] = extremes(&xs, &raw[special_curve]);
        }
    }
    merge(raw, span)
}
