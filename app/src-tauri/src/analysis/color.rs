//! The Color Evaluation window's reports, as `computeEnvironmentReports` of the JavaScript
//! app (`colorEvaluation/colorModel.js`) gives them: for each design the colour of its
//! reflectance or transmittance on 380 to 780 nm at each angle, in every space at once,
//! the spectrum averaged over the design's cone of incidence. The numbers are `tf-color`'s
//! and `tf-optics`'s, held to the JavaScript's by their reference tests.

use serde_json::{Value, json};
use std::sync::Arc;
use tf_color::{ColorReport, Illuminant, Observer, color_report};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::cone::spectrum_in_cone;
use tf_optics::{EvalMode, wavelength_grid_up_to};

/// The band the colour is integrated over, nm.
const COLOR_RANGE_NM: [f64; 2] = [380.0, 780.0];
/// The most wavelengths one answer may hold: a wavelength counts once for every angle.
const MAX_POINTS: usize = 100_000;

fn number(value: Option<&Value>, default: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(default)
}

fn text(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str)
}

fn rgb_text([r, g, b]: [u8; 3]) -> String {
    format!("rgb({r}, {g}, {b})")
}

/// The report of each angle of each design: a list for each design of `{ theta, report }`.
/// `options` are `characteristic` (`R` or `T`), `pol` (`avg`, `s` or `p`), `thetas` in
/// degrees, `observer` (`2` or `10`), `illuminant` and `step` in nm; `evalModes` names the
/// sides each design is computed on, `front`, `back` or `total`.
pub(super) fn reports(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let designs = payload.get("designs").and_then(Value::as_array).ok_or("The payload has no designs.")?;
    let options = payload.get("options").ok_or("The payload has no options.")?;
    let modes = payload.get("evalModes").and_then(Value::as_array);
    let thetas: Vec<f64> = options
        .get("thetas")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_f64).collect())
        .filter(|t: &Vec<f64>| !t.is_empty())
        .unwrap_or_else(|| vec![0.0]);
    let observer = match text(options.get("observer")) {
        Some("10") => Observer::Ten,
        _ => Observer::Two,
    };
    let illuminant = match text(options.get("illuminant")) {
        Some("D50") => Illuminant::D50,
        Some("A") => Illuminant::A,
        Some("E") => Illuminant::E,
        _ => Illuminant::D65,
    };
    let reflect = text(options.get("characteristic")) != Some("T");
    let pol = text(options.get("pol")).unwrap_or("avg");
    if let Some(theta) = thetas.iter().find(|t| !(0.0..90.0).contains(*t)) {
        return Err(format!("An angle of incidence of {theta} degrees has no result."));
    }
    let lambdas = wavelength_grid_up_to(
        COLOR_RANGE_NM[0],
        COLOR_RANGE_NM[1],
        number(options.get("step"), 5.0),
        MAX_POINTS / thetas.len(),
    )
    .map_err(|e| e.to_string())?;
    let mut answers = Vec::with_capacity(designs.len());
    for (k, raw) in designs.iter().enumerate() {
        let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
        design.catalogs = catalogs.clone();
        let mode = match modes.and_then(|m| m.get(k)).and_then(Value::as_str) {
            Some("back") => EvalMode::Back,
            Some("total") => EvalMode::Total,
            _ => EvalMode::Front,
        };
        let spec = Spec { mode, pol, reflect, observer, illuminant };
        let angles = thetas
            .iter()
            .map(|&theta| {
                let report = angle_report(&design, &lambdas, theta, &spec)?;
                Ok(json!({ "theta": theta, "report": window_shape(&report) }))
            })
            .collect::<Result<Vec<Value>, String>>()?;
        answers.push(Value::Array(angles));
    }
    Ok(Value::Array(answers))
}

/// What the colour is computed from, apart from the design and the angle.
struct Spec<'a> {
    mode: EvalMode,
    pol: &'a str,
    reflect: bool,
    observer: Observer,
    illuminant: Illuminant,
}

/// The colour of `design` at the axis angle `theta_deg` from its spectrum on `lambdas`.
fn angle_report(design: &Design, lambdas: &[f64], theta_deg: f64, spec: &Spec) -> Result<ColorReport, String> {
    let result = spectrum_in_cone(design, lambdas, theta_deg, spec.mode).map_err(|e| e.to_string())?;
    let curves = match spec.pol {
        "s" => &result.s,
        "p" => &result.p,
        _ => &result.average,
    };
    let values = if spec.reflect { &curves.reflectance } else { &curves.transmittance };
    Ok(color_report(lambdas, values, spec.observer, spec.illuminant))
}

/// One report under the names `colorReport` of the JavaScript app gives it. `rgb` is the
/// swatch at the colour's own brightness and `rgbFit` the hue at full brightness, which the
/// window's Fit exposure shows.
fn window_shape(report: &ColorReport) -> Value {
    let xyz = |v: tf_color::Xyz| json!({ "X": v.x, "Y": v.y, "Z": v.z });
    let xy = |v: tf_color::Xy| json!({ "x": v.x, "y": v.y });
    json!({
        "XYZ": xyz(report.xyz),
        "xy": xy(report.xy),
        "white": xyz(report.white),
        "whiteXy": xy(report.white_xy),
        "Lab": {
            "L": report.lab.l, "a": report.lab.a, "b": report.lab.b,
            "C": report.lab.chroma, "h": report.lab.hue_deg,
        },
        "Luv": {
            "L": report.luv.l, "u": report.luv.u, "v": report.luv.v,
            "C": report.luv.chroma, "h": report.luv.hue_deg, "s": report.luv.saturation,
        },
        "Hunter": { "L": report.hunter.l, "a": report.hunter.a, "b": report.hunter.b },
        "uvP": { "up": report.uv_prime.u, "vp": report.uv_prime.v },
        "uv60": { "u": report.uv_1960.u, "v": report.uv_1960.v },
        "dom": {
            "dom": report.dominant.dominant_nm,
            "comp": report.dominant.complementary_nm,
            "purity": report.dominant.purity,
        },
        "cct": { "cct": report.cct.cct_k, "duv": report.cct.duv, "locusT": report.cct.locus_k },
        "rgb": rgb_text(report.swatch(false)),
        "rgbFit": rgb_text(report.swatch(true)),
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

    fn request(thetas: Value) -> Value {
        json!({
            "designs": [coated(100.0)],
            "evalModes": ["front"],
            "options": {
                "characteristic": "R", "pol": "avg", "thetas": thetas, "observer": "2",
                "illuminant": "D65", "step": 5,
            },
        })
    }

    #[test]
    fn each_angle_has_a_report_in_the_names_the_window_reads() {
        let answer = reports(request(json!([0, 40])), None).unwrap();
        let angles = answer[0].as_array().unwrap();
        assert_eq!(angles.len(), 2);
        assert_eq!(angles[1]["theta"], 40.0);
        let report = &angles[0]["report"];
        assert!(report["XYZ"]["Y"].as_f64().unwrap() > 0.0);
        assert!(report["Lab"]["L"].as_f64().unwrap() > 0.0);
        assert!(report["rgb"].as_str().unwrap().starts_with("rgb("));
        assert!(report["rgbFit"].as_str().unwrap().starts_with("rgb("));
        // A reflectance that is not white has a colour that moves with the angle.
        assert_ne!(angles[0]["report"]["xy"], angles[1]["report"]["xy"]);
    }

    #[test]
    fn a_failure_is_the_reason_and_not_a_guess() {
        assert!(reports(json!({ "options": {} }), None).is_err());
        assert!(reports(request(json!([95])), None).is_err());
    }

    // The corpus designs against `computeColorReports` of the JavaScript app, recorded by
    // `tools/reference/color_window.mjs`: the numbers of the report the window reads.

    #[derive(serde::Deserialize)]
    struct File {
        designs: Vec<RecordedDesign>,
    }

    #[derive(serde::Deserialize)]
    struct RecordedDesign {
        name: String,
        mode: String,
        cases: Vec<RecordedCase>,
    }

    #[derive(serde::Deserialize)]
    struct RecordedCase {
        response: String,
        polarization: String,
        angles_deg: Vec<f64>,
        observer: String,
        illuminant: String,
        step_nm: f64,
        reports: Vec<RecordedReport>,
    }

    #[derive(serde::Deserialize)]
    struct RecordedReport {
        xyz: [f64; 3],
        xy: [f64; 2],
        white: [f64; 3],
        lab: [f64; 5],
        luv: [f64; 6],
        hunter: [f64; 3],
        uv_prime: [f64; 2],
        dominant_nm: Option<f64>,
        complementary_nm: Option<f64>,
        purity: f64,
        cct_k: Option<f64>,
        swatch: [u8; 3],
    }

    /// `got` against `want`: relative for a large `want`, absolute for a small one. The
    /// allowance is that of `color_view.rs`, which holds the same numbers to the same record.
    fn close(got: &Value, want: f64, allowed: f64, at: &str) {
        let got = got.as_f64().unwrap_or_else(|| panic!("{at}: no number"));
        assert!(
            (got - want).abs() <= allowed * want.abs().max(1.0),
            "{at}: {got} against {want}"
        );
    }

    #[test]
    fn reports_match_the_color_evaluation_window_on_every_corpus_design() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/color_window.json");
        let file: File = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let mut compared = 0;
        for recorded in &file.designs {
            let mut design = Design::read(
                &std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("../../crates/tf-design/tests/data/designs")
                    .join(format!("{}.tfs", recorded.name)),
            )
            .unwrap();
            // The record was made with no cone of incidence.
            design.other.remove("cone");
            let mode = match recorded.mode.as_str() {
                "back" => EvalMode::Back,
                "total" => EvalMode::Total,
                _ => EvalMode::Front,
            };
            for case in &recorded.cases {
                let lambdas = wavelength_grid_up_to(380.0, 780.0, case.step_nm, MAX_POINTS).unwrap();
                let spec = Spec {
                    mode,
                    pol: &case.polarization,
                    reflect: case.response == "R",
                    observer: if case.observer == "10" { Observer::Ten } else { Observer::Two },
                    illuminant: match case.illuminant.as_str() {
                        "D50" => Illuminant::D50,
                        "A" => Illuminant::A,
                        "E" => Illuminant::E,
                        _ => Illuminant::D65,
                    },
                };
                for (&theta, want) in case.angles_deg.iter().zip(&case.reports) {
                    let at = format!("{} {}{} {theta} deg", recorded.name, case.response, case.polarization);
                    let report = window_shape(&angle_report(&design, &lambdas, theta, &spec).unwrap());
                    for (key, w) in ["X", "Y", "Z"].iter().zip(want.xyz) {
                        close(&report["XYZ"][key], w, 1e-12, &at);
                    }
                    for (key, w) in ["X", "Y", "Z"].iter().zip(want.white) {
                        close(&report["white"][key], w, 1e-12, &at);
                    }
                    for (key, w) in ["x", "y"].iter().zip(want.xy) {
                        close(&report["xy"][key], w, 1e-12, &at);
                    }
                    for (key, w) in ["up", "vp"].iter().zip(want.uv_prime) {
                        close(&report["uvP"][key], w, 1e-12, &at);
                    }
                    for (key, w) in ["L", "a", "b", "C"].iter().zip(want.lab) {
                        close(&report["Lab"][key], w, 1e-10, &at);
                    }
                    for (key, w) in ["L", "u", "v", "C"].iter().zip(want.luv) {
                        close(&report["Luv"][key], w, 1e-10, &at);
                    }
                    close(&report["Luv"]["s"], want.luv[5], 1e-10, &at);
                    for (key, w) in ["L", "a", "b"].iter().zip(want.hunter) {
                        close(&report["Hunter"][key], w, 1e-10, &at);
                    }
                    for (key, w) in [("dom", want.dominant_nm), ("comp", want.complementary_nm)] {
                        match (report["dom"][key].as_f64(), w) {
                            (None, None) => {}
                            (Some(g), Some(w)) => close(&json!(g), w, 1e-11, &at),
                            (g, w) => panic!("{at}: {key} is {g:?} against {w:?}"),
                        }
                    }
                    close(&report["dom"]["purity"], want.purity, 1e-11, &at);
                    match (report["cct"]["cct"].as_f64(), want.cct_k) {
                        (None, None) => {}
                        (Some(g), Some(w)) => close(&json!(g), w, 1e-9, &at),
                        (g, w) => panic!("{at}: CCT is {g:?} against {w:?}"),
                    }
                    let rgb = report["rgb"].as_str().unwrap();
                    let channels: Vec<u8> = rgb
                        .trim_start_matches("rgb(")
                        .trim_end_matches(')')
                        .split(", ")
                        .map(|c| c.parse().unwrap())
                        .collect();
                    assert_eq!(channels, want.swatch, "{at}: the swatch");
                    compared += 1;
                }
            }
        }
        assert!(compared > 100, "{compared} reports compared");
    }
}
