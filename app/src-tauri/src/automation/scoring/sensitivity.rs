use std::sync::Arc;

use serde_json::{Value, json};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::Operand;

use super::{
    CallResult, bad_value, environments, error, known_fields, merit, refusal, rows, scored_design,
};

const CALL: &str = "layerSensitivity";
const OPTIONS: &[&str] = &["mode", "deltaNm", "relPct", "includeLocked", "env"];

fn checked_options(supplied: Option<&Value>) -> CallResult {
    let mut options =
        json!({"mode": "absolute", "deltaNm": 1.0, "relPct": 1.0, "includeLocked": false});
    if let Some(given) = supplied.filter(|value| !value.is_null()) {
        let given = given.as_object().ok_or_else(|| error("layerSensitivity: the options are an object of mode, deltaNm, relPct, includeLocked, env"))?;
        known_fields(given, OPTIONS, CALL)?;
        options
            .as_object_mut()
            .expect("options object")
            .extend(given.clone());
    }
    if !matches!(options["mode"].as_str(), Some("absolute" | "relative")) {
        return Err(bad_value(
            CALL,
            "mode",
            "'absolute' or 'relative'",
            &options["mode"],
        ));
    }
    for (field, takes) in [
        ("deltaNm", "a thickness change in nm above 0"),
        ("relPct", "a change in % above 0"),
    ] {
        if options[field].as_f64().is_none_or(|number| number <= 0.0) {
            return Err(bad_value(CALL, field, takes, &options[field]));
        }
    }
    if !options["includeLocked"].is_boolean() {
        return Err(bad_value(
            CALL,
            "includeLocked",
            "true or false",
            &options["includeLocked"],
        ));
    }
    options["absDeltaNm"] = options["deltaNm"].clone();
    Ok(options)
}

fn factors(raw: &Value, design: &Design, environment: &Value) -> Vec<f64> {
    let (front, back) = match design.surface_mode() {
        "back_only" => (&[][..], design.back_layers.as_slice()),
        "both_independent" => (
            design.front_layers.as_slice(),
            design.back_layers.as_slice(),
        ),
        _ => (design.front_layers.as_slice(), &[][..]),
    };
    environments::layer_thickness_factors(raw, environment, design, front.iter().chain(back))
        .into_iter()
        .map(|factor| factor.unwrap_or(1.0))
        .collect()
}

pub(super) fn read(raw: &Value, options: Option<&Value>, catalogs: &Arc<Catalogs>) -> CallResult {
    let options = checked_options(options)?;
    let all = options["env"] == "all";
    let envs = environments::entries(raw);
    let selected = if let Some(env) = options.get("env").filter(|_| !all) {
        environments::select(envs, env, CALL, "env")?.1
    } else {
        &envs[0]
    };
    let design = scored_design(raw, catalogs)?;
    let source_rows = rows(raw, "meritOperands");
    if source_rows.is_empty() {
        return Err(refusal(
            "noMerit",
            CALL,
            "the design has no merit function; set one with setMerit",
        ));
    }
    let mut payload = json!({"design": raw, "options": options});
    if envs.len() > 1 {
        let operands = Operand::rows_of(&design);
        let row_envs = merit::row_environments(source_rows);
        let mut scored = Vec::new();
        for env in envs {
            let indices = merit::indices(&row_envs, env);
            if all {
                if !environments::is_enabled(env)
                    || !indices
                        .iter()
                        .any(|&index| merit::optical(&operands[index]))
                {
                    continue;
                }
            } else if env != selected {
                continue;
            }
            let resolved = environments::materialize(raw, env, CALL, catalogs)?;
            scored.push(json!({"design": resolved.as_ref(), "rows": indices, "factors": factors(raw, &design, env)}));
        }
        payload["environments"] = json!(scored);
    }
    crate::analysis::evaluate(CALL, payload, Some(Arc::clone(catalogs))).map_err(error)
}
