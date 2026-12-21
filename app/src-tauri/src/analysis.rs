//! The analyses the windows ask for by name, as `useAnalysisEvaluation` of the JavaScript app
//! asks its worker: an operation and a payload that carries a design, answered with the JSON
//! the window reads. An operation is added here when the window that asks for it is copied.

mod admittance;
mod band_measurements;
mod color;
mod curves;
mod edge;
mod ellipsometry;
mod field;
mod filter;
mod gd_gdd;
mod integral_values;
mod material_dispersion;
mod monitor;
mod monitor_simulation;
mod monte_carlo;
mod trial_design;
mod needle_manual;
mod entry_metrics;
mod layer_sensitivity;
mod specification;
mod plot_points;
mod progress;
mod pulse;
mod stress;

#[cfg(not(target_arch = "wasm32"))]
pub(crate) use monte_carlo::progress_frame as monte_carlo_progress;

use crate::merit_view::{MeritRequest, MeritView};
use tf_design::Design;
use tf_optics::cone::{ConeSpec, spectrum_in_cone};
use tf_optics::{CollimatedBatch, EvalMode, PlatePathSpectrum, first_plate_paths, wavelength_grid_up_to, wavenumber_grid};
use serde_json::{Value, json};
use std::sync::Arc;
use tf_materials::Catalogs;
use tf_merit::monitor_values;

/// Runs `operation` on `payload`. The reason is returned for an operation the backend does not
/// have yet, or a payload that cannot be read.
pub fn evaluate(operation: &str, payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    match operation {
        "meritDisplay" => merit_display(payload, catalogs),
        "meritPair" => merit_pair(payload, catalogs),
        "meritTimeline" => merit_timeline(payload, catalogs),
        "opticalSpectra" => optical_spectra(payload, catalogs),
        "bandMeasurements" => band_measurements::measure(payload, catalogs),
        "statusMonitors" => status_monitors(payload, catalogs),
        "admittanceLoci" => admittance::loci(payload, catalogs),
        "antireflectionLimit" | "tiltedAdmittances" =>
            crate::automation::standalone::window(operation, payload, catalogs),
        "colorReports" => color::reports(payload, catalogs),
        "designCurves" => curves::curves(payload, catalogs),
        "ellipsometrySweeps" => ellipsometry::sweeps(payload, catalogs),
        "fieldProfiles" => field::profiles(payload, catalogs),
        "fieldMap" => field::map(payload, catalogs),
        "gdGddSpectra" => gd_gdd::spectra(payload, catalogs),
        "materialDispersion" => material_dispersion::spectrum(payload, catalogs),
        "qualifierChecks" => specification::checks(payload, catalogs),
        "entryMetrics" => entry_metrics::metrics(payload, catalogs),
        "monitorWorksheet" => monitor::worksheet(payload, catalogs),
        "turningSensitivity" => monitor::turning_sensitivity(payload, catalogs),
        "autoChipLambdas" => monitor::chip_lambdas(payload, catalogs),
        "processSteps" => monitor::process_steps(payload, catalogs),
        "processLive" => monitor::process_live(payload, catalogs),
        "integralValues" => integral_values::values(payload),
        "layerSensitivity" => layer_sensitivity::ranking(payload, catalogs),
        "needleProfile" => needle_manual::profile(payload, catalogs),
        "needleStart" => needle_manual::start(payload, catalogs),
        "pulseAnalysis" => pulse::analysis(payload, catalogs),
        "pulseAnalysisRun" => pulse::run(payload, catalogs),
        "pulseAnalysisStop" => Ok(progress::stop("pulseAnalysis", &payload)),
        "plotPoints" => plot_points::values(payload, catalogs),
        "plotPointsRun" => plot_points::run(payload, catalogs),
        "plotPointsProgress" => Ok(progress::progress("plotPoints", &payload)),
        "plotPointsStop" => Ok(progress::stop("plotPoints", &payload)),
        "stressAnalysis" => stress::analysis(payload, catalogs),
        "monteCarloRun" => monte_carlo::monte_carlo_run(payload, catalogs),
        "monteCarloProgress" => Ok(monte_carlo::progress(&payload)),
        "monteCarloStop" => Ok(monte_carlo::stop(&payload)),
        "trialCurve" => monte_carlo::trial(&payload, catalogs),
        "monteCarloView" => monte_carlo::view(&payload, catalogs),
        "monteCarloTrialView" => monte_carlo::trial_view(&payload, catalogs),
        "monteCarloTrialDesign" => trial_design::save(&payload, catalogs),
        "filterSetup" => filter::filter_setup(&payload, catalogs),
        "filterPrototype" => filter::filter_prototype(&payload, catalogs),
        "filterCurve" => filter::filter_curve(&payload, catalogs),
        "filterBuild" => filter::filter_build(&payload, catalogs),
        "filterSearchRun" => filter::filter_search_run(&payload, catalogs),
        "filterSearchProgress" => Ok(filter::progress(&payload)),
        "filterSearchStop" => Ok(filter::stop(&payload)),
        "edgeSearchRun" => edge::run(&payload, catalogs),
        "edgeSearchProgress" => Ok(progress::progress("edge", &payload)),
        "edgeSearchStop" => Ok(progress::stop("edge", &payload)),
        "monitoringRun" => monitor_simulation::run(&payload, catalogs),
        "monitoringProgress" => Ok(progress::progress("monitoring", &payload)),
        "monitoringStop" => Ok(progress::stop("monitoring", &payload)),
        "monitoringPlan" => monitor_simulation::plan(&payload, catalogs),
        "monitoringPreview" => monitor_simulation::preview(&payload, catalogs),
        other => Err(format!("The backend has no analysis called {other}.")),
    }
}

/// The rows of a merit function on a design, as `meritDisplay` of the JavaScript app gives
/// them: each row's value, error, band level and chroma, and the MF and OMF.
fn merit_display(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let design = payload.get("design").cloned().ok_or("The payload has no design.")?;
    let operands = payload.get("operands").cloned();
    let request = MeritRequest { design, operands, fringes: true };
    let design = request.design(catalogs).map_err(|e| e.to_string())?;
    MeritView::display(&design, &request).map_err(|e| e.to_string())
}

/// Scores both stacks on the same operand rows, each sampled for its own fringes.
fn merit_pair(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let score = |key| {
        let design = payload
            .get(key)
            .cloned()
            .ok_or_else(|| format!("The payload has no {key}."))?;
        let request = MeritRequest {
            design,
            operands: payload.get("operands").cloned(),
            fringes: true,
        };
        let design = request
            .design(catalogs.clone())
            .map_err(|error| error.to_string())?;
        MeritView::compute(&design, &request).map_err(|error| error.to_string())
    };
    let before = score("design")?;
    let after = score("candidateDesign")?;
    Ok(json!({
        "before": { "mf": before.mf, "omf": before.omf },
        "after": { "mf": after.mf, "omf": after.omf },
    }))
}

/// The MF of each design of `designs`, as the Merit Function Editor shows it for that design,
/// for the History window's column. A design with no enabled row, or one that cannot be scored,
/// has none.
fn merit_timeline(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let answers: Vec<Value> = designs
        .iter()
        .map(|design| {
            let request = MeritRequest { design: design.clone(), operands: None, fringes: true };
            let mf = request
                .design(catalogs.clone())
                .ok()
                .and_then(|d| MeritView::compute(&d, &request).ok())
                .and_then(|view| view.mf);
            json!({ "mf": mf, "materialMissing": false })
        })
        .collect();
    Ok(Value::Array(answers))
}


/// What each of the status bar's `monitors` reads on the `design`, in percent for the spectral
/// ones and in their own unit for the rest, as `computeMonitors` of the JavaScript app gives
/// them. A monitor that has no reading on the design has `null`.
fn status_monitors(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let monitors = payload.get("monitors").and_then(Value::as_array).ok_or("The payload has no monitors.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let values = monitor_values(&design, monitors).map_err(|e| e.to_string())?;
    Ok(json!(values))
}

/// The most values one answer may hold: a wavelength counts once for every angle.
const MAX_POINTS: usize = 100_000;

fn number(value: Option<&Value>, default: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(default)
}

/// In the platePaths response R is the first rear return and T is the direct
/// transmission. Natural light is averaged after evaluating each complete path.
fn plate_path_series(theta: f64, paths: PlatePathSpectrum) -> Value {
    let mean = |s: &[f64], p: &[f64]| -> Vec<f64> {
        s.iter().zip(p).map(|(s, p)| (s + p) * 0.5).collect()
    };
    let [rs, rp] = paths.rear_return;
    let [ts, tp] = paths.direct_transmission;
    let [round_trip_s, round_trip_p] = paths.round_trip;
    json!({ "theta": theta, "R": mean(&rs, &rp), "Rs": rs, "Rp": rp,
                           "T": mean(&ts, &tp), "Ts": ts, "Tp": tp,
                           "roundTripS": round_trip_s, "roundTripP": round_trip_p })
}

fn spectrum_wavelengths(params: &Value, angle_count: usize) -> Result<Vec<f64>, String> {
    let (start, end) = (number(params.get("lambdaStart"), 400.0), number(params.get("lambdaEnd"), 800.0));
    let listed: Option<Vec<f64>> = params
        .get("lambdas")
        .and_then(Value::as_array)
        .map(|list| list.iter().filter_map(Value::as_f64).collect());
    let limit = MAX_POINTS / angle_count;
    if let Some(list) = listed {
        if list.is_empty() {
            return Err("The list of wavelengths is empty.".into());
        }
        if list.len() > limit {
            return Err(format!("That range and step give more than {MAX_POINTS} points, counting every angle. Use a larger step."));
        }
        Ok(list)
    } else if params.get("evenIn").and_then(Value::as_str) == Some("wavenumber") {
        wavenumber_grid(start, end, number(params.get("wavenumberStep"), 100.0), limit).map_err(|e| e.to_string())
    } else {
        let step = number(params.get("lambdaStep"), 5.0);
        wavelength_grid_up_to(start, end, step, limit).map_err(|e| e.to_string())
    }
}

fn face_series(theta: f64, average: &tf_optics::PolarizedSpectrum) -> Value {
    json!({ "theta": theta, "T": average.transmittance, "R": average.reflectance })
}

fn spectrum_series(
    design: &Design, lambdas: &[f64], thetas: &[f64], requested_mode: Option<&str>,
    batch: Option<&mut CollimatedBatch<'_>>,
) -> Result<Vec<Value>, tf_optics::OpticsError> {
    if requested_mode == Some("platePaths") {
        let paths = match batch {
            Some(batch) => batch.plate_paths(design)?,
            None => first_plate_paths(design, lambdas, thetas)?,
        };
        return Ok(thetas.iter().zip(paths).map(|(&theta, paths)| plate_path_series(theta, paths)).collect());
    }
    let compact = batch.is_some() && requested_mode == Some("front");
    if let (Some(batch), Some("front")) = (batch, requested_mode)
        && !ConeSpec::from_json(design.other.get("cone")).is_active()
    {
        let faces = batch.front(design)?;
        return Ok(thetas.iter().zip(faces.iter()).map(|(&theta, s)| face_series(theta, &s.average())).collect());
    }
    let mode = match requested_mode {
        Some("back") => EvalMode::Back,
        Some("total") => EvalMode::Total,
        _ => EvalMode::Front,
    };
    thetas.iter().map(|&theta| {
        let result = spectrum_in_cone(design, lambdas, theta, mode)?;
        if compact {
            return Ok(face_series(theta, &result.average));
        }
        Ok(json!({
            "theta": theta,
            "T": result.average.transmittance, "R": result.average.reflectance, "A": result.average.absorptance,
            "Ts": result.s.transmittance, "Rs": result.s.reflectance, "As": result.s.absorptance,
            "Tp": result.p.transmittance, "Rp": result.p.reflectance, "Ap": result.p.absorptance,
        }))
    }).collect()
}

/// R, T and A of designs over a wavelength range at each angle, as `computeOpticalSpectrum` of
/// the JavaScript app gives them: for each design its wavelengths and one series per angle, with
/// natural light and the s and p parts, in fractions. A design lit by a cone of angles gives the
/// average over the cone about each axis angle.
fn optical_spectra(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let params = payload.get("params").ok_or("The payload has no parameters.")?;
    let modes = payload.get("evalModes").and_then(Value::as_array);
    let thetas: Vec<f64> = params
        .get("thetas")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_f64).collect())
        .filter(|t: &Vec<f64>| !t.is_empty())
        .unwrap_or_else(|| vec![0.0]);
    let lambdas = spectrum_wavelengths(params, thetas.len())?;
    // Appearance needs polarization channels only for plate paths, which can
    // reuse the same collimated solutions as the two individual faces.
    let face_rt_only = params.get("faceRtOnly").and_then(Value::as_bool) == Some(true);
    let has_plate = modes.is_some_and(|m| m.iter().any(|mode| mode == "platePaths"));
    let mut shared = CollimatedBatch::new(&lambdas, &thetas);
    let mut answers = Vec::new();
    for (k, raw) in designs.iter().enumerate() {
        let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
        design.catalogs = catalogs.clone();
        let requested_mode = modes.and_then(|m| m.get(k)).and_then(Value::as_str);
        // CAD faces without plate paths only need the current face in memory.
        let mut single = CollimatedBatch::new(&lambdas, &thetas);
        let batch = face_rt_only.then_some(if has_plate { &mut shared } else { &mut single });
        let series = spectrum_series(&design, &lambdas, &thetas, requested_mode, batch)
            .map_err(|e| e.to_string())?;
        let mut answer = if requested_mode == Some("platePaths") {
            json!({ "mode": "platePaths", "lambda": lambdas })
        } else {
            json!({ "lambda": lambdas })
        };
        answer["series"] = Value::Array(series);
        answers.push(answer);
    }
    Ok(Value::Array(answers))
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

    #[test]
    fn optical_spectra_give_a_series_for_each_angle() {
        let payload = json!({
            "designs": [coated(100.0)], "evalModes": ["front"],
            "params": { "lambdaStart": 400, "lambdaEnd": 800, "lambdaStep": 100, "thetas": [0, 30] },
        });
        let answer = evaluate("opticalSpectra", payload, None).unwrap();
        let one = &answer[0];
        assert_eq!(one["lambda"].as_array().unwrap().len(), 5);
        let series = one["series"].as_array().unwrap();
        assert_eq!(series.len(), 2);
        assert_eq!(series[1]["theta"], 30.0);
        let (t, r, a) = (series[0]["T"][0].as_f64().unwrap(), series[0]["R"][0].as_f64().unwrap(), series[0]["A"][0].as_f64().unwrap());
        assert!((t + r + a - 1.0).abs() < 1e-12);
        assert!(series[1]["Rs"][2].as_f64().unwrap() > series[1]["Rp"][2].as_f64().unwrap());
    }

    #[test]
    fn appearance_can_omit_unused_face_channels_without_changing_plate_paths() {
        let mut payload = json!({
            "designs": [coated(100.0), coated(100.0)], "evalModes": ["front", "platePaths"],
            "params": { "lambdas": [450, 600], "thetas": [0, 55] },
        });
        let full = evaluate("opticalSpectra", payload.clone(), None).unwrap();
        payload["params"]["faceRtOnly"] = json!(true);
        let compact = evaluate("opticalSpectra", payload, None).unwrap();
        assert_eq!(compact[1], full[1]);
        assert_eq!(compact[0]["lambda"], full[0]["lambda"]);
        for i in 0..2 {
            let row = &full[0]["series"][i];
            assert_eq!(compact[0]["series"][i], json!({ "theta": row["theta"], "R": row["R"], "T": row["T"] }));
        }
    }

    #[test]
    fn compact_faces_keep_cone_averaging_and_leave_other_modes_unchanged() {
        let mut lit = coated(90.0);
        lit["cone"] = json!({ "enabled": true, "halfAngleDeg": 12 });
        let mut payload = json!({
            "designs": [lit, lit, lit, lit], "evalModes": ["front", "total", "back", "platePaths"],
            "params": { "lambdas": [450, 600], "thetas": [0, 55] },
        });
        let full = evaluate("opticalSpectra", payload.clone(), None).unwrap();
        payload["params"]["faceRtOnly"] = json!(true);
        let compact = evaluate("opticalSpectra", payload, None).unwrap();
        for i in 0..2 {
            for channel in ["R", "T"] {
                assert_eq!(compact[0]["series"][i][channel], full[0]["series"][i][channel]);
            }
        }
        for i in 1..4 {
            assert_eq!(compact[i], full[i]);
        }
    }

    #[test]
    fn plate_paths_expose_the_first_rear_return_and_direct_transmission() {
        let glass = json!({
            "incidentMedium": "Air", "exitMedium": "Air",
            "substrate": { "material": "user:Glass" },
            "materials": { "user:Glass": { "formulaNum": 102, "coefficients": [1.5] } },
        });
        let payload = json!({
            "designs": [glass, glass],
            "evalModes": ["platePaths", "front"],
            "params": { "lambdas": [450, 600], "thetas": [0, 55] },
        });
        let result = evaluate("opticalSpectra", payload, None).unwrap();
        assert_eq!(result[0]["mode"], "platePaths");
        assert!(result[1].get("mode").is_none());
        for (i, angle) in [0.0, 55.0].iter().enumerate() {
            let row = &result[0]["series"][i];
            assert_eq!(row["theta"].as_f64(), Some(*angle));
            for wavelength in 0..2 {
                let mut mean = [0.0; 2];
                for (rk, tk, qk) in [("Rs", "Ts", "roundTripS"), ("Rp", "Tp", "roundTripP")] {
                    let r = result[1]["series"][i][rk][wavelength].as_f64().unwrap();
                    let direct = (1.0 - r).powi(2);
                    assert!((row[qk][wavelength].as_f64().unwrap() - r * r).abs() < 1e-12);
                    assert!((row[rk][wavelength].as_f64().unwrap() - direct * r).abs() < 1e-12);
                    assert!((row[tk][wavelength].as_f64().unwrap() - direct).abs() < 1e-12);
                    mean[0] += 0.5 * direct * r;
                    mean[1] += 0.5 * direct;
                }
                assert!((row["R"][wavelength].as_f64().unwrap() - mean[0]).abs() < 1e-12);
                assert!((row["T"][wavelength].as_f64().unwrap() - mean[1]).abs() < 1e-12);
            }
        }
    }

    #[test]
    fn finite_glass_and_metal_substrates_have_distinct_plate_paths() {
        let part = |material, thickness| {
            json!({
                "substrate": { "material": material, "thickness": thickness },
                "frontLayers": [{ "material": "builtin:MgF2", "thickness": 100 }],
            })
        };
        let payload = json!({
            "designs": [part("builtin:BK7", 1.0), part("builtin:Al", 1.0),
                        part("builtin:Ge", 1.0), part("builtin:Al", 0.00002)],
            "evalModes": ["platePaths", "platePaths", "platePaths", "platePaths"],
            "params": { "lambdas": [400, 550, 750], "thetas": [0, 30, 75, 89.99] },
        });
        let result = evaluate("opticalSpectra", payload, None).unwrap();
        let direct = |part: usize| result[part]["series"][0]["T"][1].as_f64().unwrap();
        assert!(direct(0) > 0.80);
        assert_eq!(direct(1), 0.0);
        assert_eq!(direct(2), 0.0);
        assert!(direct(3) > 0.01);
    }

    #[test]
    fn optical_spectra_accept_legacy_ids_even_on_the_ignored_coating() {
        let legacy: Value = serde_json::from_str(include_str!(
            "../../../crates/tf-design/tests/data/designs/legacy-numeric-layer-ids.tfs"
        ))
        .unwrap();
        let mut current = legacy.clone();
        current["frontLayers"][1]["id"] = json!("42");
        current["backLayers"][0]["id"] = json!("1700000000000.3157");
        for mode in ["front", "total"] {
            let payload = json!({
                "designs": [legacy, current],
                "evalModes": [mode, mode],
                "params": { "lambdas": [450, 550, 650], "thetas": [0, 30] },
            });
            let spectra = evaluate("opticalSpectra", payload, None).unwrap();
            assert_eq!(spectra[0], spectra[1], "{mode}");
        }
    }

    #[test]
    fn a_listed_set_of_wavelengths_is_used_as_it_is() {
        let payload = json!({
            "designs": [coated(100.0)], "evalModes": ["front"],
            "params": { "lambdas": [450.0, 500.5, 800.0], "thetas": [0, 20, 40] },
        });
        let answer = evaluate("opticalSpectra", payload, None).unwrap();
        assert_eq!(answer[0]["lambda"], json!([450.0, 500.5, 800.0]));
        assert_eq!(answer[0]["series"].as_array().unwrap().len(), 3);
        assert_eq!(answer[0]["series"][2]["R"].as_array().unwrap().len(), 3);
        let empty = json!({ "designs": [coated(100.0)], "params": { "lambdas": [] } });
        assert!(evaluate("opticalSpectra", empty, None).is_err());
    }

    #[test]
    fn a_wavenumber_grid_keeps_the_ends_of_the_range() {
        let grid = wavenumber_grid(400.0, 800.0, 2500.0, MAX_POINTS).unwrap();
        assert_eq!(grid.first(), Some(&400.0));
        assert_eq!(grid.last(), Some(&800.0));
        assert!(grid.windows(2).all(|w| w[0] < w[1]));
        // 25000 down to 12500 cm^-1 in steps of 2500 is six points.
        assert_eq!(grid.len(), 6);
        assert!((grid[1] - 1e7 / 22500.0).abs() < 1e-6);
    }

    #[test]
    fn a_cone_averages_each_series_and_a_cone_that_is_off_changes_nothing() {
        let params = json!({ "lambdaStart": 400, "lambdaEnd": 800, "lambdaStep": 100, "thetas": [0, 40] });
        let reflectance = |cone: Option<Value>| {
            let mut design = coated(100.0);
            if let Some(cone) = cone {
                design["cone"] = cone;
            }
            let payload = json!({ "designs": [design], "evalModes": ["front"], "params": params });
            let answer = evaluate("opticalSpectra", payload, None).unwrap();
            let series = &answer[0]["series"];
            [0, 1].map(|i| series[i]["R"][2].as_f64().unwrap())
        };
        let plain = reflectance(None);
        assert_eq!(reflectance(Some(json!({ "enabled": false, "halfAngleDeg": 12 }))), plain);
        let lit = reflectance(Some(json!({ "enabled": true, "halfAngleDeg": 12 })));
        assert!(lit.iter().zip(&plain).all(|(a, b)| a != b));
    }

    #[test]
    fn status_monitors_answer_one_reading_for_each_monitor_in_order() {
        let payload = json!({
            "design": coated(100.0),
            "monitors": [
                { "type": "point", "qty": "R", "lambda": 550, "aoi": 0, "pol": "avg" },
                { "type": "fact", "fact": "layerCount" },
                { "type": "nonsense" },
            ],
        });
        let answer = evaluate("statusMonitors", payload, None).unwrap();
        let readings = answer.as_array().unwrap();
        assert_eq!(readings.len(), 3);
        assert!(readings[0].as_f64().unwrap() > 0.0);
        assert_eq!(readings[1], json!(1.0));
        assert_eq!(readings[2], Value::Null);
        assert!(evaluate("statusMonitors", json!({ "monitors": [] }), None).is_err());
    }

    #[test]
    fn an_unknown_operation_is_refused_by_name() {
        let error = evaluate("nothing", json!({}), None).unwrap_err();
        assert!(error.contains("nothing"));
    }

    #[test]
    fn the_timeline_gives_each_design_its_merit() {
        let design = |thickness: f64| {
            json!({
                "name": "AR", "substrate": { "material": "builtin:BK7" },
                "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": thickness }],
                "backLayers": [],
                "meritOperands": [{ "id": "t", "type": "T", "enabled": true, "lambdaStart": 550, "aoi": 0,
                                    "pol": "avg", "target": 1, "weight": 1 }],
            })
        };
        let answer = evaluate("meritTimeline", json!({ "designs": [design(100.0), design(0.0)] }), None).unwrap();
        let answers = answer.as_array().unwrap();
        assert_eq!(answers.len(), 2);
        let (first, second) = (answers[0]["mf"].as_f64().unwrap(), answers[1]["mf"].as_f64().unwrap());
        assert_ne!(first, second);
        assert!(evaluate("meritTimeline", json!({}), None).is_err());
    }

    #[test]
    fn the_timeline_scores_a_snapshot_across_its_environments() {
        let mut design = coated(80.0);
        design["meritOperands"] = json!([
            {"type": "R", "enabled": true, "lambdaStart": 550, "aoi": 0, "weight": 1, "target": 0},
        ]);
        design["environments"] = json!([
            {"id": "base"}, {"id": "wet", "incidentMedium": "H2O"},
        ]);
        let mut dry = design.clone();
        dry["environments"][1]["enabled"] = json!(false);
        let mut wet = design.clone();
        wet["environments"][0]["enabled"] = json!(false);
        let scores = evaluate("meritTimeline", json!({"designs": [design, dry, wet]}), None).unwrap();
        let [both, dry, wet] = [0, 1, 2].map(|i| scores[i]["mf"].as_f64().unwrap());
        assert_ne!(dry, wet);
        assert!((both - ((dry * dry + wet * wet) / 2.0).sqrt()).abs() < 1e-12);
    }

    #[test]
    fn merit_display_answers_in_the_shape_the_window_reads() {
        let payload = json!({
            "design": {
                "name": "AR", "substrate": { "material": "builtin:BK7" },
                "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": 100.0 }],
                "backLayers": [],
            },
            "operands": [
                { "id": "t", "type": "T", "enabled": true, "lambdaStart": 550, "aoi": 0,
                  "pol": "avg", "target": 1, "weight": 1 },
                { "id": "c", "type": "DMFS", "enabled": true },
            ],
        });
        let answer = evaluate("meritDisplay", payload, None).unwrap();
        assert_eq!(answer["computed"].as_array().unwrap().len(), 2);
        assert!(answer["computed"][0].as_f64().unwrap() > 0.9);
        assert_eq!(answer["errors"][0], Value::Null);
        assert!(answer["mf"].is_number());
        // Each scored row's share of the squared merit, which sum to 1.
        assert_eq!(answer["shares"].as_array().unwrap().len(), 2);
        assert!((answer["shares"][0].as_f64().unwrap() - 1.0).abs() < 1e-12);
        assert!(evaluate("meritDisplay", json!({}), None).is_err());
    }

    #[test]
    fn merit_display_and_history_share_groups_and_keep_row_metadata() {
        let mut design = coated(80.0);
        design["environments"] = json!([
            {"id": "base"}, {"id": "wet", "incidentMedium": "H2O"},
            {"id": "off", "enabled": false},
        ]);
        design["meritOperands"] = json!([
            {"id": "r", "type": "R", "enabled": true, "lambdaStart": 550, "aoi": 0,
                "weight": 1, "target": 0},
            {"type": "GDFLAT", "enabled": true, "lambdaStart": 500, "lambdaEnd": 650,
                "aoi": 15, "pol": "s", "weight": 1, "target": 0, "env": "wet"},
            {"type": "RCOL", "enabled": true, "lambdaStart": 380, "lambdaEnd": 780,
                "aoi": 0, "color": "hab", "illuminant": "D65", "observer": 2,
                "weight": 1, "target": 25, "env": "wet"},
            {"type": "PSI", "enabled": true, "weight": 1, "env": "off"},
        ]);
        let score = evaluate("meritDisplay", json!({"design": design}), None).unwrap();
        let groups = score["environments"].as_array().unwrap();
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0]["rows"], json!([0]));
        assert_eq!(groups[1]["rows"], json!([0, 1, 2]));
        assert_ne!(groups[0]["computed"][0], groups[1]["computed"][0]);
        assert_eq!(score["computed"][0], groups[0]["computed"][0]);
        assert_eq!(score["computed"][1], groups[1]["computed"][1]);
        assert_eq!(score["computed"][3], Value::Null);
        // The phase and color notes are from evaluateForDisplay at 7c9762f.
        assert!((score["bandLevels"][1].as_f64().unwrap() - 0.9174249744000906).abs() < 1e-8);
        assert_eq!(score["bandLevels"][1], groups[1]["bandLevels"][1]);
        assert!((score["chromas"][2].as_f64().unwrap() - 0.3159087498208911).abs() < 1e-8);
        assert_eq!(score["chromas"][2], groups[1]["chromas"][2]);
        assert!((score["mf"].as_f64().unwrap() - 0.013207347198760221).abs() < 1e-10);
        let shares: f64 = score["shares"].as_array().unwrap().iter().filter_map(Value::as_f64).sum();
        assert!((shares - 1.0).abs() < 1e-12);
        let history = evaluate("meritTimeline", json!({"designs": [design]}), None).unwrap();
        assert_eq!(score["mf"], history[0]["mf"]);

        design["environments"][1]["substrate"] = json!({"material": "lost:Glass"});
        let partial = evaluate("meritDisplay", json!({"design": design}), None).unwrap();
        assert_eq!(partial["mf"], Value::Null);
        assert!(partial["environments"][0]["mf"].is_number());
        assert_eq!(partial["environments"][1]["computed"], json!([null, null, null, null]));
    }
}
