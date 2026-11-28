use serde_json::Value;

use super::{Curve, convert_wavelength, printed, scale_value};

fn csv_quote(field: String) -> String {
    if field.contains([',', '"', '\r', '\n']) {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field
    }
}

pub(super) fn document(
    curves: &[Curve],
    mut lines: Vec<String>,
    unit: &str,
    percent: bool,
) -> String {
    let Some(first) = curves.first() else {
        return String::new();
    };
    let label = match unit {
        "um" => "Wavelength (µm)",
        "cm-1" => "Wavenumber (cm-1)",
        "eV" => "Photon energy (eV)",
        _ => "Wavelength (nm)",
    };
    let shared = curves.iter().all(|curve| {
        curve.points.len() == first.points.len()
            && curve
                .points
                .iter()
                .zip(&first.points)
                .all(|(a, b)| (a.0 - b.0).abs() < 1e-9)
    });
    let mut header = Vec::new();
    for (index, curve) in curves.iter().enumerate() {
        if !shared || index == 0 {
            header.push(label.to_owned());
        }
        let quantity = match curve.quantity {
            "PSI" => "Psi (deg)".to_owned(),
            "DEL" => "Delta (deg)".to_owned(),
            field if percent => format!("%{field}"),
            field => field.to_owned(),
        };
        header.push(csv_quote(format!("{} {quantity}", curve.name)));
    }
    lines.push(header.join(","));
    let rows = curves
        .iter()
        .map(|curve| curve.points.len())
        .max()
        .unwrap_or(0);
    for i in 0..rows {
        let mut row = Vec::new();
        for (index, curve) in curves.iter().enumerate() {
            let point = curve.points.get(i);
            if !shared || index == 0 {
                row.push(
                    point.map_or_else(String::new, |p| printed(convert_wavelength(p.0, unit), "")),
                );
            }
            row.push(point.map_or_else(String::new, |p| printed(scale_value(p.1, percent), "")));
        }
        lines.push(row.join(","));
    }
    lines.join("\r\n") + "\r\n"
}

pub(super) fn spectrum_conditions(curves: &[&Value], name: &str) -> Vec<String> {
    let aoi = |curve: &Value| curve["aoi"].as_f64().unwrap_or(0.0);
    let pol = |curve: &Value| match curve["pol"].as_str() {
        Some("s") => "s",
        Some("p") => "p",
        _ => "average",
    };
    let mut lines = vec![format!("# {name}")];
    let angle = aoi(curves[0]);
    if curves.iter().all(|curve| aoi(curve) == angle) {
        lines.push(format!("# AOI {angle} deg"));
    }
    let polarization = pol(curves[0]);
    let polarization = if curves.iter().all(|curve| pol(curve) == polarization) {
        polarization
    } else {
        "per column"
    };
    lines.push(format!("# Polarization: {polarization}"));
    lines
}
