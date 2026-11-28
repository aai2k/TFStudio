use serde_json::{Map, Value, json};
use tf_design::new_layer_id;

use super::{CallResult, ELLIPSOMETRY, SPECTRA, check, design, error};

const SPECTRUM_FIELDS: &[&str] = &["name", "quantity", "angle", "pol", "wavelength", "values"];
const ANGULAR_FIELDS: &[&str] = &[
    "name",
    "quantity",
    "angle",
    "pol",
    "side",
    "deltaConvention",
    "cosDelta",
    "wavelength",
    "values",
];

pub(super) fn angular(quantity: &str) -> bool {
    matches!(quantity, "PSI" | "DEL")
}

fn number_list(value: Option<&Value>) -> Option<Vec<f64>> {
    let items = value?.as_array()?;
    if items.is_empty() {
        return None;
    }
    items
        .iter()
        .map(|item| item.as_f64().filter(|number| number.is_finite()))
        .collect()
}

fn choice<'a>(
    call: &str,
    fields: &'a Map<String, Value>,
    key: &str,
    default: &'a str,
    allowed: &[&str],
) -> Result<&'a str, Value> {
    let given = fields.get(key);
    let value = given.map_or(Some(default), Value::as_str);
    let takes = match key {
        "quantity" => "'T', 'R' or 'A', or 'PSI' or 'DEL' for Ψ or Δ",
        "pol" if allowed.len() == 1 => "'avg' for Ψ and Δ",
        "pol" => "'avg', 's' or 'p'",
        _ => "'front' or 'back'",
    };
    check(
        call,
        key,
        given,
        value.is_some_and(|value| allowed.contains(&value)),
        takes,
    )?;
    Ok(value.unwrap_or(default))
}

pub(in crate::automation) fn record(call: &str, curve: &Value) -> CallResult {
    let fields = curve.as_object().ok_or_else(|| {
        error(format!(
            "{call}: give a curve as readSpectrumFile gives one"
        ))
    })?;
    let is_angular = fields
        .get("quantity")
        .and_then(Value::as_str)
        .is_some_and(angular);
    let allowed = if is_angular {
        ANGULAR_FIELDS
    } else {
        SPECTRUM_FIELDS
    };
    if let Some(field) = fields
        .keys()
        .find(|field| !allowed.contains(&field.as_str()))
    {
        let family = if is_angular { "Ψ or Δ" } else { "T, R or A" };
        return Err(
            json!({ "code": "unknownOption", "fields": { "call": call, "option": field, "options": allowed },
            "message": format!("{call}: '{field}' is not a field of a curve; a {family} curve has {}", allowed.join(", ")) }),
        );
    }
    let quantity = choice(
        call,
        fields,
        "quantity",
        "T",
        &["T", "R", "A", "PSI", "DEL"],
    )?;
    let supplied_name = fields.get("name");
    check(
        call,
        "name",
        supplied_name,
        supplied_name.is_none_or(Value::is_string),
        "a text",
    )?;
    let name = supplied_name
        .and_then(Value::as_str)
        .unwrap_or("Measured curve");
    let name = if name.is_empty() { "Measured" } else { name };
    let x = number_list(fields.get("wavelength"));
    check(
        call,
        "wavelength",
        fields.get("wavelength"),
        x.as_ref()
            .is_some_and(|points| points.iter().all(|&x| x > 0.0)),
        "a list of wavelengths in nm, each above 0",
    )?;
    let x = x.unwrap_or_default();
    let y = number_list(fields.get("values"));
    check(
        call,
        "values",
        fields.get("values"),
        y.as_ref().is_some_and(|y| y.len() == x.len()),
        &format!("a list of numbers, one per wavelength ({})", x.len()),
    )?;
    let given_angle = fields.get("angle");
    let angle = given_angle.map_or(Some(0.0), Value::as_f64);
    check(
        call,
        "angle",
        given_angle,
        angle.is_some_and(|value| (0.0..90.0).contains(&value)),
        "an angle of incidence in degrees, 0 <= angle < 90",
    )?;
    let pol = choice(
        call,
        fields,
        "pol",
        "avg",
        if is_angular {
            &["avg"]
        } else {
            &["avg", "s", "p"]
        },
    )?;
    let side = choice(call, fields, "side", "front", &["front", "back"])?;
    let delta_convention = fields.get("deltaConvention");
    check(
        call,
        "deltaConvention",
        delta_convention,
        delta_convention.is_none_or(|value| {
            matches!(value.as_str(), Some("azzam" | "reversed"))
                || (value.is_null() && quantity != "DEL")
        }),
        if quantity == "DEL" {
            "'azzam' or 'reversed'"
        } else {
            "'azzam', 'reversed' or null"
        },
    )?;
    check(
        call,
        "cosDelta",
        fields.get("cosDelta"),
        fields.get("cosDelta").is_none_or(Value::is_boolean),
        "true or false",
    )?;

    let mut points: Vec<_> = x.into_iter().zip(y.unwrap_or_default()).collect();
    points.sort_by(|a, b| a.0.total_cmp(&b.0));
    let (x, y): (Vec<_>, Vec<_>) = points.into_iter().unzip();
    let color = match quantity {
        "R" => "#ef5350",
        "A" => "#66bb6a",
        "PSI" => "#4fc3f7",
        "DEL" => "#ff8a65",
        _ => "#2196f3",
    };
    let id = new_layer_id().replacen("l-", "meas-", 1);
    let mut result = json!({ "id": id, "name": name, "quantity": quantity, "source": "import", "x": x, "y": y,
        "color": color, "visible": true, "xUnit": "nm", "yWasPercent": false, "aoi": angle, "pol": pol });
    if is_angular {
        result["side"] = json!(side);
    }
    if quantity == "DEL" {
        result["deltaConvention"] =
            json!(delta_convention.and_then(Value::as_str).unwrap_or("azzam"));
        let cos_delta = fields
            .get_key_value("cosDelta")
            .map(|(key, value)| (key.clone(), value.clone()));
        result
            .as_object_mut()
            .expect("curve record")
            .extend(cos_delta);
    }
    Ok(result)
}

pub(in crate::automation) fn curve_list<'a>(design: &'a Value, key: &str) -> &'a [Value] {
    design[key].as_array().map_or(&[], Vec::as_slice)
}

pub(super) fn held_curve<'a>(
    call: &str,
    design: &'a Value,
    name: &str,
) -> Result<&'a Value, Value> {
    let mut found = curve_list(design, SPECTRA)
        .iter()
        .chain(curve_list(design, ELLIPSOMETRY))
        .filter(|curve| curve["name"].as_str() == Some(name));
    let first = found
        .next()
        .ok_or_else(|| error(format!("{call}: the design holds no curve named '{name}'")))?;
    let count = 1 + found.count();
    if count > 1 {
        return Err(error(format!(
            "{call}: the design holds {count} curves named '{name}'; rename one in Measured Spectra or Measured Ellipsometry, or add it again under another name"
        )));
    }
    Ok(first)
}

pub(super) fn add(args: &[Value]) -> CallResult {
    let call = "addMeasuredCurves";
    let mut result = design(args, call)?.clone();
    let given = args.get(1).unwrap_or(&Value::Null);
    let curves = given
        .as_array()
        .map_or_else(|| std::slice::from_ref(given), Vec::as_slice);
    check(
        call,
        "curves",
        Some(given),
        !curves.is_empty(),
        "a curve or a list of curves",
    )?;
    for curve in curves {
        let record = record(call, curve)?;
        let key = if record["quantity"].as_str().is_some_and(angular) {
            ELLIPSOMETRY
        } else {
            SPECTRA
        };
        if !result[key].is_array() {
            result[key] = json!([]);
        }
        result[key].as_array_mut().expect("curve list").push(record);
    }
    Ok(result)
}

pub(in crate::automation) struct Curve<'a> {
    pub(in crate::automation) name: &'a str,
    pub(in crate::automation) quantity: &'a str,
    pub(in crate::automation) aoi: f64,
    pub(in crate::automation) pol: &'a str,
    pub(in crate::automation) points: Vec<(f64, f64)>,
}

impl<'a> From<&'a Value> for Curve<'a> {
    fn from(curve: &'a Value) -> Self {
        let min = curve["trimMin"].as_f64().unwrap_or(f64::NEG_INFINITY);
        let max = curve["trimMax"].as_f64().unwrap_or(f64::INFINITY);
        let x = curve["x"].as_array().map_or(&[][..], Vec::as_slice);
        let y = curve["y"].as_array().map_or(&[][..], Vec::as_slice);
        let points = x
            .iter()
            .zip(y)
            .filter_map(|(x, y)| {
                let x = x.as_f64()?;
                (x >= min && x <= max).then_some((x, y.as_f64().unwrap_or(f64::NAN)))
            })
            .collect();
        Self {
            name: curve["name"].as_str().unwrap_or("Measured"),
            quantity: curve["quantity"].as_str().unwrap_or("T"),
            aoi: curve["aoi"]
                .as_f64()
                .filter(|angle| (0.0..90.0).contains(angle))
                .unwrap_or(0.0),
            pol: match curve["pol"].as_str() {
                Some("s") => "s",
                Some("p") => "p",
                _ => "avg",
            },
            points,
        }
    }
}
