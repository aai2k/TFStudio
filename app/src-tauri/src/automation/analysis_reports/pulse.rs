use super::stack::validate_materials;
use super::{CallResult, ReportOptions, bad_value, error};
use crate::automation::{optics, parse_design};
use serde_json::{Map, Value, json};
use std::sync::Arc;
use tf_materials::Catalogs;
use tf_optics::EvalMode;
use tf_optics::pulse::{carrier_omega, wavelength_from_omega};

const OPTIONS: [&str; 14] = [
    "source",
    "shape",
    "centre",
    "duration",
    "bandwidth",
    "order",
    "gdd",
    "tod",
    "side",
    "response",
    "pol",
    "angle",
    "passes",
    "env",
];
const METRICS: [(&str, &str); 13] = [
    ("flpFwhm", "flpFwhmFs"),
    ("inputFwhm", "inputFwhmFs"),
    ("outputFwhm", "outputFwhmFs"),
    ("outputRms", "outputRmsFs"),
    ("peakVsFlp", "peakVsFlp"),
    ("transformLimitedRatio", "transformLimitedRatio"),
    ("energyRatio", "energyRatio"),
    ("delay", "delayFs"),
    ("residualGdd", "residualGddFs2"),
    ("residualTod", "residualTodFs3"),
    ("inputBandwidth", "inputBandwidthNm"),
    ("outputBandwidth", "outputBandwidthNm"),
    ("timeBandwidth", "outputTimeBandwidth"),
];

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    if name == "setPulseSpectrum" {
        return set_spectrum(args);
    }
    let opts = ReportOptions::parse(name, args, &OPTIONS)?;
    let raw = args.first().unwrap_or(&Value::Null);
    let design = parse_design(raw, catalogs)?;
    let source = opts.string(
        "source",
        "model",
        &["model", "design"],
        "'model' or 'design'",
    )?;
    let shape = opts.string(
        "shape",
        "gaussian",
        &["gaussian", "sech2", "superGaussian"],
        "'gaussian', 'sech2' or 'superGaussian'",
    )?;
    let asked_centre = opts
        .get("centre")
        .map(|_| opts.float("centre", 800.0, "a wavelength in nm above 0", positive))
        .transpose()?;
    let duration = opts.float("duration", 10.0, "a duration in fs above 0", positive)?;
    let bandwidth = opts.float(
        "bandwidth",
        100.0,
        "a spectral FWHM in nm above 0",
        positive,
    )?;
    let order = opts.float("order", 2.0, "a super-Gaussian order above 0", positive)?;
    let gdd = opts.float("gdd", 0.0, "a GDD in fs²", f64::is_finite)?;
    let tod = opts.float("tod", 0.0, "a TOD in fs³", f64::is_finite)?;
    let response = opts.string("response", "R", &["R", "T"], "'R' or 'T'")?;
    let pol = opts.string("pol", "avg", &["avg", "s", "p"], "'avg', 's' or 'p'")?;
    let angle = opts.float(
        "angle",
        0.0,
        "an angle of incidence in degrees, 0 <= angle < 90",
        |n| (0.0..90.0).contains(&n),
    )?;
    let passes = opts.float("passes", 1.0, "a whole number of bounces, 1 or more", |n| {
        n >= 1.0 && n.fract() == 0.0
    })?;
    let default_side = if design.surface_mode() == "back_only" {
        "back"
    } else {
        "front"
    };
    let side = opts.string(
        "side",
        default_side,
        &["front", "back", "total"],
        "'front', 'back' or 'total'",
    )?;
    if side == "total" && response == "R" {
        return Err(json!({
            "code": "badValue", "fields": {"call": name, "option": "side", "takes": "'front' or 'back' with response 'R'", "value": side},
            "message": "pulseAnalysis: the whole part is computed in transmission alone, so with response 'R' side is 'front' or 'back', not 'total'"
        }));
    }
    let (table, centroid) = if source == "design" {
        pulse_table(&raw["pulseSpectrum"]).ok_or_else(|| json!({
            "code": "noPulseSpectrum", "fields": {"call": name},
            "message": "pulseAnalysis: the design holds no pulse spectrum with light in it; set one with setPulseSpectrum, or take source 'model'"
        }))?
    } else {
        (Value::Null, 800.0)
    };
    let centre = asked_centre.unwrap_or(centroid);
    validate_materials(&design)?;
    let pulse = json!({
        "shape": if source == "design" { "table" } else { shape },
        "centerWavelengthNm": centre, "durationFs": duration, "bandwidthNm": bandwidth,
        "order": order, "gddFs2": gdd, "todFs3": tod, "table": table
    });
    let request = json!({"design": raw, "request": {
        "pulse": pulse, "side": if side == "total" { "whole" } else { side },
        "target": response, "polarization": pol, "thetaDeg": angle, "passes": passes
    }});
    let result = crate::analysis::evaluate(name, request, Some(catalogs.clone()))
        .map_err(|err| error(format!("{name}: {err}")))?;
    if result["valid"] == false {
        let why = match result["reason"].as_str() {
            Some("spectrumReachesZeroFrequency") => "the pulse is too short for its centre wavelength: part of its spectrum reaches zero frequency".to_string(),
            Some("responseUnavailable") => format!("the coating's response is not available: {}", result["detail"].as_str().unwrap_or_default()),
            Some("noOutput") => "no light comes out: the part absorbs all of it, or at this angle reflects all of it inside".to_string(),
            _ => result["reason"].to_string(),
        };
        return Err(error(format!("{name}: {why}")));
    }

    let metrics: Map<_, _> = METRICS
        .iter()
        .map(|(plain, window)| (plain.to_string(), result["metrics"][*window].clone()))
        .collect();
    let spectrum = &result["spectrum"];
    let band = &spectrum["bandNm"];
    let notices = match band[0].as_f64().zip(band[1].as_f64()) {
        Some((from, to)) => optics::range_notices_for(
            &design,
            [from, to],
            match side {
                "back" => EvalMode::Back,
                "total" => EvalMode::Total,
                _ => EvalMode::Front,
            },
        )?,
        None => Vec::new(),
    };
    let temporal = |key| {
        let curve = &result["time"][key];
        json!({"t": curve["x"], "intensity": curve["y"]})
    };
    let spectral = |key| {
        let curve = &spectrum[key];
        json!({"wavelength": reversed(&curve["x"]), "values": reversed(&curve["y"])})
    };
    Ok(json!({
        "mode": side, "response": response, "pol": pol, "angle": angle, "passes": passes, "source": source,
        "centre": centre, "converged": result["converged"], "chirped": result["chirped"], "metrics": metrics,
        "time": {"flp": temporal("flp"), "input": temporal("input"), "output": temporal("output")},
        "spectrum": {"input": spectral("input"), "output": spectral("output"),
            "coatingGdd": spectral("coatingGddFs2"), "compensatingGdd": spectral("compensatingGddFs2"), "band": band},
        "echoDelay": result["echoDelayFs"], "outOfRange": notices
    }))
}

fn positive(n: f64) -> bool {
    n > 0.0
}

fn reversed(values: &Value) -> Vec<&Value> {
    values.as_array().into_iter().flatten().rev().collect()
}

fn set_spectrum(args: &[Value]) -> CallResult {
    let name = "setPulseSpectrum";
    let given = args.get(1);
    let (mut rows, unit, source) = match given
        .and_then(Value::as_str)
        .filter(|path| !path.is_empty())
    {
        Some(path) => {
            let (rows, unit) = read_pulse_rows(path)?;
            let source = std::path::Path::new(path)
                .file_name()
                .and_then(|name| name.to_str());
            (rows, unit, source)
        }
        None => {
            let takes = "the path of a text table, or rows [wavelength nm, intensity] or [wavelength nm, intensity, phase rad]";
            let rows = given
                .and_then(Value::as_array)
                .and_then(|rows| rows.iter().map(pulse_row).collect::<Option<Vec<_>>>())
                .ok_or_else(|| bad_value(name, "fileOrRows", takes, given))?;
            (rows, "nm", None)
        }
    };
    let usable = |x: f64, intensity: f64| x > 0.0 && intensity >= 0.0;
    if rows.iter().filter(|(x, i, _)| usable(*x, *i)).count() < 2 {
        return Err(error(
            "setPulseSpectrum: a spectrum needs at least two rows with a wavelength above zero and an intensity not below zero",
        ));
    }
    if !rows.iter().any(|(x, i, _)| usable(*x, *i) && *i > 0.0) {
        return Err(error(
            "setPulseSpectrum: no row has an intensity above zero",
        ));
    }
    if rows.iter().any(|(_, _, p)| p.is_some()) && rows.iter().any(|(_, _, p)| p.is_none()) {
        return Err(error(
            "setPulseSpectrum: some rows have a phase and others none; give every row a phase, or none",
        ));
    }
    rows.sort_by(|left, right| left.0.total_cmp(&right.0));
    let mut design = args
        .first()
        .and_then(Value::as_object)
        .cloned()
        .ok_or_else(|| error("setPulseSpectrum: the design must be an object"))?;
    let mut spectrum = json!({"xUnit": unit, "rows": rows});
    if let Some(source) = source {
        spectrum["source"] = json!(source);
    }
    design.insert("pulseSpectrum".into(), spectrum);
    Ok(Value::Object(design))
}

type PulseRow = (f64, f64, Option<f64>);

fn pulse_row(value: &Value) -> Option<PulseRow> {
    match value.as_array()?.as_slice() {
        [x, intensity] => Some((x.as_f64()?, intensity.as_f64()?, None)),
        [x, intensity, phase] => Some((x.as_f64()?, intensity.as_f64()?, Some(phase.as_f64()?))),
        _ => None,
    }
}

fn read_pulse_rows(path: &str) -> Result<(Vec<PulseRow>, &'static str), Value> {
    let bytes =
        std::fs::read(path).map_err(|err| error(format!("setPulseSpectrum: {path}: {err}")))?;
    let text = crate::host::text::decode_text(&bytes);
    let no_columns = || {
        error(format!(
            "setPulseSpectrum: {path} holds no wavelength and intensity columns"
        ))
    };
    let table = super::super::measurement_readers::parse_table(&text).ok_or_else(no_columns)?;
    let mut usable = table
        .columns
        .iter()
        .filter(|column| column.y.len() == table.x.len());
    let intensity = &usable.next().ok_or_else(no_columns)?.y;
    let phase = usable.next().map(|column| &column.y);
    let rows = table
        .x
        .iter()
        .zip(intensity)
        .enumerate()
        .filter_map(|(i, (&x, &intensity))| {
            let phase = phase
                .and_then(|column| column.get(i).copied())
                .filter(|phase| phase.is_finite());
            (x.is_finite() && intensity.is_finite()).then_some((x, intensity, phase))
        })
        .collect();
    let unit = match table.unit.name() {
        unit @ ("um" | "cm-1" | "eV") => unit,
        _ => "nm",
    };
    Ok((rows, unit))
}

fn pulse_table(stored: &Value) -> Option<(Value, f64)> {
    let unit = stored["xUnit"].as_str().unwrap_or("nm");
    let rows = stored["rows"].as_array()?;
    let phased = rows.iter().any(|row| row[2].is_number());
    let mut samples: Vec<_> = rows
        .iter()
        .filter_map(|row| {
            let x = row[0].as_f64().filter(|&x| x > 0.0)?;
            let wavelength = match unit {
                "um" => 1000.0 * x,
                "cm-1" => 1e7 / x,
                "eV" => 1239.841984 / x,
                _ => x,
            };
            let mut intensity = row[1].as_f64().filter(|&i| i >= 0.0)?;
            if unit == "nm" || unit == "um" {
                intensity *= wavelength.powi(2);
            }
            let phase = if phased { row[2].as_f64()? } else { 0.0 };
            let omega = carrier_omega(wavelength);
            (omega.is_finite() && intensity.is_finite())
                .then_some((omega, intensity, phase, wavelength))
        })
        .collect();
    samples.sort_by(|left, right| left.0.total_cmp(&right.0));
    samples.dedup_by(|right, left| right.0 == left.0);
    let mut weight = 0.0;
    let mut moment = 0.0;
    for pair in samples.windows(2) {
        let (left, right) = (pair[0], pair[1]);
        let width = right.0 - left.0;
        weight += width * (left.1 + right.1) / 2.0;
        moment += width * (left.0 * left.1 + right.0 * right.1) / 2.0;
    }
    if weight <= 0.0 || !weight.is_finite() || !moment.is_finite() {
        return None;
    }
    let centre = (wavelength_from_omega(moment / weight) * 100.0).round() / 100.0;
    let table = json!({
        "wavelengthNm": samples.iter().map(|sample| sample.3).collect::<Vec<_>>(),
        "intensity": samples.iter().map(|sample| sample.1).collect::<Vec<_>>(),
        "phaseRad": phased.then(|| samples.iter().map(|sample| sample.2).collect::<Vec<_>>())
    });
    Some((table, centre))
}
