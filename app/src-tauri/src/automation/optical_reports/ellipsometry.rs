use super::{
    CallResult, Design, Options, error, json, range_notices, require_resolved, valid_angle,
};
use serde_json::Value;
use tf_optics::{
    DeltaConvention, EllipsometrySide, angle_sweep, ellipsometry_angles, ellipsometry_spectrum,
};

fn convention<'a>(options: &Options<'a>) -> Result<(&'a str, DeltaConvention), Value> {
    let name = options.choice(
        "deltaConvention",
        "azzam",
        &["azzam", "reversed"],
        "'azzam' or 'reversed'",
    )?;
    let value = if name == "azzam" {
        DeltaConvention::Azzam
    } else {
        DeltaConvention::Reversed
    };
    Ok((name, value))
}

fn side(name: &str) -> EllipsometrySide {
    if name == "back" {
        EllipsometrySide::Back
    } else {
        EllipsometrySide::Front
    }
}

fn mode<'a>(options: &Options<'a>, design: &Design) -> Result<&'a str, Value> {
    if options.raw.get("side").and_then(Value::as_str) == Some("total") {
        let call = options.call;
        return Err(json!({"code": "badValue",
            "message": format!("{call}: Psi and Delta are measured on one surface, so side is 'front' or 'back', not 'total'"),
            "fields": {"call": call, "option": "side", "takes": "'front' or 'back'", "value": "total"}}));
    }
    options.one_side(design)
}

pub(super) fn spectrum(design: &Design, options: &Value) -> CallResult {
    let options = Options::new(
        "ellipsometry",
        options,
        &[
            "from",
            "to",
            "step",
            "angles",
            "side",
            "deltaConvention",
            "env",
        ],
    )?;
    let angles = match options.raw.get("angles") {
        None => vec![65.0],
        Some(given) => given
            .as_array()
            .filter(|angles| !angles.is_empty())
            .and_then(|angles| {
                angles
                    .iter()
                    .map(|angle| angle.as_f64().filter(|a| valid_angle(*a)))
                    .collect::<Option<Vec<_>>>()
            })
            .ok_or_else(|| {
                options.bad(
                    "angles",
                    "a list of angles of incidence in degrees, each 0 <= angle < 90",
                )
            })?,
    };
    let band = options.band("from", "to", [400.0, 800.0])?;
    let wavelengths = options.grid(band, options.step()?, angles.len())?;
    let (convention_name, convention) = convention(&options)?;
    let mode = mode(&options, design)?;
    require_resolved(design)?;
    let sweeps = angles.into_iter().map(|angle| {
        let sweep = ellipsometry_spectrum(design, side(mode), &wavelengths, angle, convention)
            .map_err(|err| error(err.to_string()))?;
        Ok(json!({"angle": angle, "psi": super::series(&sweep.psi_deg), "delta": super::series(&sweep.delta_deg)}))
    }).collect::<Result<Vec<_>, Value>>()?;
    Ok(
        json!({"mode": mode, "wavelength": wavelengths, "deltaConvention": convention_name,
        "angles": sweeps, "outOfRange": range_notices(design, band, mode)?}),
    )
}

pub(super) fn angular(design: &Design, options: &Value) -> CallResult {
    let options = Options::new(
        "ellipsometryVsAngle",
        options,
        &[
            "wavelength",
            "angleStart",
            "angleEnd",
            "angleStep",
            "side",
            "deltaConvention",
            "env",
        ],
    )?;
    let wavelength = options.wavelength(design)?;
    let seen = |key, default: f64| {
        options
            .raw
            .get(key)
            .cloned()
            .unwrap_or_else(|| json!(default))
    };
    let start = seen("angleStart", 45.0);
    let end = seen("angleEnd", 80.0);
    let Some((first, last)) = start
        .as_f64()
        .zip(end.as_f64())
        .filter(|(first, last)| *first >= 0.0 && first < last && *last <= 89.5)
    else {
        return Err(json!({"code": "angleRange",
            "message": "ellipsometryVsAngle: angleStart and angleEnd are angles of incidence in degrees, 0 <= angleStart < angleEnd <= 89.5",
            "fields": {"call": "ellipsometryVsAngle", "start": start, "end": end, "max": 89.5}}));
    };
    let span = last - first;
    let step = options.number(
        "angleStep",
        0.5,
        &format!("an angle step in degrees from 0.05 up to the span, {span}"),
        |step| (0.05..=span).contains(&step),
    )?;
    let (convention_name, convention) = convention(&options)?;
    let mode = mode(&options, design)?;
    require_resolved(design)?;
    let angles = angle_sweep(first, last, step);
    let sweep = ellipsometry_angles(design, side(mode), wavelength, &angles, convention)
        .map_err(|err| error(err.to_string()))?;
    Ok(
        json!({"mode": mode, "wavelength": wavelength, "deltaConvention": convention_name,
        "angle": angles, "psi": super::series(&sweep.psi_deg), "delta": super::series(&sweep.delta_deg),
        "outOfRange": range_notices(design, [wavelength; 2], mode)?}),
    )
}
