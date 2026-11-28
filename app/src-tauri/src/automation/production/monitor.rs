use super::super::wire::wire_number;
use super::{
    CallResult, bad_value, check_keys, check_options, choice, error, number, require_resolved,
    wavelength_band,
};
use serde_json::{Value, json};
use tf_design::Design;
use tf_monitor::{
    ChipPlan, MonitorError, Options, Polarization, Quantity, Setup, Side, assign_chips,
    auto_chip_lambdas, build_monitor_worksheet, deposition_run, step_spectra,
};

pub(super) const RUN_OPTIONS: &[&str] = &[
    "side",
    "otherSide",
    "quantity",
    "angle",
    "pol",
    "from",
    "to",
    "step",
    "chips",
];

pub(super) fn side_name(side: Side) -> &'static str {
    match side {
        Side::Front => "front",
        Side::Back => "back",
    }
}

pub(super) fn quantity_name(quantity: Quantity) -> &'static str {
    match quantity {
        Quantity::R => "R",
        Quantity::T => "T",
        Quantity::A => "A",
    }
}

struct Reading<'a> {
    side: Side,
    quantity: &'a str,
    angle: f64,
    pol: Polarization,
}

impl<'a> Reading<'a> {
    fn parse(call: &str, design: &Design, options: &'a Value) -> Result<Self, Value> {
        let default_side = if design.surface_mode() == "back_only" {
            "back"
        } else {
            "front"
        };
        let side = match choice(call, options, "side", default_side, &["front", "back"])? {
            "back" => Side::Back,
            _ => Side::Front,
        };
        Ok(Self {
            side,
            quantity: choice(call, options, "quantity", "T", &["T", "R"])?,
            angle: number(
                (call, options),
                "angle",
                0.0,
                "an angle of incidence in degrees, 0 <= angle < 90",
                |angle| (0.0..90.0).contains(&angle),
            )?,
            pol: Polarization::from_name(choice(call, options, "pol", "avg", &["avg", "s", "p"])?),
        })
    }

    fn count(&self, design: &Design) -> usize {
        match self.side {
            Side::Front => design.front_layers.len(),
            Side::Back => design.back_layers.len(),
        }
    }
}

const CHIP_OPTIONS: &[&str] = &["layersPerChip", "plan", "glass", "witnessRatio"];
const MAX_CHIP: usize = 10_000;

fn chip_number(n: f64) -> bool {
    n.fract() == 0.0 && (1.0..=MAX_CHIP as f64).contains(&n)
}

fn chip_plan(call: &str, design: &Design, chips: &Value, count: usize) -> Result<ChipPlan, Value> {
    check_keys(call, chips, CHIP_OPTIONS, "chips.")?;
    let size = number(
        (call, chips),
        "layersPerChip",
        3.0,
        &format!("a whole number of layers from 1 to {MAX_CHIP}"),
        chip_number,
    )? as usize;
    let ratio = number(
        (call, chips),
        "witnessRatio",
        1.0,
        "a ratio from 0.05 to 10",
        |ratio| (0.05..=10.0).contains(&ratio),
    )?;
    let chip_by_step = match chips.get("plan") {
        None => assign_chips(count, size),
        Some(plan) => plan.as_array().filter(|items| items.len() == count).and_then(|items| {
            items.iter().map(|item| item.as_f64().filter(|&n| chip_number(n)).map(|n| n as usize)).collect()
        }).ok_or_else(|| bad_value(call, "chips.plan", &format!("a chip number from 1 to {MAX_CHIP} for each of the side's {count} layers, empty ones included"), plan))?,
    };
    let glass = chips
        .get("glass")
        .map(|value| {
            let id = value
                .as_str()
                .filter(|id| !id.is_empty())
                .ok_or_else(|| bad_value(call, "chips.glass", "a material id", value))?;
            design
                .material(id)
                .map_err(|err| error(format!("{call}: chips.glass: {err}")))?;
            Ok::<_, Value>(id.to_owned())
        })
        .transpose()?;
    Ok(ChipPlan {
        chip_by_step,
        glass,
        witness_ratio: ratio,
    })
}

pub(super) fn process_settings(
    call: &str,
    design: &Design,
    options: &Value,
) -> Result<Setup, Value> {
    let reading = Reading::parse(call, design, options)?;
    let other_side_coated =
        choice(call, options, "otherSide", "bare", &["bare", "coated"])? == "coated";
    let [lambda_start_nm, lambda_end_nm, lambda_step_nm] =
        wavelength_band(call, options, ["from", "to"], [400.0, 1100.0, 0.5])?;
    require_resolved(design)?;
    let chips = options
        .get("chips")
        .filter(|chips| !chips.is_null())
        .map(|chips| {
            if !chips.is_object() {
                return Err(bad_value(
                    call,
                    "chips",
                    "null for the part, or an object of layersPerChip, plan, glass, witnessRatio",
                    chips,
                ));
            }
            chip_plan(call, design, chips, reading.count(design))
        })
        .transpose()?;
    Ok(Setup {
        side: reading.side,
        other_side_coated,
        quantity: Quantity::from_name(reading.quantity),
        polarization: reading.pol,
        angle_deg: reading.angle,
        lambda_start_nm,
        lambda_end_nm,
        lambda_step_nm,
        chips,
    })
}

pub(super) fn process_steps(design: &Design, options: &Value) -> CallResult {
    let call = "processSteps";
    check_options(call, options, RUN_OPTIONS)?;
    let setup = process_settings(call, design, options)?;
    let run = deposition_run(design, &setup);
    let spectra = step_spectra(design, &setup).map_err(|err| error(format!("{call}: {err}")))?;
    let steps: Vec<_> = run
        .active
        .iter()
        .zip(spectra.steps)
        .enumerate()
        .map(|(i, (layer, values))| {
            json!({ "step": i + 1, "layer": layer.step + 1, "material": layer.material,
            "thickness": layer.thickness, "chip": layer.chip, "values": values })
        })
        .collect();
    let quantity = quantity_name(setup.quantity);
    Ok(
        json!({ "mode": side_name(setup.side), "quantity": quantity, "wavelength": spectra.lambda, "bare": spectra.baseline, "steps": steps }),
    )
}

pub(super) fn worksheet(design: &Design, options: &Value) -> CallResult {
    let call = "monitorWorksheet";
    check_options(
        call,
        options,
        &[
            "side",
            "quantity",
            "angle",
            "pol",
            "chips",
            "wavelengths",
            "signalErrorPct",
            "noiseFloorPct",
            "maxTerminationErrPct",
        ],
    )?;
    let reading = Reading::parse(call, design, options)?;
    let mut settings = Options {
        quantity: Quantity::from_name(reading.quantity),
        angle_deg: reading.angle,
        polarization: reading.pol,
        signal_error_pct: number(
            (call, options),
            "signalErrorPct",
            0.3,
            "a percentage from 0.001 to 50",
            |n| (0.001..=50.0).contains(&n),
        )?,
        abs_signal_error_pct: number(
            (call, options),
            "noiseFloorPct",
            0.1,
            "a percentage from 0 to 10",
            |n| (0.0..=10.0).contains(&n),
        )?,
        max_termination_err_pct: number(
            (call, options),
            "maxTerminationErrPct",
            1.0,
            "a percentage from 0.01 to 100",
            |n| (0.01..=100.0).contains(&n),
        )?,
        ..Options::default()
    };
    let chips = options.get("chips");
    if let Some(value) = chips.filter(|value| !value.is_object()) {
        return Err(bad_value(
            call,
            "chips",
            "an object of layersPerChip, plan, glass, witnessRatio",
            value,
        ));
    }
    require_resolved(design)?;
    let count = reading.count(design);
    let plan = chip_plan(call, design, chips.unwrap_or(&Value::Null), count)?;
    settings.chip_material = plan.glass;
    settings.chip_by_step = Some(plan.chip_by_step);
    settings.witness_ratio = plan.witness_ratio;
    let mut deposited;
    let design = if reading.side == Side::Back {
        deposited = design.clone();
        deposited.front_layers = design.back_layers.iter().rev().cloned().collect();
        &deposited
    } else {
        design
    };
    let fail = |err| match err {
        MonitorError::NoIndex {
            material_id,
            lambda_nm,
        } => error(format!(
            "{call}: {material_id} has no refractive index at {lambda_nm} nm, and the worksheet needs one there."
        )),
        err => error(format!("{call}: {err}")),
    };
    settings.lambda_by_step = match options.get("wavelengths") {
        None => None,
        Some(value) if value.as_str() == Some("auto") => Some(auto_chip_lambdas(design, &settings).map_err(fail)?),
        Some(value) => Some(wavelength_plan(value, count).ok_or_else(|| bad_value(call, "wavelengths", &format!("'auto', a wavelength in nm above 0 for every chip, or one for each of the side's {count} layers, empty ones included"), value))?),
    };
    let mode = side_name(reading.side);
    if count == 0 {
        return Ok(json!({ "mode": mode, "rows": [], "chips": [], "runLength": 0 }));
    }
    let sheet = build_monitor_worksheet(design, &settings).map_err(fail)?;
    let rows: Vec<_> = sheet.rows.iter().map(|row| {
        let curve = row.curve.as_ref().map(|curve| json!({ "thickness": curve.thickness, "signal": curve.y }));
        json!({
            "step": row.step, "layer": count - row.layer_index, "chip": row.chip, "onChip": row.on_chip,
            "material": row.material, "wavelength": row.lambda, "thickness": row.thickness, "signal": row.signal,
            "turningPoints": row.turning_points, "amplitude": row.amplitude, "swingIn": row.swing_in,
            "swingOut": row.swing_out, "cutoffRatio": row.cutoff_ratio,
            "terminationError": row.termination_err_nm.map(wire_number),
            "crystal": row.crystal_nm, "initialLevel": row.initial_level, "poor": row.poor, "strategy": row.strategy.name(), "curve": curve,
        })
    }).collect();
    let chips: Vec<_> = sheet.chips.iter().map(|chip| json!({ "chip": chip.chip, "wavelength": chip.lambda, "initialLevel": chip.initial_level, "steps": chip.steps })).collect();
    Ok(json!({ "mode": mode, "rows": rows, "chips": chips, "runLength": sheet.x_end }))
}

fn wavelength_plan(value: &Value, count: usize) -> Option<Vec<f64>> {
    let positive = |value: &Value| value.as_f64().filter(|&n| n > 0.0);
    if let Some(wavelength) = positive(value) {
        return Some(vec![wavelength; count]);
    }
    let items = value.as_array().filter(|items| items.len() == count)?;
    items.iter().map(positive).collect()
}
