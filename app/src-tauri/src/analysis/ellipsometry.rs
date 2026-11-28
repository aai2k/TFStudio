//! The Ellipsometry window's sweeps, as `computeEllipsometrySweep` of the JavaScript app
//! (`ellipsometryEvaluation/spectrum.js`) gives them: for each design of the request Psi and
//! Delta of one coating against wavelength at one angle, or against angle at one wavelength.
//! The numbers are `tf_optics`'s, held to the JavaScript's by that crate's reference test.

use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::{
    DeltaConvention, EllipsometrySide, angle_sweep, ellipsometry_angles, ellipsometry_spectrum,
    wavelength_grid_up_to,
};

/// The most wavelengths one sweep may hold.
const MAX_POINTS: usize = 100_000;

fn number(value: Option<&Value>, default: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(default)
}

/// The sweep of each design in `payload.designs` under `payload.options`: `mode`
/// (`spectral` or `angular`), `side` (`front` or `back`), the wavelengths `lambdaStart`,
/// `lambdaEnd` and `lambdaStep` in nm and `thetaDeg` for the spectral sweep, `lambdaNm`,
/// `angleStart`, `angleEnd` and `angleStep` in degrees for the angular one, and
/// `deltaConvention` (`azzam` or anything else for the calculated one). Each answer is
/// `{ x, psi, delta }` in degrees.
pub(super) fn sweeps(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let options = payload.get("options").ok_or("The payload has no options.")?;
    let side = if options.get("side").and_then(Value::as_str) == Some("back") {
        EllipsometrySide::Back
    } else {
        EllipsometrySide::Front
    };
    let convention = if options.get("deltaConvention").and_then(Value::as_str) == Some("azzam") {
        DeltaConvention::Azzam
    } else {
        DeltaConvention::Reversed
    };
    let spectral = options.get("mode").and_then(Value::as_str) == Some("spectral");
    let mut answers = Vec::with_capacity(designs.len());
    for raw in designs {
        let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
        design.catalogs = catalogs.clone();
        let (x, result) = if spectral {
            let (from, to) = (number(options.get("lambdaStart"), 400.0), number(options.get("lambdaEnd"), 800.0));
            let grid = wavelength_grid_up_to(
                from.min(to),
                from.max(to),
                number(options.get("lambdaStep"), 5.0),
                MAX_POINTS,
            )
            .map_err(|e| e.to_string())?;
            let result = ellipsometry_spectrum(&design, side, &grid, number(options.get("thetaDeg"), 65.0), convention)
                .map_err(|e| e.to_string())?;
            (grid, result)
        } else {
            let angles = angle_sweep(
                number(options.get("angleStart"), 45.0),
                number(options.get("angleEnd"), 80.0),
                number(options.get("angleStep"), 1.0),
            );
            let result = ellipsometry_angles(&design, side, number(options.get("lambdaNm"), 550.0), &angles, convention)
                .map_err(|e| e.to_string())?;
            (angles, result)
        };
        answers.push(json!({ "x": x, "psi": result.psi_deg, "delta": result.delta_deg }));
    }
    Ok(Value::Array(answers))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated() -> Value {
        json!({
            "name": "AR", "substrate": { "material": "builtin:BK7" },
            "frontLayers": [{ "id": "a", "material": "builtin:SiO2", "thickness": 92.0 },
                            { "id": "b", "material": "builtin:TiO2", "thickness": 55.0 }],
            "backLayers": [],
        })
    }

    fn request(mode: &str, convention: &str) -> Value {
        json!({
            "designs": [coated()],
            "options": {
                "mode": mode, "side": "front", "deltaConvention": convention,
                "lambdaStart": 800, "lambdaEnd": 400, "lambdaStep": 100, "thetaDeg": 65,
                "lambdaNm": 550, "angleStart": 45, "angleEnd": 95, "angleStep": 5,
            },
        })
    }

    #[test]
    fn a_wavelength_sweep_runs_up_whichever_way_the_range_is_typed() {
        let answer = sweeps(request("spectral", "reversed"), None).unwrap();
        assert_eq!(answer[0]["x"], json!([400.0, 500.0, 600.0, 700.0, 800.0]));
        assert_eq!(answer[0]["psi"].as_array().unwrap().len(), 5);
    }

    #[test]
    fn an_angular_sweep_stops_at_89_5_degrees_and_the_conventions_are_conjugates() {
        let reversed = sweeps(request("angular", "reversed"), None).unwrap();
        let azzam = sweeps(request("angular", "azzam"), None).unwrap();
        let x = reversed[0]["x"].as_array().unwrap();
        assert_eq!(x.first().unwrap(), 45.0);
        assert!(x.last().unwrap().as_f64().unwrap() <= 89.5);
        for (r, a) in reversed[0]["delta"].as_array().unwrap().iter().zip(azzam[0]["delta"].as_array().unwrap()) {
            let (r, a) = (r.as_f64().unwrap(), a.as_f64().unwrap());
            assert!(((360.0 - r) % 360.0 - a).abs() < 1e-9, "{r} {a}");
        }
        assert!(sweeps(json!({ "options": {} }), None).is_err());
    }
}
