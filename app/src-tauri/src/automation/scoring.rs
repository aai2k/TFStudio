//! Merit, specification and thickness sensitivity for the automation server.

mod merit;
mod sensitivity;
mod specification;

pub(crate) use merit::{evaluate_groups, grouped_merits};

use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::{Design, new_design_id};
use tf_materials::Catalogs;

use super::{CallResult, environments, error, parse_design};

const ROW_ID_FIELDS: &[&str] = &["id", "enabled"];
const BAND_FIELDS: &[&str] = &["lambdaStart", "lambdaEnd"];
const INCIDENCE_FIELDS: &[&str] = &["aoi", "pol"];
const PRESET_FIELDS: &[&str] = &["presetKey", "presetLabel"];

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let raw = args
        .first()
        .filter(|value| value.is_object())
        .ok_or_else(|| error(format!("{name}: a design is required")))?;
    match name {
        "setMerit" => merit::set(raw, args.get(1)),
        "merit" => merit::read(raw, catalogs),
        "setSpecification" => specification::set(raw, args.get(1)),
        "checkSpecification" => specification::check(raw, catalogs),
        "layerSensitivity" => sensitivity::read(raw, args.get(1), catalogs),
        _ => Err(error(format!("Unknown scoring call '{name}'"))),
    }
}

pub(super) fn check_with(
    raw: &Value,
    catalogs: &Arc<Catalogs>,
    transform: impl FnMut(Design) -> Result<Design, Value>,
) -> CallResult {
    specification::check_with(raw, catalogs, transform)
}

fn scored_design(raw: &Value, catalogs: &Arc<Catalogs>) -> Result<Design, Value> {
    let design = parse_design(raw, catalogs)?;
    let unresolved = design.unresolved_materials();
    if !unresolved.is_empty() {
        return Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            unresolved.join(", ")
        )));
    }
    Ok(design)
}

fn refusal(code: &str, call: &str, message: &str) -> Value {
    json!({"code": code, "message": format!("{call}: {message}"), "fields": {"call": call}})
}

fn bad_value(call: &str, field: &str, takes: &str, value: &Value) -> Value {
    json!({
        "code": "badValue", "fields": {"call": call, "option": field, "takes": takes, "value": value},
        "message": format!("{call}: {field} is {takes}, not {value}"),
    })
}

fn row_error(mut error: Value, call: &str, index: usize) -> Value {
    if error["fields"].is_object() {
        error["fields"]["row"] = json!(index);
    }
    let entry = if call == "setMerit" { "row" } else { "check" };
    if let Some(message) = error["message"]
        .as_str()
        .and_then(|message| message.strip_prefix(call))
    {
        error["message"] = json!(format!("{call}: {entry} {index}{message}"));
    }
    error
}

fn unknown_option(call: &str, name: &str, allowed: &[&str]) -> Value {
    json!({
        "code": "unknownOption", "fields": {"call": call, "option": name, "options": allowed},
        "message": format!("{call}: unknown option '{name}'; the options are {}", allowed.join(", ")),
    })
}

fn known_fields(row: &Map<String, Value>, allowed: &[&str], call: &str) -> Result<(), Value> {
    match row.keys().find(|name| !allowed.contains(&name.as_str())) {
        Some(name) => Err(unknown_option(call, name, allowed)),
        None => Ok(()),
    }
}

fn known_row_fields(
    row: &Map<String, Value>,
    allowed: &[&[&str]],
    call: &str,
) -> Result<(), Value> {
    let unknown = row.keys().find(|name| {
        let name = name.as_str();
        !allowed.iter().any(|fields| fields.contains(&name))
    });
    if let Some(name) = unknown {
        return Err(unknown_option(call, name, &allowed.concat()));
    }
    Ok(())
}

fn one_of(value: &Value, allowed: &[&str]) -> bool {
    value.as_str().is_some_and(|text| allowed.contains(&text))
}

fn invalid_common_field(name: &str, value: &Value) -> Option<&'static str> {
    match name {
        "enabled" if !value.is_boolean() => Some("true or false"),
        "aoi" if value.as_f64().is_none_or(|v| !(0.0..90.0).contains(&v)) => {
            Some("an angle of incidence in degrees, 0 <= aoi < 90")
        }
        "pol" if !one_of(value, &["avg", "s", "p"]) => Some("'avg', 's' or 'p'"),
        _ => None,
    }
}

fn rows<'a>(raw: &'a Value, key: &str) -> &'a [Value] {
    raw[key].as_array().map(Vec::as_slice).unwrap_or_default()
}

fn row_id() -> Value {
    json!(new_design_id().replacen("design-", "row-", 1))
}

fn resolve_row_environment(
    row: &mut Map<String, Value>,
    raw: &Value,
    call: &str,
) -> Result<(), Value> {
    let Some(env) = row.remove("env").filter(|env| !env.is_null()) else {
        return Ok(());
    };
    let entries = environments::entries(raw);
    if entries.len() <= 1 {
        let mut failure = refusal(
            "oneEnvironment",
            call,
            "the design has one environment, so the row takes no env; add another environment first",
        );
        failure["fields"]["option"] = json!("env");
        return Err(failure);
    }
    let (_, chosen) =
        environments::select(entries, &env, call, "environment").map_err(|mut failure| {
            if let Some(message) = failure["message"].as_str() {
                failure["message"] = json!(message.replacen(": environment is ", ": env is ", 1));
            }
            failure
        })?;
    row.insert("env".into(), chosen["id"].clone());
    Ok(())
}

fn environment_entry(number: usize, env: &Value) -> Value {
    json!({"number": number, "id": env["id"], "name": env["name"]})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design() -> Value {
        json!({"id": "AR", "name": "AR", "future": {"keep": true}, "incidentMedium": "Air",
            "exitMedium": "Air", "substrate": {"material": "BK7", "thickness": 1}, "surfaceMode": "front_only",
            "frontLayers": [{"id": "ar", "material": "MgF2", "thickness": 100}], "backLayers": []})
    }

    #[test]
    fn merit_reads_a_band_and_probes_the_recipe_thickness() {
        let catalogs = Arc::new(Catalogs::default());
        let design = call(
            "setMerit",
            &[design(), json!([{"type": "RAV", "target": 0}])],
            &catalogs,
        )
        .unwrap();
        assert_eq!(design["future"], json!({"keep": true}));
        assert_eq!(design["meritOperands"][0]["flag"], 0);
        let view = call("merit", std::slice::from_ref(&design), &catalogs).unwrap();
        assert_eq!(view["environments"][0]["id"], "base");
        let total = view["total"].as_f64().unwrap();
        assert!((view["rows"][0]["value"].as_f64().unwrap() - total).abs() < 1e-12);
        assert!((total - 0.01461374906067845).abs() < 1e-9);
        let ranked = call(
            "layerSensitivity",
            &[design, json!({"deltaNm": 2})],
            &catalogs,
        )
        .unwrap();
        assert_eq!(ranked["rows"][0]["deltaNm"], 2.0);
        assert_eq!(ranked["rows"][0]["sensitivity"], 100.0);
        assert!(
            (ranked["rows"][0]["deltaMF"].as_f64().unwrap() - 0.00015729477915588704).abs() < 1e-9
        );
    }

    #[test]
    fn specification_keeps_stored_fields_and_ignores_checks_of_an_off_environment() {
        let catalogs = Arc::new(Catalogs::default());
        let mut raw = design();
        raw["environments"] = json!([{"id": "base"}, {"id": "off", "enabled": false}]);
        let checks = json!([{"kind": "LAYER_COUNT", "cmp": "eq", "target": 1},
            {"id": "prior", "kind": "T_AT", "enabled": true, "env": 2}]);
        let design = call("setSpecification", &[raw, checks], &catalogs).unwrap();
        assert_eq!(design["qualifiers"][0]["side"], "front");
        assert_eq!(
            design["qualifiers"][1],
            json!({"id": "prior", "kind": "T_AT", "enabled": true, "env": "off"})
        );
        let view = call("checkSpecification", &[design], &catalogs).unwrap();
        assert_eq!(view["total"], 1);
        assert_eq!(view["passed"], true);
        assert_eq!(view["rows"][0]["margin"], 0.0);
        assert_eq!(view["rows"][1]["reason"], "environmentOff");
    }

    #[test]
    fn scoring_refusals_keep_the_code_and_row_for_clients() {
        let catalogs = Arc::new(Catalogs::default());
        let design = design();
        let err = call(
            "setMerit",
            &[design.clone(), json!([{"type": "TAV", "weight": -1}])],
            &catalogs,
        )
        .unwrap_err();
        assert_eq!(err["code"], "badValue");
        assert_eq!(err["fields"]["row"], 0);
        assert_eq!(err["fields"]["option"], "weight");
        for (name, code) in [
            ("layerSensitivity", "noMerit"),
            ("checkSpecification", "noSpecification"),
        ] {
            let err = call(name, std::slice::from_ref(&design), &catalogs).unwrap_err();
            assert_eq!(err["code"], code);
        }
    }
}
pub(super) fn merit_group_rows(source_rows: &[Value], envs: &[Value]) -> Vec<Vec<usize>> {
    let assignments = merit::row_environments(source_rows);
    envs.iter()
        .map(|env| merit::indices(&assignments, env))
        .collect()
}
