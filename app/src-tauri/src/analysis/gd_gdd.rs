//! The Group Delay / GDD window's spectrum, as `computeGdGddSpectrum` of the JavaScript app
//! (`gdGddEvaluation/spectrum.js`) gives it: for each design of the request the wavelengths of
//! its presentation grid, the unwrapped phase, GD, GDD, TOD and CDC on them, the one-sided
//! values at each table knot, and the dispersion models the window lists.

use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::{Coefficient, DelaySpectrum, PhaseEvaluator, PhaseSide, PolarizationChoice, delay_spectrum};

fn number(value: Option<&Value>, default: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(default)
}

fn text(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str)
}

/// The spectrum of each design in `payload.designs` under `payload.options`: `side`
/// (`front`, `back` or `whole`), `target` (`R` or `T`), `polarization` (`avg`, `s` or `p`),
/// `thetaDeg`, `lambdaStart`, `lambdaEnd` in nm and `preview` for the coarse grid.
pub(super) fn spectra(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let options = payload.get("options").ok_or("The payload has no options.")?;
    let side = PhaseSide::from_name(text(options.get("side")).unwrap_or("front"))
        .ok_or("The side is none of front, back and whole.")?;
    let coefficient = if text(options.get("target")) == Some("T") {
        Coefficient::Transmission
    } else {
        Coefficient::Reflection
    };
    let polarization = match text(options.get("polarization")) {
        Some("s") => PolarizationChoice::S,
        Some("p") => PolarizationChoice::P,
        _ => PolarizationChoice::Average,
    };
    let theta_deg = number(options.get("thetaDeg"), 0.0);
    let (from, to) = (number(options.get("lambdaStart"), 400.0), number(options.get("lambdaEnd"), 800.0));
    let preview = options.get("preview").and_then(Value::as_bool).unwrap_or(false);
    let mut answers = Vec::with_capacity(designs.len());
    for raw in designs {
        let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
        design.catalogs = catalogs.clone();
        let evaluator = PhaseEvaluator::new(&design, side, coefficient, theta_deg).map_err(|e| e.to_string())?;
        let spectrum = delay_spectrum(&evaluator, polarization, from, to, preview);
        answers.push(window_shape(&spectrum, preview));
    }
    Ok(Value::Array(answers))
}

/// The spectrum under the names the window reads. A quantity with no value is null.
fn window_shape(spectrum: &DelaySpectrum, preview: bool) -> Value {
    let pair = |values: [f64; 2]| json!(values);
    json!({
        "lambda": spectrum.wavelengths_nm,
        "phaseDeg": spectrum.phase_deg,
        "gd": spectrum.gd_fs,
        "gdd": spectrum.gdd_fs2,
        "tod": spectrum.tod_fs3,
        "cdc": spectrum.cdc_fs_per_nm,
        "magnitudeSquared": spectrum.magnitude_squared,
        "outsideRange": spectrum.outside_range,
        "invalid": spectrum.invalid.iter()
            .map(|p| json!({ "wavelengthNm": p.wavelength_nm, "reason": p.reason }))
            .collect::<Vec<_>>(),
        "models": spectrum.models.iter().map(|m| m.key.clone()).collect::<Vec<_>>(),
        "modelEntries": spectrum.models.iter().map(|m| m.to_json()).collect::<Vec<_>>(),
        "phaseContinuousOrder": spectrum.phase_continuous_order,
        "knotSamples": spectrum.knot_samples.iter().map(|k| json!({
            "index": k.index,
            "wavelengthNm": k.wavelength_nm,
            "gd": pair(k.gd_fs),
            "gdd": pair(k.gdd_fs2),
            "tod": pair(k.tod_fs3),
            "cdc": pair(k.cdc_fs_per_nm),
        })).collect::<Vec<_>>(),
        "method": "analytic Taylor jets",
        "preview": preview,
        "basePointCount": spectrum.base_point_count,
        "adaptivePointCount": spectrum.adaptive_point_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated(thickness: f64) -> Value {
        json!({
            "name": "AR", "substrate": { "material": "builtin:BK7" },
            "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": thickness }],
            "backLayers": [],
        })
    }

    fn payload(side: &str) -> Value {
        json!({
            "designs": [coated(100.0)],
            "options": {
                "side": side, "target": "R", "polarization": "avg", "thetaDeg": 0,
                "lambdaStart": 500, "lambdaEnd": 600, "preview": false,
            },
        })
    }

    #[test]
    fn a_spectrum_comes_back_under_the_names_the_window_reads() {
        let answer = spectra(payload("front"), None).unwrap();
        let one = &answer[0];
        let count = one["lambda"].as_array().unwrap().len();
        assert!(count >= 500);
        for key in ["phaseDeg", "gd", "gdd", "tod", "cdc", "magnitudeSquared", "outsideRange"] {
            assert_eq!(one[key].as_array().unwrap().len(), count, "{key}");
        }
        assert_eq!(one["method"], "analytic Taylor jets");
        // BK7's absorption is a PCHIP table, so GDD and TOD jump at its knots.
        assert_eq!(one["phaseContinuousOrder"], 1);
        assert!(one["modelEntries"].as_array().unwrap().iter().any(|e| e["role"] == "layer"));
    }

    #[test]
    fn a_preview_takes_the_coarse_grid_and_no_knots() {
        let mut request = payload("front");
        request["options"]["preview"] = json!(true);
        let answer = spectra(request, None).unwrap();
        assert_eq!(answer[0]["lambda"].as_array().unwrap().len(), 101);
        assert_eq!(answer[0]["preview"], true);
        assert!(answer[0]["knotSamples"].as_array().unwrap().is_empty());
    }

    #[test]
    fn a_request_without_designs_or_with_an_unknown_side_is_refused() {
        assert!(spectra(json!({ "options": {} }), None).is_err());
        assert!(spectra(payload("middle"), None).is_err());
    }
}
