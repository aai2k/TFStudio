//! The Admittance Diagram window's loci, as `buildDiagramData` of the JavaScript app
//! (`admittanceDiagram/model.js`) gives them: for each design of the request the admittance
//! loci of one coating for s and p light, one arc per layer, in the plane asked for. The
//! numbers are `tf_optics::admittance_loci`'s, held to the JavaScript's by that crate's
//! reference test.

use num_complex::Complex64;
use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::{AdmittanceSide, Locus, LocusPlane, LocusPolarization, admittance_loci};
use tmmcore::Polarization;

fn number(value: Option<&Value>, default: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(default)
}

fn text<'a>(value: Option<&'a Value>, default: &'a str) -> &'a str {
    value.and_then(Value::as_str).unwrap_or(default)
}

/// A complex value as the `[re, im]` pair the window reads; a part that is not a number is null.
fn pair(z: Complex64) -> Value {
    json!([z.re, z.im])
}

/// The loci of each design in `payload.designs` under `payload.conditions`: `lambda_nm`,
/// `theta_deg`, `pol` (`avg`, `s` or `p`), `side` (`front` or `back`) and `view`
/// (`admittance` or `reflection`). A design with no layer on the side has `null`.
pub(super) fn loci(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let conditions = payload.get("conditions").ok_or("The payload has no conditions.")?;
    let wavelength_nm = number(conditions.get("lambda_nm"), 550.0);
    let angle_deg = number(conditions.get("theta_deg"), 0.0);
    let polarization = match text(conditions.get("pol"), "avg") {
        "s" => LocusPolarization::S,
        "p" => LocusPolarization::P,
        _ => LocusPolarization::Both,
    };
    let side_name = text(conditions.get("side"), "front");
    let side = if side_name == "back" { AdmittanceSide::Back } else { AdmittanceSide::Front };
    let view_name = text(conditions.get("view"), "admittance");
    let plane = if view_name == "reflection" { LocusPlane::Reflection } else { LocusPlane::Admittance };
    let mut answers = Vec::with_capacity(designs.len());
    for raw in designs {
        let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
        design.catalogs = catalogs.clone();
        let found = admittance_loci(&design, side, wavelength_nm, angle_deg, polarization, plane)
            .map_err(|e| e.to_string())?;
        answers.push(found.map_or(Value::Null, |series| {
            Value::Array(series.iter().map(|locus| window_shape(locus, side_name, view_name)).collect())
        }));
    }
    Ok(Value::Array(answers))
}

/// One polarization's loci under the names the window reads.
fn window_shape(locus: &Locus, side: &str, view: &str) -> Value {
    json!({
        "pol": if locus.polarization == Polarization::S { "s" } else { "p" },
        "side": side,
        "view": view,
        "Y": locus.interfaces.iter().map(|&y| pair(y)).collect::<Vec<_>>(),
        "N": locus.layer_count,
        "arcs": locus.arcs.iter().map(|arc| json!({
            "k": arc.position,
            "layerNum": arc.layer_number,
            "material": arc.material_id,
            "re": arc.re,
            "im": arc.im,
        })).collect::<Vec<_>>(),
        "eta0": pair(locus.incident),
        "etaS": pair(locus.substrate),
        "marks": {
            "Y0": pair(locus.marks.front),
            "eta0": pair(locus.marks.incident),
            "etaS": pair(locus.marks.substrate),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated(side: &str) -> Value {
        let layers = json!([
            { "id": "a", "material": "builtin:MgF2", "thickness": 100.0 },
            { "id": "b", "material": "builtin:SiO2", "thickness": 80.0 },
        ]);
        let mut design = json!({
            "name": "AR", "substrate": { "material": "builtin:BK7" },
            "frontLayers": [], "backLayers": [],
        });
        design[side] = layers;
        design
    }

    fn request(design: Value, pol: &str, side: &str, view: &str) -> Value {
        json!({
            "designs": [design],
            "conditions": { "lambda_nm": 550, "theta_deg": 0, "pol": pol, "side": side, "view": view },
        })
    }

    #[test]
    fn natural_light_gives_s_then_p_with_an_arc_for_each_layer() {
        let answer = loci(request(coated("frontLayers"), "avg", "front", "admittance"), None).unwrap();
        let series = answer[0].as_array().unwrap();
        assert_eq!(series.len(), 2);
        assert_eq!((series[0]["pol"].as_str(), series[1]["pol"].as_str()), (Some("s"), Some("p")));
        let first = &series[0];
        assert_eq!(first["N"], 2);
        assert_eq!(first["Y"].as_array().unwrap().len(), 3);
        let arcs = first["arcs"].as_array().unwrap();
        assert_eq!(arcs.len(), 2);
        // The layer on the substrate is the last one listed and is layer 1.
        assert_eq!(arcs[0]["layerNum"], 1);
        assert_eq!(arcs[0]["material"], "builtin:SiO2");
        assert_eq!(arcs[0]["re"].as_array().unwrap().len(), arcs[0]["im"].as_array().unwrap().len());
        // At normal incidence the incident admittance of Air is 1.
        assert!((first["eta0"][0].as_f64().unwrap() - 1.0).abs() < 1e-12);
    }

    #[test]
    fn a_side_with_no_layers_has_no_loci_and_the_reflection_plane_stays_in_the_unit_circle() {
        let none = loci(request(coated("frontLayers"), "s", "back", "admittance"), None).unwrap();
        assert_eq!(none[0], Value::Null);
        let answer = loci(request(coated("frontLayers"), "s", "front", "reflection"), None).unwrap();
        for arc in answer[0][0]["arcs"].as_array().unwrap() {
            for (re, im) in arc["re"].as_array().unwrap().iter().zip(arc["im"].as_array().unwrap()) {
                let radius = re.as_f64().unwrap().hypot(im.as_f64().unwrap());
                assert!(radius <= 1.0 + 1e-9, "{radius}");
            }
        }
        assert!(loci(json!({ "conditions": {} }), None).is_err());
    }
}
