//! The design's own curve over a span, for the curve editor's backdrop and the like, as the
//! JavaScript app's `designPreview` (`spectrumExchange/designPreview.js`) and the spectral
//! sweep of `ellipsometryEvaluation/spectrum.js` give them: the spectrum of one series at an
//! angle, or Psi or Delta against wavelength. A curve that cannot be computed is null.

use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::cone::spectrum_in_cone;
use tf_optics::{
    DeltaConvention, EllipsometrySide, EvalMode, ellipsometry_spectrum, wavelength_grid_up_to,
};

/// The most wavelengths one curve may hold.
const MAX_POINTS: usize = 100_000;

fn number(value: Option<&Value>, default: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(default)
}

fn mode_of(value: Option<&Value>) -> EvalMode {
    match value.and_then(Value::as_str) {
        Some("back") => EvalMode::Back,
        Some("total") => EvalMode::Total,
        _ => EvalMode::Front,
    }
}

/// One curve for each of `payload.requests`, in order, `{ lambda, values }` or null. The
/// design is `payload.design` and `payload.evalMode` the sides it is scored on. A request is
/// `photometric` (`key` the series, `T`, `R` or `A` with `s` or `p` after it, at `aoi`) or
/// `ellipsometric` (`quantity` `PSI` or Delta, `side`, `aoi`, `deltaConvention`), each over
/// `lambdaStart` to `lambdaEnd` every `lambdaStep` nm.
pub(super) fn curves(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let requests = payload.get("requests").and_then(Value::as_array).ok_or("The payload has no requests.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let mode = mode_of(payload.get("evalMode"));
    let answers = requests
        .iter()
        .map(|request| {
            if request.is_null() {
                return Value::Null;
            }
            curve(&design, mode, request).unwrap_or(Value::Null)
        })
        .collect();
    Ok(Value::Array(answers))
}

fn curve(design: &Design, mode: EvalMode, request: &Value) -> Result<Value, String> {
    let grid = wavelength_grid_up_to(
        number(request.get("lambdaStart"), 400.0),
        number(request.get("lambdaEnd"), 800.0),
        number(request.get("lambdaStep"), 1.0),
        MAX_POINTS,
    )
    .map_err(|e| e.to_string())?;
    let angle_deg = number(request.get("aoi"), 0.0);
    let values = if request.get("kind").and_then(Value::as_str) == Some("ellipsometric") {
        let side = if request.get("side").and_then(Value::as_str) == Some("back") {
            EllipsometrySide::Back
        } else {
            EllipsometrySide::Front
        };
        let convention = if request.get("deltaConvention").and_then(Value::as_str) == Some("azzam") {
            DeltaConvention::Azzam
        } else {
            DeltaConvention::Reversed
        };
        let result = ellipsometry_spectrum(design, side, &grid, angle_deg, convention).map_err(|e| e.to_string())?;
        if request.get("quantity").and_then(Value::as_str) == Some("PSI") {
            result.psi_deg
        } else {
            result.delta_deg
        }
    } else {
        let result = spectrum_in_cone(design, &grid, angle_deg, mode).map_err(|e| e.to_string())?;
        let key = request.get("key").and_then(Value::as_str).unwrap_or("T");
        let (quantity, polarized) = key.split_at(1);
        let curves = match polarized {
            "s" => &result.s,
            "p" => &result.p,
            _ => &result.average,
        };
        match quantity {
            "R" => curves.reflectance.clone(),
            "A" => curves.absorptance.clone(),
            _ => curves.transmittance.clone(),
        }
    };
    Ok(json!({ "lambda": grid, "values": values }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated() -> Value {
        json!({
            "name": "AR", "substrate": { "material": "builtin:BK7" },
            "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": 100.0 }],
            "backLayers": [],
        })
    }

    #[test]
    fn each_request_has_its_curve_and_a_null_one_stays_null() {
        let payload = json!({
            "design": coated(), "evalMode": "front",
            "requests": [
                { "kind": "photometric", "key": "Rp", "aoi": 30, "lambdaStart": 500, "lambdaEnd": 600, "lambdaStep": 50 },
                null,
                { "kind": "ellipsometric", "quantity": "PSI", "side": "front", "aoi": 65, "deltaConvention": "azzam",
                  "lambdaStart": 500, "lambdaEnd": 600, "lambdaStep": 50 },
                // A grid too large to hold is a curve that cannot be drawn, not a failed answer.
                { "kind": "photometric", "key": "T", "aoi": 0, "lambdaStart": 400, "lambdaEnd": 800, "lambdaStep": 1e-9 },
            ],
        });
        let answer = curves(payload, None).unwrap();
        assert_eq!(answer[0]["lambda"], json!([500.0, 550.0, 600.0]));
        assert_eq!(answer[0]["values"].as_array().unwrap().len(), 3);
        assert_eq!(answer[1], Value::Null);
        assert_eq!(answer[2]["values"].as_array().unwrap().len(), 3);
        assert_eq!(answer[3], Value::Null);
        assert!(curves(json!({ "requests": [] }), None).is_err());
    }
}
