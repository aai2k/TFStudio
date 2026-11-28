use serde_json::{Value, json};

use super::{Stats, array, items, merge, range, take};

pub(in crate::mcp) fn file(name: &str, mut raw: Value, values: bool) -> Value {
    if values {
        return raw;
    }
    match name {
        "readZemaxCoating" => {
            for material in items(&mut raw, "materials") {
                let xs = take(material, "wavelength");
                let span = Stats::of(&xs);
                material["points"] = json!(span.count);
                material["from"] = json!(span.min());
                material["to"] = json!(span.max());
                for key in ["n", "k"] {
                    take(material, key);
                }
            }
            for coating in items(&mut raw, "coatings") {
                let layers = take(coating, "layers");
                coating["layerCount"] = json!(layers.as_array().map(Vec::len));
            }
        }
        "readCodevCoating" => {
            let wavelengths = Stats::of(&take(&mut raw, "wavelengths"));
            raw["wavelengthCount"] = json!(wavelengths.count);
            raw["from"] = json!(wavelengths.min());
            raw["to"] = json!(wavelengths.max());
            raw["layerCount"] = json!(array(&take(&mut raw, "layers")).len());
        }
        _ => {
            for curve in items(&mut raw, "curves") {
                let xs = take(curve, "wavelength");
                take(curve, "values");
                *curve = merge(curve.take(), range(array(&xs), "points"));
            }
        }
    }
    raw
}
