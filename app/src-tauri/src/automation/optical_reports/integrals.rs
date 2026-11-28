use super::{
    CallResult, Design, Options, bad_value, error, json, range_notices, require_resolved,
    unknown_option,
};
use serde_json::Value;
use std::collections::HashSet;
use tf_color::SOLAR_RANGE_NM;
use tf_merit::{Weighting, integral_value};
use tf_optics::cone::spectrum_in_cone;

const PRESETS: [(&str, &str, &str, [f64; 2]); 10] = [
    ("Tvis", "D65", "photopic", [380.0, 780.0]),
    ("Rvis", "D65", "photopic", [380.0, 780.0]),
    ("Avis", "D65", "photopic", [380.0, 780.0]),
    ("Tsol", "AM1.5G", "flat", [300.0, SOLAR_RANGE_NM[1]]),
    ("Rsol", "AM1.5G", "flat", [300.0, SOLAR_RANGE_NM[1]]),
    ("Asol", "AM1.5G", "flat", [300.0, SOLAR_RANGE_NM[1]]),
    ("TUV", "E", "flat", [300.0, 380.0]),
    ("RUV", "E", "flat", [300.0, 380.0]),
    ("TNIR", "E", "flat", [780.0, 2500.0]),
    ("RNIR", "E", "flat", [780.0, 2500.0]),
];

struct Row<'a> {
    key: &'a str,
    quantity: &'a str,
    weighting: Weighting,
    band: [f64; 2],
}

pub(super) fn integrals(design: &Design, raw: &Value) -> CallResult {
    let options = Options::new(
        "integrals",
        raw,
        &[
            "start", "end", "step", "angle", "pol", "custom", "side", "env",
        ],
    )?;
    let band = options.band("start", "end", [300.0, 2500.0])?;
    let step = options.step()?;
    let grid = options.grid(band, step, 1)?;
    let angle = options.angle()?;
    let pol = options.pol()?;
    let rows = definitions(&options)?;
    let mode = options.view_side(design)?;
    require_resolved(design)?;
    let spectrum =
        spectrum_in_cone(design, &grid, angle, mode).map_err(|err| error(err.to_string()))?;
    let curve = super::polarized(&spectrum, pol);
    let rows: Vec<_> = rows.into_iter().map(|row| {
        let values = match row.quantity {
            "T" => &curve.transmittance,
            "R" => &curve.reflectance,
            _ => &curve.absorptance,
        };
        let result = integral_value(&grid, values, &row.weighting, Some(row.band));
        let number = super::wire_number;
        json!({"key": row.key, "quantity": row.quantity, "value": number(result.value),
            "min": number(result.min), "minAt": number(result.lambda_at_min), "max": number(result.max), "maxAt": number(result.lambda_at_max),
            "band": result.band_nm.map(number), "covered": result.covered, "spectrumSpan": result.span_nm.map(number)})
    }).collect();
    Ok(
        json!({ "mode": mode.name(), "start": band[0], "end": band[1], "step": step, "angle": angle,
        "pol": pol, "rows": rows, "outOfRange": range_notices(design, band, mode.name())? }),
    )
}

fn definitions<'a>(options: &Options<'a>) -> Result<Vec<Row<'a>>, Value> {
    let mut rows: Vec<_> = PRESETS
        .iter()
        .map(|&(key, source, detector, band)| Row {
            key,
            quantity: &key[..1],
            band,
            weighting: Weighting::of(Some(&json!({"id": source})), Some(&json!({"id": detector}))),
        })
        .collect();
    let Some(custom) = options.raw.get("custom") else {
        return Ok(rows);
    };
    let custom = custom.as_array().ok_or_else(|| {
        options.bad(
            "custom",
            "a list of rows, each { key, quantity, source, detector, band }",
        )
    })?;
    let mut keys: HashSet<_> = PRESETS.iter().map(|row| row.0).collect();
    for (i, row) in custom.iter().enumerate() {
        let row = custom_row(i, row, &keys)?;
        keys.insert(row.key);
        rows.push(row);
    }
    Ok(rows)
}

fn custom_row<'a>(index: usize, row: &'a Value, keys: &HashSet<&str>) -> Result<Row<'a>, Value> {
    const FIELDS: [&str; 5] = ["key", "quantity", "source", "detector", "band"];
    let bad = |field: &str, takes| {
        bad_value(
            "integrals",
            &format!("custom[{index}].{field}"),
            takes,
            row.get(field),
        )
    };
    let fields = row.as_object().ok_or_else(|| {
        bad_value(
            "integrals",
            &format!("custom[{index}]"),
            "a row { key, quantity, source, detector, band }",
            Some(row),
        )
    })?;
    if let Some(key) = fields.keys().find(|key| !FIELDS.contains(&key.as_str())) {
        return Err(unknown_option(
            "integrals",
            &format!("custom[{index}].{key}"),
            &FIELDS,
        ));
    }
    let key = row
        .get("key")
        .and_then(Value::as_str)
        .filter(|key| !key.is_empty() && !keys.contains(key))
        .ok_or_else(|| bad("key", "a unique, nonempty name as text"))?;
    let quantity = match row.get("quantity") {
        None => "T",
        Some(given) => given
            .as_str()
            .filter(|value| matches!(*value, "T" | "R" | "A"))
            .ok_or_else(|| bad("quantity", "'T', 'R' or 'A'"))?,
    };
    let band = match row.get("band") {
        None => [380.0, 780.0],
        Some(given) => numeric_pair(given)
            .filter(|[low, high]| low < high)
            .ok_or_else(|| bad("band", "[start, end] in nm, start < end"))?,
    };
    let source = spec(
        row,
        "source",
        &["D65", "D50", "A", "AM1.5G", "E", "blackbody", "custom"],
        "D65",
    )
    .ok_or_else(|| bad("source", "a supported source specification"))?;
    let detector = spec(row, "detector", &["photopic", "flat", "custom"], "photopic")
        .ok_or_else(|| bad("detector", "a supported detector specification"))?;
    Ok(Row {
        key,
        quantity,
        band,
        weighting: Weighting::of(Some(&source), Some(&detector)),
    })
}

fn numeric_pair(value: &Value) -> Option<[f64; 2]> {
    let [a, b] = value.as_array()?.as_slice() else {
        return None;
    };
    Some([a.as_f64()?, b.as_f64()?])
}

fn spec(row: &Value, field: &str, allowed: &[&str], default: &str) -> Option<Value> {
    let Some(raw) = row.get(field) else {
        return Some(json!({"id": default}));
    };
    let fields = raw.as_object()?;
    let id = fields
        .get("id")?
        .as_str()
        .filter(|id| allowed.contains(id))?;
    match id {
        "blackbody" if fields.keys().all(|key| matches!(key.as_str(), "id" | "T")) => {
            let temperature = fields
                .get("T")
                .map_or(Some(5778.0), Value::as_f64)
                .filter(|t| *t > 0.0)?;
            Some(json!({"id": id, "T": temperature}))
        }
        "custom" if fields.len() == 2 => {
            let rows = fields.get("table")?.as_array()?;
            let wavelengths = rows.iter().map(numeric_pair).collect::<Option<Vec<_>>>()?;
            let [first, rest @ ..] = wavelengths.as_slice() else {
                return None;
            };
            rest.iter()
                .any(|pair| pair[0] != first[0])
                .then(|| raw.clone())
        }
        "blackbody" | "custom" => None,
        _ => (fields.len() == 1).then(|| raw.clone()),
    }
}
