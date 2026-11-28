use std::io::ErrorKind;
use std::path::Path;

use serde_json::{Value, json};

use crate::automation::design::write_new;
use crate::host::paths::write_file_atomic;

use super::records::{Curve, angular, curve_list, held_curve};
use super::{CallResult, ELLIPSOMETRY, SPECTRA, check, design, error, options};

mod csv;
mod jcamp;

const CALL: &str = "exportMeasuredCurves";

pub(super) fn save(args: &[Value]) -> CallResult {
    let design = design(args, CALL)?;
    let file = args
        .get(1)
        .and_then(Value::as_str)
        .filter(|path| !path.is_empty());
    check(
        CALL,
        "filePath",
        args.get(1),
        file.is_some(),
        "the path of a file",
    )?;
    let file = file.unwrap_or_default();
    let opts = options(
        args.get(2),
        CALL,
        &["curves", "format", "xUnit", "scale", "overwrite"],
    )?;
    let given = |key| opts.get(key);
    let curves = selected_curves(design, given("curves"))?;
    let angular = curve_is_angular(curves[0]);
    let format = given("format").map_or(Some("csv"), Value::as_str);
    check(
        CALL,
        "format",
        given("format"),
        format == Some("csv") || (!angular && format == Some("jcamp")),
        if angular {
            "'csv' for Ψ and Δ"
        } else {
            "'csv' or 'jcamp'"
        },
    )?;
    let unit = given("xUnit").map_or(Some("nm"), Value::as_str);
    let allowed_unit =
        matches!(unit, Some("nm" | "um")) || unit == Some(if angular { "eV" } else { "cm-1" });
    check(
        CALL,
        "xUnit",
        given("xUnit"),
        allowed_unit,
        if angular {
            "'nm', 'um' or 'eV'"
        } else {
            "'nm', 'um' or 'cm-1'"
        },
    )?;
    let scale = given("scale");
    check(
        CALL,
        "scale",
        scale,
        scale.is_none()
            || (!angular && matches!(scale.and_then(Value::as_str), Some("percent" | "fraction"))),
        if angular {
            "not taken for Ψ and Δ, which are written in degrees"
        } else {
            "'percent' or 'fraction'"
        },
    )?;
    let overwrite = given("overwrite").map_or(Some(false), Value::as_bool);
    check(
        CALL,
        "overwrite",
        given("overwrite"),
        overwrite.is_some(),
        "true or false",
    )?;

    let unit = unit.unwrap_or("nm");
    let percent = !angular && scale.and_then(Value::as_str) != Some("fraction");
    let name = design["name"].as_str().filter(|name| !name.is_empty());
    let data: Vec<_> = curves
        .iter()
        .copied()
        .map(Curve::from)
        .filter(|curve| !curve.points.is_empty())
        .collect();
    let text = if format == Some("jcamp") {
        jcamp::document(&data, name.unwrap_or("spectra"), unit, percent)
    } else {
        let conditions = if angular {
            Vec::new()
        } else {
            csv::spectrum_conditions(&curves, name.unwrap_or("design"))
        };
        csv::document(&data, conditions, unit, percent)
    };
    write(Path::new(file), &text, overwrite.unwrap_or(false)).map_err(|cause| {
        if cause.kind() == ErrorKind::AlreadyExists && overwrite != Some(true) {
            return json!({ "code": "fileExists", "fields": { "call": CALL, "path": file },
                "message": format!("{file} exists; pass {{ overwrite: true }} to write over it") });
        }
        error(format!("{CALL}: {file}: {cause}"))
    })?;
    Ok(Value::Null)
}

fn write(path: &Path, text: &str, overwrite: bool) -> std::io::Result<()> {
    if overwrite {
        write_file_atomic(path, text.as_bytes())
    } else {
        write_new(path, text.as_bytes())
    }
}

fn curve_is_angular(curve: &Value) -> bool {
    curve["quantity"].as_str().is_some_and(angular)
}

fn selected_curves<'a>(design: &'a Value, names: Option<&Value>) -> Result<Vec<&'a Value>, Value> {
    let parsed = names
        .and_then(Value::as_array)
        .filter(|names| !names.is_empty() && names.iter().all(Value::is_string));
    check(
        CALL,
        "curves",
        names,
        names.is_none() || parsed.is_some(),
        "a list of names of curves the design holds",
    )?;
    let curves: Vec<_> = if let Some(names) = parsed {
        names
            .iter()
            .filter_map(Value::as_str)
            .map(|name| held_curve(CALL, design, name))
            .collect::<Result<_, _>>()?
    } else {
        let spectra = curve_list(design, SPECTRA);
        if spectra.is_empty() {
            curve_list(design, ELLIPSOMETRY)
        } else {
            spectra
        }
        .iter()
        .collect()
    };
    let first = curves
        .first()
        .ok_or_else(|| error(format!("{CALL}: the design holds no measured curve")))?;
    if curves
        .iter()
        .any(|curve| curve_is_angular(curve) != curve_is_angular(first))
    {
        return Err(error(format!(
            "{CALL}: curves are all R, T and A, which Measured Spectra writes, or all Ψ and Δ, which Measured Ellipsometry writes"
        )));
    }
    Ok(curves)
}

fn convert_wavelength(wavelength: f64, unit: &str) -> f64 {
    match unit {
        "um" => wavelength / 1000.0,
        "cm-1" if wavelength > 0.0 => 1e7 / wavelength,
        "eV" if wavelength > 0.0 => 1239.841984 / wavelength,
        "cm-1" | "eV" => f64::NAN,
        _ => wavelength,
    }
}

fn printed(value: f64, nonfinite: &str) -> String {
    if !value.is_finite() {
        return nonfinite.to_owned();
    }
    if value.abs() >= 1e21 {
        let exponent = format!("{value:e}");
        return exponent.replace('e', "e+");
    }
    // The legacy writer reads its fixed decimal back as a number before printing it.
    let fixed = format!("{value:.12}");
    let rounded = fixed.parse::<f64>().unwrap_or(value);
    if rounded == 0.0 {
        "0".to_owned()
    } else if rounded.abs() < 1e-6 {
        format!("{rounded:e}")
    } else {
        rounded.to_string()
    }
}

fn scale_value(value: f64, percent: bool) -> f64 {
    if percent { value * 100.0 } else { value }
}
