use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::{
    BandScan, Channel, Context, DEFAULT_CROSSING_FLAG, Extremum, Operand, Pol, RowError,
    SampledBand, band_crossings_up_to, band_row_count, evaluate_in, refine_band_extrema_up_to,
};

// Keep sub-nanometre searches available across ordinary spectral bands while
// bounding the allocations for wide bands, as for the Plot Engine grids.
const MAX_SAMPLES: usize = 1_000_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    #[serde(default)]
    design: Value,
    samples: Option<Samples>,
    band: [f64; 2],
    curve: String,
    aoi: f64,
    flag: Option<f64>,
    notch: bool,
    absolute: bool,
    levels: Vec<f64>,
    extremum_brackets: Option<Vec<ExtremumBracket>>,
}

#[derive(Deserialize)]
struct Samples {
    x: Vec<f64>,
    y: Vec<f64>,
    extrema: bool,
}

#[derive(Deserialize)]
struct ExtremumBracket {
    band: [f64; 2],
    peak: bool,
}

fn curve(key: &str) -> Option<(Channel, Pol)> {
    let (quantity, suffix) = key.split_at_checked(1)?;
    let channel = match quantity {
        "R" => Channel::R,
        "T" => Channel::T,
        "A" => Channel::A,
        _ => return None,
    };
    let pol = match suffix {
        "s" => Pol::S,
        "p" => Pol::P,
        "" => Pol::Average,
        _ => return None,
    };
    Some((channel, pol))
}

/// Read the extrema once and use the same band scan for every requested level.
pub(super) fn measure(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let request: Request = serde_json::from_value(payload).map_err(|err| err.to_string())?;
    let [from, to] = request.band;
    if !(from > 0.0 && from < to) {
        return Err("The measurement band needs two increasing positive wavelengths.".into());
    }
    if let Some(samples) = &request.samples {
        let band = match SampledBand::new(&samples.x, &samples.y, request.band) {
            Ok(band) => band,
            Err(tf_merit::SampledBandError::NoSamples) => return Ok(json!({ "noSamples": true })),
            Err(tf_merit::SampledBandError::ConflictingSamples) => {
                return Ok(json!({ "conflictingSamples": true }));
            }
        };
        return Ok(reading(
            &request,
            [band.peak(), band.minimum()],
            band.mean(),
            samples.extrema.then(|| band.extrema()),
            |level, absolute| band.crossings(request.notch, level, absolute),
        ));
    }
    let (channel, pol) = curve(&request.curve).ok_or("Unknown measurement curve.")?;
    let mut design =
        Design::from_json(&request.design.to_string()).map_err(|err| err.to_string())?;
    design.catalogs = catalogs;
    let context = Context::new(&design).map_err(|err| err.to_string())?;
    match read_band(&request, channel, pol, &context) {
        Err(RowError::TooManySamples { limit }) => Ok(json!({ "sampleLimit": limit })),
        result => result.map_err(|err| err.to_string()),
    }
}

fn read_band(
    request: &Request,
    channel: Channel,
    pol: Pol,
    context: &Context,
) -> Result<Value, RowError> {
    let [from, to] = request.band;
    let mean_row = Operand::from_value(&json!({
        "id": "mean", "type": format!("{}AV", &request.curve[..1]), "enabled": true,
        "lambdaStart": from, "lambdaEnd": to, "aoi": request.aoi,
        "pol": match pol { Pol::S => "s", Pol::P => "p", _ => "avg" },
        "target": 0, "weight": 1,
    }));
    if band_row_count(&mean_row) > MAX_SAMPLES {
        return Err(RowError::TooManySamples { limit: MAX_SAMPLES });
    }
    let peak_scan = BandScan {
        channel,
        pol,
        aoi_deg: request.aoi,
        lambda_start: from,
        lambda_end: to,
        notch: false,
        level: None,
        flag: Some(request.flag.unwrap_or(DEFAULT_CROSSING_FLAG)),
        band_points: None,
    };
    let min_scan = BandScan {
        notch: true,
        ..peak_scan
    };
    let peak = band_crossings_up_to(&peak_scan, context, MAX_SAMPLES)?;
    let minimum = band_crossings_up_to(&min_scan, context, MAX_SAMPLES)?;
    let feature = if request.notch { &minimum } else { &peak };
    let extrema = request
        .extremum_brackets
        .as_ref()
        .map(|brackets| {
            refine_band_extrema_up_to(
                &peak_scan,
                context,
                brackets.iter().map(|bracket| (bracket.band, bracket.peak)),
                MAX_SAMPLES,
            )
        })
        .transpose()?;
    Ok(reading(
        request,
        [peak, minimum].map(|scan| Extremum {
            lambda_nm: scan.peak_nm,
            value: scan.peak_value,
        }),
        evaluate_in(context, &[mean_row]).values[0],
        extrema,
        |level, absolute| {
            let scan = feature.at_level(level, absolute);
            (scan.level_value, scan.left(), scan.right())
        },
    ))
}

fn reading(
    request: &Request,
    [peak, minimum]: [Extremum; 2],
    mean: Option<f64>,
    extrema: Option<Vec<(bool, Extremum)>>,
    crossings: impl Fn(f64, bool) -> (f64, Option<f64>, Option<f64>),
) -> Value {
    let (_, left, right) = crossings(0.5, false);
    let center = left.zip(right).map(|(l, r)| (l + r) / 2.0);
    let levels: Vec<Value> = request
        .levels
        .iter()
        .map(|&level| {
            let requested = if request.absolute {
                level / 100.0
            } else {
                level
            };
            let (value, left, right) = crossings(requested, request.absolute);
            json!({
                "level": level, "value": value, "left": left, "right": right,
                "width": left.zip(right).map(|(l, r)| r - l),
            })
        })
        .collect();
    let mut reading = json!({
        "peak": peak.value * 100.0, "peakAt": peak.lambda_nm,
        "minimum": minimum.value * 100.0, "minimumAt": minimum.lambda_nm,
        "center": center, "mean": mean.map(|v| v * 100.0), "levels": levels,
    });
    if let Some(extrema) = extrema {
        reading["extrema"] = Value::Array(
            extrema
                .into_iter()
                .map(|(peak, point)| {
                    json!({ "peak": peak, "nm": point.lambda_nm, "value": point.value })
                })
                .collect(),
        );
    }
    reading
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::evaluate;

    fn bandpass() -> Value {
        let layers: Vec<Value> = (0..13)
            .map(|i| {
                json!({
                    "id": i.to_string(),
                    "material": if i % 2 == 0 { "builtin:TiO2" } else { "builtin:SiO2" },
                    "thickness": if i == 6 { 109.28 } else if i % 2 == 0 { 54.64 } else { 94.18 },
                })
            })
            .collect();
        json!({
            "design": { "name": "bandpass", "frontLayers": layers, "substrate": { "material": "builtin:BK7" } },
            "band": [500, 700], "curve": "T", "aoi": 0, "notch": false, "absolute": false,
            "levels": [0.5, 0.1],
        })
    }

    #[test]
    fn oblique_crossings_land_on_the_plotted_spectrum() {
        let mut payload = bandpass();
        payload["band"] = json!([475, 600]);
        let normal = measure(payload.clone(), None).unwrap();
        payload["aoi"] = json!(45);
        let tilted = measure(payload.clone(), None).unwrap();
        let half = &tilted["levels"][0];
        assert!(half["width"].is_number());
        assert_ne!(half["width"], normal["levels"][0]["width"]);
        let plot = evaluate(
            "opticalSpectra",
            json!({
                "designs": [payload["design"]], "evalModes": ["front"],
                "params": { "thetas": [45], "lambdas": [half["left"], tilted["peakAt"], half["right"]] },
            }),
            None,
        )
        .unwrap();
        let transmission = &plot[0]["series"][0]["T"];
        let peak = tilted["peak"].as_f64().unwrap() / 100.0;
        for (i, expected) in [peak / 2.0, peak, peak / 2.0].into_iter().enumerate() {
            assert!((transmission[i].as_f64().unwrap() - expected).abs() < 1e-10);
        }
    }

    #[test]
    fn measured_band_uses_only_the_supplied_instrument_samples() {
        let reading = measure(
            json!({
                "band": [400, 800], "curve": "Ts", "aoi": 45, "notch": false, "absolute": false,
                "levels": [0.5], "samples": {
                    "x": [500, 510, 530, 560], "y": [0.0, 0.8, 0.8, 0.0], "extrema": true
                }
            }),
            None,
        )
        .unwrap();
        assert_eq!(reading["peak"], 80.0);
        assert_eq!(reading["center"], 525.0);
        assert_eq!(
            reading["levels"][0],
            json!({
                "level": 0.5, "value": 0.4, "left": 505.0, "right": 545.0, "width": 40.0
            })
        );
        assert!((reading["mean"].as_f64().unwrap() - 80.0 * 40.0 / 60.0).abs() < 1e-12);
        assert_eq!(reading["extrema"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn a_wide_band_at_the_finest_step_returns_a_sample_limit() {
        let mut payload = bandpass();
        payload["band"] = json!([400, 20000]);
        payload["flag"] = json!(4);
        assert_eq!(
            measure(payload, None).unwrap(),
            json!({ "sampleLimit": MAX_SAMPLES })
        );
    }

    #[test]
    fn a_fine_fringe_grid_is_checked_even_at_a_coarse_step() {
        let mut payload = bandpass();
        payload["design"]["frontLayers"][6]["thickness"] = json!(200_000_000);
        payload["flag"] = json!(1);
        assert_eq!(
            measure(payload, None).unwrap(),
            json!({ "sampleLimit": MAX_SAMPLES })
        );
    }

    #[test]
    fn absolute_and_relative_levels_read_the_same_crossings_at_the_same_height() {
        let mut payload = bandpass();
        let relative = measure(payload.clone(), None).unwrap();
        let half = &relative["levels"][0];
        let left = half["left"].as_f64().unwrap();
        let right = half["right"].as_f64().unwrap();
        let peak = relative["peakAt"].as_f64().unwrap();
        assert!(left < peak && peak < right);
        assert_eq!(half["width"].as_f64(), Some(right - left));
        assert!(relative["levels"][1]["width"].as_f64().unwrap() > right - left);
        payload["absolute"] = json!(true);
        payload["levels"] = json!([half["value"].as_f64().unwrap() * 100.0]);
        let absolute = measure(payload.clone(), None).unwrap();
        assert!((absolute["levels"][0]["width"].as_f64().unwrap() - (right - left)).abs() < 1e-8);
        payload["band"] = json!([500, peak]);
        let clipped = measure(payload, None).unwrap();
        assert!(clipped["levels"][0]["left"].is_number());
        assert!(clipped["levels"][0]["right"].is_null());
        assert!(clipped["levels"][0]["width"].is_null());
    }

    #[test]
    fn local_turning_points_are_refined_and_sorted_within_the_band() {
        let mut payload = bandpass();
        let single_peak = measure(payload.clone(), None).unwrap();
        assert!(single_peak.get("extrema").is_none());
        payload["band"] = json!([400.0, 800.0]);
        payload["extremumBrackets"] = json!([
            { "band": [549.5, 550.5], "peak": true },
            { "band": [497.0, 501.0], "peak": false },
            { "band": [360.0, 361.0], "peak": true }
        ]);
        let reading = measure(payload.clone(), None).unwrap();
        let items = reading["extrema"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0]["peak"], json!(false));
        assert_eq!(items[1]["peak"], json!(true));
        let local_peak = items[1]["nm"].as_f64().unwrap();
        assert!((local_peak - single_peak["peakAt"].as_f64().unwrap()).abs() < 1e-5);
        assert!((local_peak - 550.0).abs() > 0.001);
        let value = items[1]["value"].as_f64().unwrap() * 100.0;
        assert!((value - single_peak["peak"].as_f64().unwrap()).abs() < 1e-7);

        payload["band"] = json!([local_peak + 0.01, 700.0]);
        let clipped = measure(payload, None).unwrap();
        assert_eq!(clipped["extrema"], json!([]));
    }

    #[test]
    fn measurements_monitors_and_checks_agree_at_each_level() {
        let mut payload = bandpass();
        let peak = measure(payload.clone(), None).unwrap()["peakAt"]
            .as_f64()
            .unwrap();
        for (start, end) in [(500.0, 700.0), (peak, 700.0), (500.0, peak)] {
            payload["band"] = json!([start, end]);
            let measurement = measure(payload.clone(), None).unwrap();
            for entry in measurement["levels"].as_array().unwrap() {
                let band = json!({
                    "qty": "T", "channel": "T", "lambdaStart": start, "lambdaEnd": end,
                    "aoi": 0, "pol": "avg", "level": entry["level"], "enabled": true, "cmp": "ge", "target": 0,
                });
                let mut monitors = Vec::new();
                let mut qualifiers = Vec::new();
                for (monitor_type, kind, side) in [
                    ("edgeLeft", "EDGE_LAMBDA", "left"),
                    ("edgeRight", "EDGE_LAMBDA", "right"),
                    ("fwhm", "FWHM", "left"),
                ] {
                    let mut monitor = band.clone();
                    monitor["type"] = json!(monitor_type);
                    monitors.push(monitor);
                    let mut qualifier = band.clone();
                    qualifier["kind"] = json!(kind);
                    qualifier["edgeSide"] = json!(side);
                    qualifiers.push(qualifier);
                }
                let monitors = evaluate(
                    "statusMonitors",
                    json!({ "design": payload["design"], "monitors": monitors }),
                    None,
                )
                .unwrap();
                let checks = evaluate(
                    "qualifierChecks",
                    json!({ "design": payload["design"], "qualifiers": qualifiers }),
                    None,
                )
                .unwrap();
                for (index, key) in ["left", "right", "width"].iter().enumerate() {
                    assert_eq!(
                        entry[*key], monitors[index],
                        "{key} at level {}",
                        entry["level"]
                    );
                    assert_eq!(
                        entry[*key], checks[index]["value"],
                        "{key} at level {}",
                        entry["level"]
                    );
                }
            }
        }
    }

    #[test]
    fn a_set_step_matches_the_same_step_on_a_specification() {
        let mut payload = bandpass();
        payload["flag"] = json!(1);
        let result = measure(payload.clone(), None).unwrap();
        let checked = evaluate(
            "qualifierChecks",
            json!({
                "design": payload["design"],
                "qualifiers": [{
                    "enabled": true, "kind": "FWHM", "channel": "T", "lambdaStart": 500,
                    "lambdaEnd": 700, "aoi": 0, "level": 0.5, "flag": 1, "cmp": "ge", "target": 0,
                }],
            }),
            None,
        )
        .unwrap();
        assert!(checked[0]["value"].is_number());
        assert_eq!(result["levels"][0]["width"], checked[0]["value"]);
    }
}
