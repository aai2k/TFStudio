//! The Electric Field window's profile, as `computeProfile` of the JavaScript app
//! (`eFieldEvaluation/profileModel.js`) gives it: for each design of the request the field
//! through one coating, for the polarization asked, with the layers that take part and the
//! wavelength the depth axes are read at. The numbers are `tf_optics::design_field`'s, held
//! to the JavaScript's by that crate's reference test.

use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::{
    DesignField, FIELD_SAMPLES_PER_LAYER, FieldPolarization, FieldSide, design_field,
};
use tmmcore::FieldProfile;

fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64)
}

/// The profile of each design in `payload.designs` under `payload.options`: `lambda` in nm,
/// `theta` in degrees, `pol` (`avg`, `s` or `p`), `side` (`front` or `back`) and `refLambda`,
/// the wavelength of the depth axes, in nm (the design's own where it is not above 0). A
/// design with no layer on the side has `null`.
pub(super) fn profiles(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let options = payload.get("options").ok_or("The payload has no options.")?;
    let wavelength_nm = number(options.get("lambda")).ok_or("The options have no wavelength.")?;
    let theta_deg = number(options.get("theta")).unwrap_or(0.0);
    let polarization = match options.get("pol").and_then(Value::as_str) {
        Some("s") => FieldPolarization::S,
        Some("p") => FieldPolarization::P,
        _ => FieldPolarization::Average,
    };
    let side_name = options.get("side").and_then(Value::as_str).unwrap_or("front");
    let side = if side_name == "back" { FieldSide::Back } else { FieldSide::Front };
    let reference_nm = number(options.get("refLambda"));
    let mut answers = Vec::with_capacity(designs.len());
    for raw in designs {
        let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
        design.catalogs = catalogs.clone();
        let field = design_field(
            &design, side, wavelength_nm, theta_deg, polarization, reference_nm, FIELD_SAMPLES_PER_LAYER,
        )
        .map_err(|e| e.to_string())?;
        answers.push(field.map_or(Value::Null, |f| window_shape(&f, side_name)));
    }
    Ok(Value::Array(answers))
}

/// One profile under the names the window reads.
fn profile_shape(profile: &FieldProfile) -> Value {
    json!({
        "z": profile.z_nm,
        "e2": profile.e2,
        "e2Tangential": profile.e2_tangential,
        "e2Normal": profile.e2_normal,
        "layerBounds": profile.layer_bounds_nm,
        "nLayers": profile.layer_count,
    })
}

fn window_shape(field: &DesignField, side: &str) -> Value {
    let mut shape = json!({
        "validLayers": field.layers.iter().map(|layer| json!({
            "n": layer.index_nk,
            "nRef": layer.reference_index,
            "d": layer.thickness_nm,
            "materialId": layer.material_id,
        })).collect::<Vec<_>>(),
        "side": side,
        "incidentIndex": field.incident_index,
        "refLambda": field.reference_nm,
    });
    for (key, profile) in [("s", &field.s), ("p", &field.p), ("avg", &field.average)] {
        if let Some(profile) = profile {
            shape[key] = profile_shape(profile);
        }
    }
    shape
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated(side: &str) -> Value {
        let layers = json!([{ "id": "a", "material": "builtin:MgF2", "thickness": 100.0 }]);
        let mut design = json!({
            "name": "AR", "substrate": { "material": "builtin:BK7" },
            "frontLayers": [], "backLayers": [], "referenceWavelength": 550.0,
        });
        design[side] = layers;
        design
    }

    fn request(design: Value, pol: &str, side: &str) -> Value {
        json!({
            "designs": [design],
            "options": { "lambda": 550, "theta": 20, "pol": pol, "side": side, "refLambda": null },
        })
    }

    #[test]
    fn natural_light_gives_s_p_and_their_mean_and_one_polarization_gives_itself() {
        let answer = profiles(request(coated("frontLayers"), "avg", "front"), None).unwrap();
        let one = &answer[0];
        let (s, p, avg) = (&one["s"], &one["p"], &one["avg"]);
        let at = |profile: &Value, i: usize| profile["e2"][i].as_f64().unwrap();
        assert!((at(avg, 5) - (at(s, 5) + at(p, 5)) / 2.0).abs() < 1e-15);
        assert_eq!(one["validLayers"][0]["materialId"], "builtin:MgF2");
        assert_eq!(one["validLayers"][0]["d"], 100.0);
        // With no wavelength given the design's own is the one the depth is read at.
        assert_eq!(one["refLambda"], 550.0);
        assert_eq!(one["side"], "front");
        let only_p = profiles(request(coated("frontLayers"), "p", "front"), None).unwrap();
        assert!(only_p[0].get("s").is_none() && only_p[0].get("avg").is_none());
        assert!(only_p[0]["p"]["e2"].as_array().unwrap().len() > 10);
    }

    #[test]
    fn a_side_with_no_layers_has_no_profile() {
        let answer = profiles(request(coated("frontLayers"), "avg", "back"), None).unwrap();
        assert_eq!(answer[0], Value::Null);
        assert!(profiles(json!({ "options": {} }), None).is_err());
    }
}
