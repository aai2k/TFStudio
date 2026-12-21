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
use super::plot_points::MAX_POINTS;

fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64)
}

fn conditions(options: &Value) -> (FieldSide, FieldPolarization, f64) {
    let side = if options["side"] == "back" { FieldSide::Back } else { FieldSide::Front };
    let pol = match options["pol"].as_str() {
        Some("s") => FieldPolarization::S,
        Some("p") => FieldPolarization::P,
        _ => FieldPolarization::Average,
    };
    (side, pol, options["theta"].as_f64().unwrap_or(0.0))
}

/// The profile of each design in `payload.designs` under `payload.options`: `lambda` in nm,
/// `theta` in degrees, `pol` (`avg`, `s` or `p`), `side` (`front` or `back`) and `refLambda`,
/// the wavelength of the depth axes, in nm (the design's own where it is not above 0). A
/// design with no layer on the side has `null`.
pub(super) fn profiles(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let options = payload.get("options").ok_or("The payload has no options.")?;
    let wavelength_nm = number(options.get("lambda")).ok_or("The options have no wavelength.")?;
    let (side, polarization, theta_deg) = conditions(options);
    let side_name = options.get("side").and_then(Value::as_str).unwrap_or("front");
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

// Each layer adds one interval of samples. Adjacent layers share an interface.
fn depth_count(design: &Design, side: FieldSide) -> usize {
    let layers = match side {
        FieldSide::Front => &design.front_layers,
        FieldSide::Back => &design.back_layers,
    };
    layers.iter().filter(|layer| layer.is_present()).count() * FIELD_SAMPLES_PER_LAYER + 1
}

fn map_row(field: DesignField, pol: FieldPolarization) -> Result<FieldProfile, String> {
    match pol {
        FieldPolarization::S => field.s,
        FieldPolarization::P => field.p,
        FieldPolarization::Average => field.average,
    }.ok_or_else(|| "Missing field profile".to_string())
}

/// Keep the profile's physical samples and send only the component being mapped.
/// The incident index can vary across the band, so each row carries its own.
pub(super) fn map(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let mut design = Design::from_json(&payload["design"].to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let options = &payload["options"];
    let (side, pol, theta) = conditions(options);
    let columns = depth_count(&design, side);
    if columns == 1 {
        return Ok(Value::Null);
    }
    let from = options["lambdaStart"].as_f64().unwrap_or_default();
    let to = options["lambdaEnd"].as_f64().unwrap_or_default();
    let step = options["lambdaStep"].as_f64().unwrap_or_default();
    if from <= 0.0 || to <= from || step <= 0.0 {
        return Ok(json!({ "errorKey": "errFieldBand" }));
    }
    let Ok(grid) = tf_optics::wavelength_grid_up_to(from, to, step, MAX_POINTS / columns) else {
        return Ok(json!({ "errorKey": "errGridTooLarge", "errorArgs": [MAX_POINTS] }));
    };
    if grid.len() < 2 || grid.windows(2).any(|w| w[0] >= w[1]) {
        return Ok(json!({ "errorKey": "errFieldBand" }));
    }
    let mut result = json!({ "y": grid });
    let mut rows = Vec::with_capacity(grid.len());
    let mut indices = Vec::with_capacity(grid.len());
    for wavelength in grid {
        let Some(field) = design_field(
            &design, side, wavelength, theta, pol, None, FIELD_SAMPLES_PER_LAYER,
        ).map_err(|e| e.to_string())? else {
            return Ok(Value::Null);
        };
        indices.push(field.incident_index);
        let row = map_row(field, pol)?;
        if rows.is_empty() {
            result["x"] = json!(row.z_nm);
            result["bounds"] = json!(row.layer_bounds_nm);
        }
        rows.push(match options["component"].as_str() {
            Some("tangential") => row.e2_tangential,
            Some("normal") => row.e2_normal,
            _ => row.e2,
        });
    }
    result["indices"] = json!(indices);
    result["rows"] = json!(rows);
    Ok(result)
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
    fn map_rows_are_the_profile_samples_on_both_faces() {
        for (face, side) in [("frontLayers", "front"), ("backLayers", "back")] {
            let mut design = coated(face);
            design[face].as_array_mut().unwrap().push(json!({
                "id": "b", "material": "builtin:SiO2", "thickness": 47.0
            }));
            for (pol, component, key) in [
                ("avg", "total", "e2"), ("s", "tangential", "e2Tangential"), ("p", "normal", "e2Normal"),
            ] {
                let mut req = request(design.clone(), pol, side);
                let mut options = req["options"].clone();
                options["lambdaStart"] = json!(500);
                options["lambdaEnd"] = json!(575);
                options["lambdaStep"] = json!(50);
                options["component"] = json!(component);
                let grid = map(json!({ "design": design, "options": options }), None).unwrap();
                assert_eq!(grid["y"], json!([500.0, 550.0, 575.0]));
                assert_eq!(grid["x"].as_array().unwrap().len(), 2 * FIELD_SAMPLES_PER_LAYER + 1);
                for (i, lambda) in grid["y"].as_array().unwrap().iter().enumerate() {
                    req["options"]["lambda"] = lambda.clone();
                    let profile = profiles(req.clone(), None).unwrap();
                    assert_eq!(grid["x"], profile[0][pol]["z"]);
                    assert_eq!(grid["bounds"], profile[0][pol]["layerBounds"]);
                    assert_eq!(grid["indices"][i], profile[0]["incidentIndex"]);
                    assert_eq!(grid["rows"][i], profile[0][pol][key]);
                }
            }
        }
    }

    #[test]
    fn map_checks_the_full_grid_size_before_sampling() {
        let evaluate = |side: &str, step: f64| map(json!({
            "design": coated("frontLayers"),
            "options": { "side": side, "lambdaStart": 400, "lambdaEnd": 800, "lambdaStep": step }
        }), None).unwrap();
        assert_eq!(evaluate("back", 5.0), Value::Null);
        assert_eq!(evaluate("front", 0.0)["errorKey"], "errFieldBand");
        assert_eq!(evaluate("front", 0.01)["errorKey"], "errGridTooLarge");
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
