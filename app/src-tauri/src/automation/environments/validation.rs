use serde_json::{Map, Value};
use tf_design::Design;

use super::super::design::bad_value;
use super::super::optics::unknown_material;

pub(super) const OPTIONS: &[&str] = &[
    "name",
    "enabled",
    "incidentMedium",
    "exitMedium",
    "substrate",
    "substrateThicknessMm",
    "thicknessFactors",
    "materialSwaps",
    "cone",
    "mfEvalMode",
    "temperatureC",
];

fn number(value: &Value, check: impl FnOnce(f64) -> bool) -> bool {
    value.as_f64().is_some_and(check)
}

fn material_id(value: &Value) -> bool {
    value.as_str().is_some_and(|id| !id.is_empty())
}

fn check_cone(call: &str, cone: &Value) -> Result<(), Value> {
    let allowed = [
        "enabled",
        "halfAngleDeg",
        "distribution",
        "gridPoints",
        "userTable",
    ];
    let fields = cone
        .as_object()
        .filter(|fields| fields.keys().all(|name| allowed.contains(&name.as_str())))
        .ok_or_else(|| {
            let takes = format!(
                "an object of any of {}, or null to follow environment 1",
                allowed.join(", ")
            );
            bad_value(call, "cone", &takes, cone)
        })?;
    for (part, value) in fields.iter().filter(|(_, value)| !value.is_null()) {
        let (valid, takes) = match part.as_str() {
            "enabled" => (value.is_boolean(), "true or false"),
            "halfAngleDeg" => (
                number(value, |n| (0.0..90.0).contains(&n)),
                "a half-angle in degrees from the axis, 0 up to but not including 90",
            ),
            "distribution" => (
                matches!(value.as_str(), Some("uniform" | "lambertian" | "user")),
                "'uniform', 'lambertian' or 'user'",
            ),
            "gridPoints" => (
                number(value, |n| n.fract() == 0.0 && (2.0..=200.0).contains(&n)),
                "a whole number of angles from 2 to 200",
            ),
            "userTable" => (
                value.as_array().is_some_and(|rows| {
                    !rows.is_empty()
                        && rows
                            .iter()
                            .all(|row| row["theta"].is_number() && row["intensity"].is_number())
                }),
                "a list of { theta, intensity }, theta in degrees from the axis",
            ),
            _ => unreachable!(),
        };
        if !valid {
            return Err(bad_value(
                call,
                "cone",
                &format!("an object whose {part} is {takes}"),
                cone,
            ));
        }
    }
    Ok(())
}

fn require_material(design: &Design, id: &str) -> Result<(), Value> {
    if !id.is_empty() && design.material(id).is_ok() {
        return Ok(());
    }
    let catalogs = design.catalogs.clone().unwrap_or_default();
    Err(unknown_material(id, &catalogs))
}

fn check_material_map(call: &str, key: &str, value: &Value, design: &Design) -> Result<(), Value> {
    let swaps = key == "materialSwaps";
    let what = if swaps {
        "the material id that replaces it"
    } else {
        "a factor above 0"
    };
    let map = value.as_object().filter(|map| map.values().all(|value| {
        value.is_null() || if swaps { material_id(value) } else { number(value, |n| n > 0.0) }
    })).ok_or_else(|| {
        let takes = format!("a map of material id to {what}, or to null to follow environment 1; or null for none");
        bad_value(call, key, &takes, value)
    })?;
    for (id, value) in map.iter().filter(|(_, value)| !value.is_null()) {
        require_material(design, id)?;
        if let Some(to) = value.as_str() {
            require_material(design, to)?;
        }
    }
    Ok(())
}

pub(super) fn check_values(
    call: &str,
    options: &Map<String, Value>,
    design: &Design,
) -> Result<(), Value> {
    for (key, value) in options {
        if value.is_null() && key != "enabled" {
            continue;
        }
        let (valid, takes) = match key.as_str() {
            "name" => (
                value.as_str().is_some_and(|name| !name.trim().is_empty()),
                "a name, or null for none",
            ),
            "enabled" => (value.is_boolean(), "true or false"),
            "incidentMedium" | "exitMedium" | "substrate" => {
                if let Some(id) = value.as_str().filter(|id| !id.is_empty()) {
                    require_material(design, id)?;
                    continue;
                }
                (false, "a material id, or null to follow environment 1")
            }
            "substrateThicknessMm" => (
                number(value, |n| n > 0.0),
                "a thickness in mm above 0, or null to follow environment 1",
            ),
            "temperatureC" => (
                number(value, |n| n > -273.15),
                "a temperature in °C above -273.15, or null to follow environment 1",
            ),
            "mfEvalMode" => (
                matches!(value.as_str(), Some("side" | "total")),
                "'side' (a one-sided design scored on its coated side alone) or 'total' (as the whole part), or null to follow environment 1",
            ),
            "thicknessFactors" | "materialSwaps" => {
                check_material_map(call, key, value, design)?;
                continue;
            }
            "cone" => {
                check_cone(call, value)?;
                continue;
            }
            _ => unreachable!(),
        };
        if !valid {
            return Err(bad_value(call, key, takes, value));
        }
    }
    Ok(())
}
