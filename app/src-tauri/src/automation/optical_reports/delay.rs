use super::{
    CallResult, Design, MAX_POINTS, Options, error, json, positive, range_notices,
    require_resolved, wire_number,
};
use serde_json::Value;
use tf_optics::{
    Coefficient, DelaySpectrum, PhaseEvaluator, PhaseSide, PolarizationChoice, delay_spectrum,
    uniform_delay_spectrum,
};

pub(super) fn report(design: &Design, raw: &Value) -> CallResult {
    let options = Options::new(
        "groupDelay",
        raw,
        &[
            "from",
            "to",
            "step",
            "angle",
            "pol",
            "response",
            "side",
            "reference",
            "env",
        ],
    )?;
    let step_given = options.raw.get("step");
    let step = if step_given.and_then(Value::as_str) == Some("auto") {
        None
    } else {
        Some(options.number(
            "step",
            0.5,
            "a wavelength step in nm above 0, or 'auto'",
            positive,
        )?)
    };
    let band = options.band("from", "to", [400.0, 800.0])?;
    let angle = options.angle()?;
    let pol = options.pol()?;
    let response = options.choice("response", "R", &["R", "T"], "'R' or 'T'")?;
    let reference = options
        .raw
        .get("reference")
        .map(|_| options.number("reference", 0.0, "a wavelength in nm above 0", positive))
        .transpose()?;
    let mode = if options.raw.get("side").and_then(Value::as_str) == Some("total") {
        if response != "T" {
            return Err(json!({"code": "badValue",
                "message": "groupDelay: the whole part is computed in transmission alone, so with response 'R' side is 'front' or 'back', not 'total'",
                "fields": {"call": "groupDelay", "option": "side", "takes": "'front' or 'back' with response 'R'", "value": "total"}}));
        }
        "total"
    } else {
        options.one_side(design)?
    };
    let side = match mode {
        "back" => PhaseSide::Back,
        "total" => PhaseSide::Whole,
        _ => PhaseSide::Front,
    };
    let coefficient = if response == "T" {
        Coefficient::Transmission
    } else {
        Coefficient::Reflection
    };
    let polarization = match pol {
        "s" => PolarizationChoice::S,
        "p" => PolarizationChoice::P,
        _ => PolarizationChoice::Average,
    };
    require_resolved(design)?;
    let evaluator = PhaseEvaluator::new(design, side, coefficient, angle)
        .map_err(|err| error(err.to_string()))?;
    let result = match step {
        Some(step) => uniform_delay_spectrum(&evaluator, polarization, band, step, MAX_POINTS)
            .map_err(|_| {
                error(format!(
                    "groupDelay: more than {MAX_POINTS} points; take a larger step"
                ))
            })?,
        None => delay_spectrum(&evaluator, polarization, band[0], band[1], false),
    };
    let offset = phase_offset(&result, reference);
    let phase: Vec<_> = result
        .phase_deg
        .iter()
        .map(|phase| wire_number(phase - offset.unwrap_or(0.0)))
        .collect();
    let knots: Vec<_> = result.knot_samples.iter().map(|knot| json!({
        "wavelength": knot.wavelength_nm, "gd": knot.gd_fs.map(wire_number), "gdd": knot.gdd_fs2.map(wire_number),
        "tod": knot.tod_fs3.map(wire_number), "cdc": knot.cdc_fs_per_nm.map(wire_number),
    })).collect();
    let invalid: Vec<_> = result
        .invalid
        .iter()
        .map(|point| {
            json!({
                "wavelength": point.wavelength_nm, "reason": point.reason,
            })
        })
        .collect();
    let models: Vec<_> = result.models.iter().map(|model| &model.key).collect();
    Ok(json!({
        "mode": mode, "response": response, "angle": angle, "pol": pol,
        "step": step.map_or(json!("auto"), |step| json!(step)), "reference": reference.filter(|_| offset.is_some()),
        "wavelength": result.wavelengths_nm, "phase": phase,
        "gd": super::series(&result.gd_fs), "gdd": super::series(&result.gdd_fs2),
        "tod": super::series(&result.tod_fs3), "cdc": super::series(&result.cdc_fs_per_nm),
        "outside": result.outside_range, "knots": knots, "invalid": invalid, "models": models,
        "outOfRange": range_notices(design, band, mode)?,
    }))
}

fn phase_offset(result: &DelaySpectrum, reference: Option<f64>) -> Option<f64> {
    let reference = reference?;
    let (_, phase) = result
        .wavelengths_nm
        .iter()
        .zip(&result.phase_deg)
        .min_by(|(a, _), (b, _)| (*a - reference).abs().total_cmp(&(*b - reference).abs()))?;
    phase.is_finite().then_some(*phase)
}
