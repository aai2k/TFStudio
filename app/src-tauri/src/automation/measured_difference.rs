//! Compare one measured curve to the design at the sampled wavelengths.

use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::LogUnit;
use tf_optics::cone::merit_channel_in_cone;
use tf_optics::{
    DeltaConvention, EllipsometrySide, EvalMode, ellipsometry_spectrum, resolve_eval_mode,
};

use super::design::options;
use super::measured::{Snapshot, check, curve_record, snapshot};
use super::measurement_readers::spectrum_for_difference;
use super::wire::wire_number;
use super::{CallResult, error, parse_design};

const CALL: &str = "measuredDifference";
const FIT_OPTIONS: [&str; 7] = ["grid", "step", "thinEvery", "from", "to", "db", "levelFree"];
const FILE_OPTIONS: [&str; 13] = [
    "curve",
    "angle",
    "pol",
    "quantity",
    "scale",
    "xUnit",
    "grid",
    "step",
    "thinEvery",
    "from",
    "to",
    "db",
    "levelFree",
];

pub(super) fn call(_name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let (held, options) = measured(args.get(1).unwrap_or(&Value::Null), args.get(2))?;
    let curve = Conditions::from(&held);
    let level_free = options.get("levelFree");
    check(
        CALL,
        "levelFree",
        level_free,
        level_free.is_none_or(|given| {
            given
                .as_bool()
                .is_some_and(|value| !value || !curve.angular())
        }),
        &format!(
            "true or false; true for a T, R or A curve only, and this one is {}",
            curve.quantity
        ),
    )?;
    let level_free = level_free.and_then(Value::as_bool).unwrap_or(false);
    let mut design = parse_design(args.first().unwrap_or(&Value::Null), catalogs)?;
    let missing = design.unresolved_materials();
    if !missing.is_empty() {
        return Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )));
    }
    let sampled = snapshot(CALL, &options, &held, &design)?;
    // The merit scores a symmetric coating with its front stack mirrored.
    if design.surface_mode() == "symmetric" {
        design.back_layers = design.front_layers.iter().rev().cloned().collect();
    }
    let report = if curve.angular() {
        angular(&design, &curve, &sampled)?
    } else {
        photometric(&design, &curve, &sampled, level_free)?
    };
    let numbers = |values: &[f64]| values.iter().copied().map(wire_number).collect::<Vec<_>>();
    let rms = (report
        .deviation
        .iter()
        .map(|value| value * value)
        .sum::<f64>()
        / report.deviation.len() as f64)
        .sqrt();
    Ok(json!({
        "mode": report.mode.name(), "name": held["name"], "quantity": curve.quantity,
        "angle": curve.angle, "pol": curve.pol, "grid": sampled.grid, "db": sampled.db,
        "levelFree": level_free, "clipped": sampled.clipped, "rms": wire_number(rms),
        "ppef": report.ppef.map(wire_number), "level": report.level.map(wire_number),
        "wavelength": sampled.wavelength, "measured": sampled.measured, "design": numbers(&report.design),
        "deviation": numbers(&report.deviation),
    }))
}

fn measured(raw: &Value, given: Option<&Value>) -> Result<(Value, Map<String, Value>), Value> {
    if let Some(path) = raw.as_str().filter(|path| !path.is_empty()) {
        let fields = options(given, CALL, &FILE_OPTIONS)?;
        let mut curve = spectrum_for_difference(path, &fields)?;
        let wavelength = curve["wavelength"].take();
        let values = curve["values"].take();
        let angle = curve["angle"].take();
        curve["x"] = wavelength;
        curve["y"] = values;
        curve["aoi"] = angle;
        if matches!(curve["quantity"].as_str(), Some("PSI" | "DEL")) {
            curve["pol"] = json!("avg");
        }
        return Ok((curve, fields));
    }
    if raw.is_object() {
        let fields = options(given, CALL, &FIT_OPTIONS)?;
        return Ok((curve_record(CALL, raw)?, fields));
    }
    Err(error(
        "measuredDifference: measured is the path of a spectrum file or a curve as readSpectrumFile gives one",
    ))
}

struct Conditions<'a> {
    quantity: &'a str,
    angle: f64,
    pol: &'a str,
    convention: DeltaConvention,
}

impl Conditions<'_> {
    fn angular(&self) -> bool {
        matches!(self.quantity, "PSI" | "DEL")
    }
}

impl<'a> From<&'a Value> for Conditions<'a> {
    fn from(record: &'a Value) -> Self {
        Self {
            quantity: record["quantity"].as_str().unwrap_or("T"),
            angle: record["aoi"].as_f64().unwrap_or(0.0),
            pol: record["pol"].as_str().unwrap_or("avg"),
            convention: if record["deltaConvention"].as_str() == Some("reversed") {
                DeltaConvention::Reversed
            } else {
                DeltaConvention::Azzam
            },
        }
    }
}

struct Report {
    mode: EvalMode,
    design: Vec<f64>,
    deviation: Vec<f64>,
    ppef: Option<f64>,
    level: Option<f64>,
}

fn photometric(
    design: &Design,
    curve: &Conditions<'_>,
    sampled: &Snapshot,
    level_free: bool,
) -> Result<Report, Value> {
    let mode = resolve_eval_mode(design);
    let reading =
        merit_channel_in_cone(design, &sampled.wavelength, curve.angle, mode, |spectrum| {
            let polarized = match curve.pol {
                "s" => &spectrum.s,
                "p" => &spectrum.p,
                _ => &spectrum.average,
            };
            match curve.quantity {
                "R" => &polarized.reflectance,
                "A" => &polarized.absorptance,
                _ => &polarized.transmittance,
            }
        })
        .map_err(|err| error(format!("{CALL}: {err}")))?;
    let level_to_db = LogUnit::Decibel;
    let ppef = peak_to_peak(
        reading
            .iter()
            .zip(&sampled.measured)
            .map(|(&design, &target)| {
                let target_db = if sampled.db {
                    target
                } else {
                    level_to_db.value(target)
                };
                target_db - level_to_db.value(design)
            }),
    );
    let values: Vec<_> = if sampled.db {
        reading
            .into_iter()
            .map(|value| level_to_db.value(value))
            .collect()
    } else {
        reading
    };
    let mut deviation: Vec<_> = values
        .iter()
        .zip(&sampled.measured)
        .map(|(value, target)| value - target)
        .collect();
    let level = level_free.then(|| deviation.iter().sum::<f64>() / deviation.len() as f64);
    if let Some(level) = level {
        deviation.iter_mut().for_each(|value| *value -= level);
    }
    Ok(Report {
        mode,
        design: values,
        deviation,
        ppef: Some(ppef),
        level,
    })
}

fn peak_to_peak(deviations: impl Iterator<Item = f64>) -> f64 {
    let mut low = f64::INFINITY;
    let mut high = f64::NEG_INFINITY;
    for deviation in deviations {
        if !deviation.is_finite() {
            return f64::NAN;
        }
        low = low.min(deviation);
        high = high.max(deviation);
    }
    high - low
}

fn angular(design: &Design, curve: &Conditions<'_>, sampled: &Snapshot) -> Result<Report, Value> {
    let read = ellipsometry_spectrum(
        design,
        EllipsometrySide::Front,
        &sampled.wavelength,
        curve.angle,
        DeltaConvention::Reversed,
    )
    .map_err(|err| error(format!("{CALL}: {err}")))?;
    let (design, deviation) = if curve.quantity == "DEL" {
        let sign = if curve.convention == DeltaConvention::Azzam {
            -1.0
        } else {
            1.0
        };
        let deviation = read
            .delta_deg
            .iter()
            .zip(&sampled.measured)
            .map(|(value, target)| {
                let difference = value - curve.convention.apply(*target);
                sign * ((difference + 180.0).rem_euclid(360.0) - 180.0)
            })
            .collect();
        let design = read
            .delta_deg
            .into_iter()
            .map(|value| curve.convention.apply(value))
            .collect();
        (design, deviation)
    } else {
        let deviation = read
            .psi_deg
            .iter()
            .zip(&sampled.measured)
            .map(|(value, target)| value - target)
            .collect();
        (read.psi_deg, deviation)
    };
    Ok(Report {
        mode: EvalMode::Front,
        design,
        deviation,
        ppef: None,
        level: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated() -> Value {
        json!({ "name": "AR", "substrate": {"material": "BK7", "thickness": 1},
            "incidentMedium": "Air", "exitMedium": "Air", "surfaceMode": "front_only",
            "frontLayers": [{"id": "ar", "material": "SiO2", "thickness": 100}],
            "backLayers": [] })
    }

    fn difference(design: Value, curve: Value, options: Value) -> CallResult {
        call(CALL, &[design, curve, options], &Arc::new(Catalogs::new()))
    }

    fn close(value: &Value, expected: f64) {
        let actual = value.as_f64().unwrap();
        assert!((actual - expected).abs() < 5e-8, "{actual} vs {expected}");
    }

    // Reference values from measuredDifference at 7c9762f.
    #[test]
    fn a_coned_db_curve_matches_its_rows_after_subtracting_the_level() {
        let layer = |material, thickness| json!({"material": material, "thickness": thickness});
        let mut layers = Vec::new();
        for _ in 0..7 {
            layers.extend([layer("TiO2", 58.5), layer("SiO2", 94.2)]);
        }
        layers.push(layer("TiO2", 117.0));
        for _ in 0..7 {
            layers.extend([layer("SiO2", 94.2), layer("TiO2", 58.5)]);
        }
        let mut design = coated();
        design["frontLayers"] = json!(layers);
        design["cone"] = json!({"enabled": true, "halfAngleDeg": 20, "distribution": "uniform", "gridPoints": 7});
        let curve = json!({"quantity": "T", "angle": 32, "pol": "s",
            "wavelength": [520, 525, 530, 535, 540, 545, 550, 555, 560],
            "values": [0.13, 0.14, 0.15, 0.17, 0.20, 0.27, 0.29, 0.29, 0.22]});
        let result = difference(design, curve, json!({"db": true, "levelFree": true})).unwrap();
        close(&result["rms"], 11.539_889_910_993);
        close(&result["ppef"], 33.599_954_200_938);
        close(&result["level"], -39.708_476_474_917);
        close(&result["design"][7], -26.473_045_611_681);
    }

    #[test]
    fn delta_interpolates_and_takes_deviations_across_the_wrap() {
        let curve = json!({"quantity": "DEL", "angle": 63,
            "wavelength": [530, 550, 580], "values": [355, 4, 19]});
        let result = difference(
            coated(),
            curve.clone(),
            json!({"grid": "uniform", "step": 10}),
        )
        .unwrap();
        assert_eq!(
            result["wavelength"],
            json!([530.0, 540.0, 550.0, 560.0, 570.0, 580.0])
        );
        close(&result["measured"][1], 359.394_930_069_930);
        close(&result["deviation"][0], 8.344_140_529_736);
        close(&result["rms"], 7.963_957_490_351);
        assert_eq!(result["ppef"], Value::Null);
        let refusal = difference(coated(), curve, json!({"levelFree": true})).unwrap_err();
        assert_eq!(refusal["code"], "badValue");
        assert_eq!(refusal["fields"]["option"], "levelFree");
    }

    #[test]
    fn the_thinned_grid_clips_to_material_and_curve_coverage() {
        let curve = json!({"quantity": "R", "wavelength": [295, 315, 350, 410, 500, 550],
            "values": [0.019, 0.02, 0.022, 0.024, 0.03, 0.031]});
        let result = difference(
            coated(),
            curve.clone(),
            json!({"grid": "thinned", "thinEvery": 2, "from": 295, "to": 560}),
        )
        .unwrap();
        assert_eq!(result["wavelength"], json!([315.0, 410.0, 550.0]));
        assert_eq!(result["clipped"], true);
        close(&result["rms"], 0.016_220_530_873);
        close(&result["ppef"], 3.983_592_889_559);
        let refusal = difference(coated(), curve, json!({"from": 550, "to": 500})).unwrap_err();
        assert_eq!(refusal["code"], "wavelengthRange");
    }
}
