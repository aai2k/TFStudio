use std::collections::HashSet;
use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::{flag_step_nm, qualifier_results};
use tf_optics::resolve_eval_mode;

use super::{
    BAND_FIELDS, CallResult, INCIDENCE_FIELDS, PRESET_FIELDS, ROW_ID_FIELDS, bad_value,
    environment_entry, environments, error, invalid_common_field, known_row_fields, one_of,
    refusal, resolve_row_environment, row_error, row_id, rows, scored_design,
};

const SET: &str = "setSpecification";
const CHECK: &str = "checkSpecification";
const SPECIFICATION_FIELDS: &[&[&str]] = &[
    ROW_ID_FIELDS,
    &[
        "kind", "label", "cmp", "target", "tol", "lo", "hi", "lambda",
    ],
    BAND_FIELDS,
    INCIDENCE_FIELDS,
    &["channel", "direction", "level", "edgeSide", "flag", "side"],
    PRESET_FIELDS,
    &["source", "detector", "bandPoints", "curveId", "env"],
];
const KINDS: &[&str] = &[
    "T_AT",
    "T_AVG",
    "R_AT",
    "R_AVG",
    "A_AT",
    "A_AVG",
    "MIN_MAX",
    "CENTRAL_LAMBDA",
    "FWHM",
    "EDGE_LAMBDA",
    "INTEGRAL",
    "THICKNESS_BUDGET",
    "LAYER_COUNT",
    "PPEF",
];

pub(super) fn set(raw: &Value, supplied: Option<&Value>) -> CallResult {
    let given = supplied
        .and_then(Value::as_array)
        .ok_or_else(|| error("setSpecification: checks is a list of specification checks"))?;
    let mut ids = HashSet::new();
    let checks = given
        .iter()
        .enumerate()
        .map(|(i, check)| {
            let check = completed(raw, check).map_err(|failure| row_error(failure, SET, i))?;
            if !ids.insert(check["id"].as_str().unwrap_or_default().to_owned()) {
                return Err(row_error(
                    bad_value(SET, "id", "a name no other check has", &check["id"]),
                    SET,
                    i,
                ));
            }
            Ok(check)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mut answer = raw.clone();
    answer["qualifiers"] = json!(checks);
    Ok(answer)
}

fn completed(raw: &Value, given: &Value) -> CallResult {
    let fields = given
        .as_object()
        .ok_or_else(|| error("setSpecification: a check is an object of fields"))?;
    known_row_fields(fields, SPECIFICATION_FIELDS, SET)?;
    let kind = given["kind"]
        .as_str()
        .filter(|kind| KINDS.contains(kind))
        .ok_or_else(|| {
            bad_value(
                SET,
                "kind",
                &format!("one of {}", KINDS.join(", ")),
                &given["kind"],
            )
        })?;
    let mut check = if let Some(id) = fields.get("id") {
        if !id.as_str().is_some_and(|id| !id.is_empty()) {
            return Err(bad_value(SET, "id", "a name, as text", id));
        }
        given.clone()
    } else {
        complete_new(raw, fields, kind)?
    };
    resolve_row_environment(check.as_object_mut().expect("check object"), raw, SET)?;
    Ok(check)
}

fn complete_new(raw: &Value, fields: &Map<String, Value>, kind: &str) -> CallResult {
    let tol = match kind {
        "CENTRAL_LAMBDA" | "EDGE_LAMBDA" => 1.0,
        "FWHM" => 2.0,
        "THICKNESS_BUDGET" => 10.0,
        "LAYER_COUNT" => 0.0,
        "PPEF" => 0.05,
        _ => 0.01,
    };
    let mut check = json!({"id": row_id(), "enabled": true, "cmp": "ge", "channel": "T", "direction": "max",
        "level": 0.5, "lambdaStart": 400, "lambdaEnd": 700, "lambda": 550, "aoi": 0, "pol": "avg",
        "target": 0.99, "tol": tol, "lo": 0.95, "hi": 1.0, "presetKey": "", "presetLabel": "",
        "source": {"id": "D65"}, "detector": {"id": "photopic"}, "curveId": null, "label": ""});
    check
        .as_object_mut()
        .expect("check object")
        .extend(fields.clone());
    if check["tol"].is_null() {
        check["tol"] = json!(tol);
    }
    if matches!(kind, "THICKNESS_BUDGET" | "LAYER_COUNT") && !fields.contains_key("side") {
        check["side"] = json!(match raw["surfaceMode"].as_str() {
            Some("back_only") => "back",
            Some("both_independent") => "both",
            _ => "front",
        });
    }
    if kind == "INTEGRAL" {
        apply_preset(&mut check, fields)?;
    }
    for (field, value) in check.as_object().expect("check object") {
        if let Some(takes) = invalid_field(field, value, &check, raw) {
            return Err(bad_value(SET, field, takes, value));
        }
    }
    if banded(kind) && check["lambdaStart"].as_f64() > check["lambdaEnd"].as_f64() {
        return Err(
            json!({"code": "bandOrder", "message": "setSpecification: lambdaEnd is below lambdaStart",
            "fields": {"call": SET, "start": check["lambdaStart"], "end": check["lambdaEnd"]}}),
        );
    }
    Ok(check)
}

fn banded(kind: &str) -> bool {
    !matches!(
        kind,
        "T_AT" | "R_AT" | "A_AT" | "THICKNESS_BUDGET" | "LAYER_COUNT" | "PPEF"
    )
}

fn apply_preset(check: &mut Value, fields: &Map<String, Value>) -> Result<(), Value> {
    let Some(key) = check["presetKey"].as_str().filter(|key| !key.is_empty()) else {
        return Ok(());
    };
    let (source, detector, start, end) = match key {
        "Tvis" | "Rvis" | "Avis" => ("D65", "photopic", 380, 780),
        "Tsol" | "Rsol" | "Asol" => ("AM1.5G", "flat", 300, 2500),
        "TUV" | "RUV" => ("E", "flat", 300, 380),
        "TNIR" | "RNIR" => ("E", "flat", 780, 2500),
        _ => {
            return Err(bad_value(
                SET,
                "presetKey",
                "'' for none, or one of Tvis, Rvis, Avis, Tsol, Rsol, Asol, TUV, RUV, TNIR, RNIR",
                &check["presetKey"],
            ));
        }
    };
    let preset = [
        ("channel", json!(&key[..1])),
        ("presetLabel", json!(key)),
        ("source", json!({"id": source})),
        ("detector", json!({"id": detector})),
        ("lambdaStart", json!(start)),
        ("lambdaEnd", json!(end)),
    ];
    for (field, value) in &preset {
        if let Some(given) = fields.get(*field).filter(|given| *given != value) {
            return Err(bad_value(
                SET,
                field,
                &format!("{value}, as preset {key} sets it, or left out"),
                given,
            ));
        }
    }
    for (field, value) in preset {
        check[field] = value;
    }
    Ok(())
}

fn weighting(value: &Value, source: bool) -> bool {
    match value["id"].as_str() {
        Some("custom") => value["table"]
            .as_array()
            .is_some_and(|rows| !rows.is_empty()),
        Some("blackbody") => source && value["T"].as_f64().is_some_and(|v| v > 0.0),
        Some("photopic" | "flat") => !source,
        Some("D65" | "D50" | "A" | "AM1.5G" | "E") => source,
        _ => false,
    }
}

fn legal_step(check: &Value, value: &Value) -> bool {
    let Some(flag) = value.as_f64() else {
        return value.is_null();
    };
    let band = one_of(&check["kind"], &["INTEGRAL", "T_AVG", "R_AVG", "A_AVG"]);
    if matches!(flag, 0.0 | 1.0) {
        return band;
    }
    let has_step = match check["kind"].as_str() {
        Some("FWHM" | "EDGE_LAMBDA") => true,
        Some("CENTRAL_LAMBDA" | "MIN_MAX") => {
            (check["direction"] == "min") == (check["channel"] == "R")
        }
        _ => band,
    };
    has_step && flag_step_nm(Some(flag)).is_some()
}

fn invalid_field(name: &str, value: &Value, check: &Value, raw: &Value) -> Option<&'static str> {
    match name {
        "label" | "presetLabel" if !value.is_string() => Some("text"),
        "presetKey" if !value.is_null() && !value.is_string() => Some("text"),
        "cmp" if !one_of(value, &["ge", "le", "eq", "between"]) => {
            Some("'ge', 'le', 'eq' or 'between'")
        }
        "target" | "tol" | "lo" | "hi" if !value.is_number() => {
            Some("a number in the check's unit")
        }
        "hi" if check["cmp"] == "between" && value.as_f64() < check["lo"].as_f64() => {
            Some("a number in the check's unit no lower than lo")
        }
        "lambda" | "lambdaStart" | "lambdaEnd" if value.as_f64().is_none_or(|v| v <= 0.0) => {
            Some("a wavelength in nm above 0")
        }
        "channel" if !one_of(value, &["T", "R", "A"]) => Some("'T', 'R' or 'A'"),
        "direction" if !one_of(value, &["max", "min"]) => Some("'max' or 'min'"),
        "level" if value.as_f64().is_none_or(|v| !(0.0..=1.0).contains(&v)) => {
            Some("a fraction, 0 to 1")
        }
        "edgeSide" if !value.is_null() && !one_of(value, &["left", "right"]) => {
            Some("'left' or 'right'")
        }
        "bandPoints"
            if !value.is_null() && value.as_f64().is_none_or(|v| v < 2.0 || v.fract() != 0.0) =>
        {
            Some("a whole number of 2 or more, or null for the default")
        }
        "source" if !weighting(value, true) => {
            Some("a source with a known id and its required data")
        }
        "detector" if !weighting(value, false) => {
            Some("a detector with a known id and its required data")
        }
        "side" if !one_of(value, &["front", "back", "both"]) => Some("'front', 'back' or 'both'"),
        "curveId"
            if check["kind"] == "PPEF"
                && !rows(raw, "measuredCurves")
                    .iter()
                    .any(|curve| curve.get("id") == Some(value)) =>
        {
            Some("the id of one of the design's measured curves")
        }
        "curveId" if !value.is_null() && !value.is_string() => Some("text or null"),
        "flag" if !legal_step(check, value) => {
            Some("null for the default or a Step allowed for this check")
        }
        _ => invalid_common_field(name, value),
    }
}

fn margin(check: &Value, result: &Value) -> Option<f64> {
    let value = result["value"].as_f64()?;
    let slack = match result["unit"].as_str() {
        Some("%") => 0.000005,
        Some("nm") => 0.005,
        Some("dB") => 0.0005,
        _ => 0.0,
    };
    let target = || check["target"].as_f64();
    Some(match check["cmp"].as_str()? {
        "ge" => value - (target()? - slack),
        "le" => (target()? + slack) - value,
        "eq" => {
            check["tol"].as_f64().unwrap_or_default().max(0.0) + slack - (target()? - value).abs()
        }
        "between" => {
            (value - (check["lo"].as_f64()? - slack)).min((check["hi"].as_f64()? + slack) - value)
        }
        _ => return None,
    })
}

fn row_view(check: &Value, result: &Value, index: usize) -> Value {
    let unit = if result["unit"] == "%" {
        "fraction"
    } else {
        result["unit"].as_str().unwrap_or_default()
    };
    let threshold = ["cmp", "target", "tol", "lo", "hi"]
        .into_iter()
        .filter_map(|name| {
            check
                .get(name)
                .map(|value| (name.to_owned(), value.clone()))
        })
        .collect::<Map<_, _>>();
    json!({"index": index, "label": check.get("label").filter(|value| !value.is_null()).cloned().unwrap_or_else(|| json!("")),
        "kind": check["kind"], "enabled": check["enabled"] == true, "value": result["value"], "unit": unit,
        "passed": result["pass"], "margin": margin(check,result), "threshold": threshold, "reason": result["summaryKey"]})
}

fn add_verdict(answer: &mut Value, pass: impl Iterator<Item = bool>) {
    let (passing, total) = pass.fold((0, 0), |(passing, total), pass| {
        (passing + usize::from(pass), total + 1)
    });
    answer["passed"] = json!(total > 0 && passing == total);
    answer["passing"] = json!(passing);
    answer["total"] = json!(total);
}

fn check_on(design: &Design, checks: &[Value]) -> CallResult {
    let results =
        qualifier_results(design, checks, false).map_err(|failure| error(failure.to_string()))?;
    let views = checks
        .iter()
        .zip(results)
        .enumerate()
        .map(|(i, (check, result))| row_view(check, &result, i))
        .collect::<Vec<_>>();
    let mut answer = json!({"mode": resolve_eval_mode(design).name(), "rows": views});
    add_verdict(
        &mut answer,
        views.iter().filter_map(|row| row["passed"].as_bool()),
    );
    Ok(answer)
}

pub(super) fn check(raw: &Value, catalogs: &Arc<Catalogs>) -> CallResult {
    check_with(raw, catalogs, Ok)
}

pub(super) fn check_with(
    raw: &Value,
    catalogs: &Arc<Catalogs>,
    mut transform: impl FnMut(Design) -> Result<Design, Value>,
) -> CallResult {
    let checks = rows(raw, "qualifiers");
    if checks.is_empty() {
        return Err(refusal(
            "noSpecification",
            CHECK,
            "the design has no specification; set one with setSpecification",
        ));
    }
    let envs = environments::entries(raw);
    let base = environments::materialize(raw, &envs[0], CHECK, catalogs)?;
    let design = scored_design(&base, catalogs)?;
    if envs.len() <= 1 {
        return check_on(&transform(design)?, checks);
    }
    let (views, envs) = check_environments(raw, checks, catalogs, |resolved| {
        transform(scored_design(resolved, catalogs)?)
    })?;
    let mut answer = json!({"mode": resolve_eval_mode(&design).name(), "environments": envs});
    add_verdict(
        &mut answer,
        views.iter().filter_map(|row| row["passed"].as_bool()),
    );
    answer["rows"] = json!(views);
    Ok(answer)
}

fn check_environments(
    raw: &Value,
    checks: &[Value],
    catalogs: &Arc<Catalogs>,
    mut design_of: impl FnMut(&Value) -> Result<Design, Value>,
) -> Result<(Vec<Value>, Vec<Value>), Value> {
    let envs = environments::entries(raw);
    let mut active = envs
        .iter()
        .enumerate()
        .filter(|(_, env)| environments::is_enabled(env))
        .collect::<Vec<_>>();
    if active.is_empty() {
        active.push((0, &envs[0]));
    }
    let mut per_check = vec![Vec::new(); checks.len()];
    let mut verdicts = Vec::with_capacity(active.len());
    for (i, env) in active {
        let selected = checks
            .iter()
            .enumerate()
            .filter(|(_, check)| {
                check["enabled"] == true
                    && (check["env"].is_null()
                        || (check["env"] == env["id"] && environments::is_enabled(env)))
            })
            .collect::<Vec<_>>();
        let mut verdict = environment_entry(i + 1, env);
        let results = if selected.is_empty() {
            Vec::new()
        } else {
            let resolved = environments::materialize(raw, env, CHECK, catalogs)?;
            let design = design_of(&resolved)?;
            let subset = selected
                .iter()
                .map(|(_, check)| (*check).clone())
                .collect::<Vec<_>>();
            qualifier_results(&design, &subset, false)
                .map_err(|failure| error(failure.to_string()))?
        };
        add_verdict(
            &mut verdict,
            results.iter().filter_map(|row| row["pass"].as_bool()),
        );
        verdicts.push(verdict);
        for ((index, _), result) in selected.into_iter().zip(results) {
            per_check[index].push((i + 1, &env["id"], result));
        }
    }
    let views = checks.iter().zip(per_check).enumerate().map(|(i, (check, results))| {
        let first = results.first().map(|(_, _, result)| result.clone());
        let mut result = first.unwrap_or_else(|| json!({"unit": "", "summaryKey": if check["enabled"] == true {"environmentOff"} else {"disabled"}}));
        if !results.is_empty() { result["pass"] = json!(results.iter().all(|(_, _, result)| result["pass"] == true)); }
        let mut view = row_view(check, &result, i);
        view["env"] = check["env"].clone();
        view["values"] = json!(results.iter().map(|(number, id, single)| json!({"number": number, "id": id,
            "value": single["value"], "passed": single["pass"], "margin": margin(check,single)})).collect::<Vec<_>>());
        view
    }).collect();
    Ok((views, verdicts))
}
