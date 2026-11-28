//! The Material Dispersion window's spectrum, as `materialDispersionSpectrum` of the JavaScript
//! app (`utils/materials/materialDispersionSpectrum.js`) gives it: the phase, GD, GDD, TOD and
//! group index of a slab of one material on the window's grid, the one-sided values at each
//! table knot and the models the material was read with. The numbers are
//! `tf_optics::slab_spectrum`'s, held to the JavaScript's by that crate's reference test.

use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::{SlabPoint, SlabRefusal, SlabSpectrum, slab_spectrum};

fn number(value: Option<&Value>, default: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(default)
}

/// The spectrum of the material `payload.materialId` of `payload.design`, which carries the
/// material's record, from `start` to `end` nm for a slab `thicknessMm` thick. The answer is
/// `null` for a material that does not resolve.
pub(super) fn spectrum(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let id = payload.get("materialId").and_then(Value::as_str).ok_or("The payload has no material.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let Ok(material) = design.material(id) else {
        return Ok(Value::Null);
    };
    let name = [material.name(), material.id()].into_iter().find(|n| !n.is_empty()).unwrap_or("");
    let found = slab_spectrum(
        &material,
        number(payload.get("start"), 400.0),
        number(payload.get("end"), 800.0),
        number(payload.get("thicknessMm"), 1.0),
    );
    Ok(window_shape(&found, name))
}

/// One wavelength under the names the window reads. A number that is not finite is null.
fn value_shape(point: &SlabPoint, name: &str) -> Value {
    let mut shape = json!({
        "wavelengthNm": point.wavelength_nm,
        "valid": point.values.is_ok(),
        "model": point.model,
        "modelParts": point.model_parts.as_ref().map(|(n, k)| json!({ "n": n.to_json(), "k": k.to_json() })),
        "phaseModel": point.phase_model,
        "phaseContinuousOrder": point.phase_continuous_order,
    });
    let label = if name.is_empty() { "Material" } else { name };
    match &point.values {
        Ok(v) => {
            shape["phaseRad"] = json!(v.phase_rad);
            shape["gdFs"] = json!(v.gd_fs);
            shape["gddFs2"] = json!(v.gdd_fs2);
            shape["todFs3"] = json!(v.tod_fs3);
            shape["groupIndex"] = json!(v.group_index);
            shape["outsideRange"] = json!(point.outside_range);
        }
        Err(refusal) => {
            let (code, reason) = match refusal {
                SlabRefusal::NoDerivatives => ("noDerivatives", "third-order derivatives are unavailable"),
                SlabRefusal::Extinguished => ("extinguished", "direct pulse is extinguished at this thickness"),
            };
            shape["reason"] = json!(format!("{label}: {reason}"));
            shape["reasonCode"] = json!(code);
            shape["material"] = if name.is_empty() { Value::Null } else { json!(name) };
        }
    }
    shape["log10InternalTransmission"] = json!(point.log10_internal_transmission);
    shape["maximumThicknessMm"] = json!(point.maximum_thickness_mm);
    shape
}

fn window_shape(spectrum: &SlabSpectrum, name: &str) -> Value {
    let values: Vec<Value> = spectrum.points.iter().map(|p| value_shape(p, name)).collect();
    json!({
        "lambda": spectrum.wavelengths_nm,
        "invalid": values.iter().filter(|v| v["valid"] == false).cloned().collect::<Vec<_>>(),
        "values": values,
        "materialName": name,
        "knotSamples": spectrum.knot_samples.iter().map(|k| json!({
            "index": k.index,
            "wavelengthNm": k.wavelength_nm,
            "gd": k.gd_fs,
            "gdd": k.gdd_fs2,
            "tod": k.tod_fs3,
            "cdc": k.cdc_fs_per_nm,
        })).collect::<Vec<_>>(),
        "model": spectrum.model,
        "phaseModel": spectrum.phase_model,
        "phaseContinuousOrder": spectrum.phase_continuous_order,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(id: &str, thickness_mm: f64) -> Value {
        json!({
            "design": { "name": "slab", "substrate": { "material": id }, "frontLayers": [], "backLayers": [] },
            "materialId": id, "start": 400, "end": 700, "thicknessMm": thickness_mm,
        })
    }

    #[test]
    fn a_slab_of_glass_has_a_group_index_above_its_index() {
        let answer = spectrum(request("builtin:BK7", 1.0), None).unwrap();
        let first = &answer["values"][0];
        assert_eq!(first["valid"], true);
        assert!(first["groupIndex"].as_f64().unwrap() > 1.5);
        assert_eq!(answer["materialName"], "BK7 (Schott)");
        assert_eq!(answer["lambda"].as_array().unwrap().len(), answer["values"].as_array().unwrap().len());
        // BK7's absorption is a PCHIP table, so its knots step in GDD and TOD.
        assert!(!answer["knotSamples"].as_array().unwrap().is_empty());
    }

    #[test]
    fn a_slab_too_thick_to_pass_light_says_why_and_a_missing_material_is_null() {
        let answer = spectrum(request("builtin:Si", 10.0), None).unwrap();
        let refused = answer["invalid"].as_array().unwrap();
        assert!(!refused.is_empty());
        assert_eq!(refused[0]["reasonCode"], "extinguished");
        assert!(refused[0]["reason"].as_str().unwrap().ends_with("direct pulse is extinguished at this thickness"));
        assert_eq!(spectrum(request("builtin:Nothing", 1.0), None).unwrap(), Value::Null);
        assert!(spectrum(json!({}), None).is_err());
    }
}
