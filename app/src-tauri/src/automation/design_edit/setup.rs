use super::{
    Arc, CallResult, Catalogs, Design, Map, Side, Value, check, design_arg, error, number, options,
    parse_design, require_material, with_layers,
};

const OPTIONS: &[&str] = &[
    "name",
    "incidentMedium",
    "exitMedium",
    "substrate",
    "substrateThicknessMm",
    "surfaceMode",
    "mfEvalMode",
    "referenceWavelength",
    "stressTemperatureC",
    "depositionTemperatureC",
    "substrateDiameterMm",
    "cone",
    "temperatureC",
];
const TEMPERATURE: &str = "a temperature in °C above -273.15, or null to unset it";
const WAVELENGTH: &str = "a wavelength in nm above 0";

pub(super) fn apply(call: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let (mut design, arg) = if call == "newDesign" {
        (
            serde_json::to_value(Design::new("New Design")).map_err(|e| error(e.to_string()))?,
            args.first(),
        )
    } else {
        (design_arg(args, call)?, args.get(1))
    };
    let opts = options(arg, call, OPTIONS)?;
    let old = design["referenceWavelength"].as_f64();
    apply_base(&mut design, &opts);
    let reference = check_base(call, &design)?;
    apply_conditions(call, &mut design, &opts)?;
    let parsed = parse_design(&design, catalogs)?;
    for material in [
        &design["incidentMedium"],
        &design["exitMedium"],
        &design["substrate"]["material"],
    ] {
        require_material(&parsed, Some(material))?;
    }
    if let Some(old) = old.filter(|old| *old > 0.0 && *old != reference) {
        rescale(&mut design, parsed, old, reference)?;
    }
    if design["surfaceMode"] == "symmetric" {
        let front = Side::Front.layers(&design).to_vec();
        with_layers(&mut design, Side::Front, front);
    }
    Ok(design)
}

fn apply_base(design: &mut Value, opts: &Map<String, Value>) {
    if let Some(name) = opts.get("name") {
        design["name"] = name.clone()
    }
    for key in [
        "incidentMedium",
        "exitMedium",
        "surfaceMode",
        "mfEvalMode",
        "referenceWavelength",
    ] {
        if let Some(given) = opts.get(key).filter(|value| !value.is_null()) {
            design[key] = given.clone();
        }
    }
    for (key, fallback) in [
        ("surfaceMode", Value::from("front_only")),
        ("mfEvalMode", Value::from("side")),
        ("referenceWavelength", Value::from(550)),
    ] {
        if design[key].is_null() {
            design[key] = fallback
        }
    }
    if !design["substrate"].is_object() {
        design["substrate"] = Value::Object(Map::new())
    }
    for (option, field) in [
        ("substrate", "material"),
        ("substrateThicknessMm", "thickness"),
    ] {
        if let Some(given) = opts.get(option).filter(|value| !value.is_null()) {
            design["substrate"][field] = given.clone()
        }
    }
}

fn check_base(call: &str, design: &Value) -> Result<f64, Value> {
    let value = &design["name"];
    check(
        call,
        "name",
        design.get("name"),
        value.as_str().is_some_and(|s| !s.trim().is_empty()),
        "a name",
    )?;
    let surface = &design["surfaceMode"];
    check(
        call,
        "surfaceMode",
        Some(surface),
        matches!(
            surface.as_str(),
            Some("front_only" | "back_only" | "both_independent" | "symmetric")
        ),
        "one of front_only, back_only, both_independent, symmetric",
    )?;
    let eval = &design["mfEvalMode"];
    check(
        call,
        "mfEvalMode",
        Some(eval),
        matches!(eval.as_str(), Some("side" | "total")),
        "'side' (a one-sided design scored on its coated side alone) or 'total' (as the whole part)",
    )?;
    number(
        call,
        "substrateThicknessMm",
        design["substrate"].get("thickness"),
        |n| n > 0.0,
        "a thickness in mm above 0",
    )?;
    number(
        call,
        "referenceWavelength",
        design.get("referenceWavelength"),
        |n| n > 0.0,
        WAVELENGTH,
    )
}

fn apply_conditions(
    call: &str,
    design: &mut Value,
    opts: &Map<String, Value>,
) -> Result<(), Value> {
    if let Some(diameter) = opts.get("substrateDiameterMm") {
        check(
            call,
            "substrateDiameterMm",
            Some(diameter),
            diameter.is_null() || diameter.as_f64().is_some_and(|n| n > 0.0),
            "a diameter in mm above 0, or null to unset it",
        )?;
        design["substrate"]["diameterMm"] = diameter.clone();
    }
    apply_stress(call, design, opts)?;
    if let Some(cone) = opts.get("cone") {
        if cone.is_null() {
            remove_field(design, "cone");
        } else {
            let next = checked_cone(call, cone)?;
            let mut fields = design["cone"].as_object().cloned().unwrap_or_default();
            fields.extend(next.clone());
            design["cone"] = Value::Object(fields);
        }
    }
    if let Some(value) = opts.get("temperatureC") {
        check_temperature(call, "temperatureC", value)?;
        if value.is_null() {
            remove_field(design, "temperatureC")
        } else {
            design["temperatureC"] = value.clone();
        }
    }
    Ok(())
}

fn remove_field(design: &mut Value, field: &str) {
    if let Some(fields) = design.as_object_mut() {
        fields.shift_remove(field);
    }
}

fn apply_stress(call: &str, design: &mut Value, opts: &Map<String, Value>) -> Result<(), Value> {
    let mut changes = Map::new();
    for (option, field) in [
        ("stressTemperatureC", "temperatureC"),
        ("depositionTemperatureC", "depositionTemperatureC"),
    ] {
        if let Some(value) = opts.get(option) {
            check_temperature(call, option, value)?;
            changes.insert(field.to_owned(), value.clone());
        }
    }
    if changes.is_empty() {
        return Ok(());
    }
    let mut stress = design["stress"].as_object().cloned().unwrap_or_default();
    stress.extend(changes);
    stress.retain(|_, value| !value.is_null());
    if stress.is_empty() {
        remove_field(design, "stress")
    } else {
        design["stress"] = Value::Object(stress)
    }
    Ok(())
}

fn check_temperature(call: &str, option: &str, value: &Value) -> Result<(), Value> {
    check(
        call,
        option,
        Some(value),
        value.is_null() || value.as_f64().is_some_and(|n| n > -273.15),
        TEMPERATURE,
    )
}

fn checked_cone<'a>(call: &str, cone: &'a Value) -> Result<&'a Map<String, Value>, Value> {
    let parts = [
        "enabled",
        "halfAngleDeg",
        "distribution",
        "gridPoints",
        "userTable",
    ];
    let fields = cone
        .as_object()
        .filter(|fields| fields.keys().all(|key| parts.contains(&key.as_str())));
    check(
        call,
        "cone",
        Some(cone),
        fields.is_some(),
        "an object of any of enabled, halfAngleDeg, distribution, gridPoints, userTable, or null for none",
    )?;
    let fields = fields.ok_or_else(|| error("Expected cone fields"))?;
    for (part, value) in fields {
        let (valid, takes) = cone_part(part, value);
        check(
            call,
            "cone",
            Some(cone),
            valid,
            &format!("an object whose {part} is {takes}"),
        )?;
    }
    Ok(fields)
}

fn cone_part(part: &str, value: &Value) -> (bool, &'static str) {
    match part {
        "enabled" => (value.is_boolean(), "true or false"),
        "halfAngleDeg" => (
            value.as_f64().is_some_and(|n| (0.0..90.0).contains(&n)),
            "a half-angle in degrees from the axis, 0 up to but not including 90",
        ),
        "distribution" => (
            matches!(value.as_str(), Some("uniform" | "lambertian" | "user")),
            "'uniform', 'lambertian' or 'user'",
        ),
        "gridPoints" => (
            value
                .as_f64()
                .is_some_and(|n| (2.0..=200.0).contains(&n) && n.fract() == 0.0),
            "a whole number of angles from 2 to 200",
        ),
        _ => (
            value.as_array().is_some_and(|points| {
                !points.is_empty()
                    && points
                        .iter()
                        .all(|p| p["theta"].is_number() && p["intensity"].is_number())
            }),
            "a list of { theta, intensity }, theta in degrees from the axis",
        ),
    }
}

fn rescale(raw: &mut Value, mut design: Design, old: f64, new: f64) -> Result<(), Value> {
    design.reference_wavelength_nm = Some(old);
    design
        .set_reference_wavelength_nm(new)
        .map_err(|e| error(e.to_string()))?;
    for (side, rescaled) in [
        (Side::Front, &design.front_layers),
        (Side::Back, &design.back_layers),
    ] {
        let mut layers = side.layers(raw).to_vec();
        for (layer, updated) in layers.iter_mut().zip(rescaled) {
            if let Some(nm) = updated.thickness_nm {
                layer["thickness"] = Value::from(nm)
            }
        }
        raw[side.key()] = Value::Array(layers);
    }
    Ok(())
}
