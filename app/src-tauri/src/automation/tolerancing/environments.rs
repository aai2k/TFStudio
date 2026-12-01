use super::super::environments::{
    entries, is_enabled, layer_thickness_factors, materialize, select,
};
use super::{error, parse_design};
use serde_json::Value;
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_montecarlo::{BASE_ENVIRONMENT, Environment, Environments, Request, Seen};
use tf_optics::{EvalMode, resolve_eval_mode};

pub(super) fn prepare(
    call: &str,
    raw: &Value,
    request: &Request,
    requested: Option<&Value>,
    catalogs: &Arc<Catalogs>,
) -> Result<Option<Environments>, Value> {
    let all = entries(raw);
    let design = &request.design;
    let active = active_environments(all);
    let spreads = spread_indices(call, all, requested, &active)?;
    let judges = qualifier_judges(&request.options.qualifiers, all, &active);
    let checks_scored = |index| judges.iter().any(|rows| rows.contains(&index));
    let needed = all.iter().enumerate().skip(1)
        .filter(|(index, _)| !request.options.samples_only || checks_scored(*index))
        .map(|(_, environment)| environment);
    require_resolved(design, needed)?;
    let yield_only = call == "estimateYield";
    let require_layers_in = |index, mode| {
        let scored = if yield_only {
            checks_scored(index)
        } else {
            spreads.contains(&index)
        };
        if scored && !request.options.samples_only {
            require_layers(call, design, mode, index + 1)?;
        }
        Ok::<(), Value>(())
    };
    let base_mode = resolve_eval_mode(design);
    if all.len() == 1 {
        require_layers_in(0, base_mode)?;
        return Ok(None);
    }
    let mut spread_environments = Vec::new();
    let mut judged_environments = Vec::new();
    for (index, environment) in all.iter().enumerate() {
        let spread = spreads.contains(&index);
        let judged = active.contains(&index);
        if !(spread || judged) {
            continue;
        }
        let used = spread || checks_scored(index);
        let seen = (used && index != 0)
            .then(|| design_seen_in(call, raw, design, environment, catalogs))
            .transpose()?;
        let mode = seen
            .as_ref()
            .map_or(base_mode, |seen| resolve_eval_mode(&seen.design));
        require_layers_in(index, mode)?;
        let made = Arc::new(Environment {
            id: environment_id(environment),
            number: index + 1,
            name: environment["name"].as_str().map(str::to_string),
            eval_mode: mode,
            seen,
        });
        if spread {
            spread_environments.push(made.clone());
        }
        if judged {
            judged_environments.push(made);
        }
    }
    Ok(Some(Environments {
        spreads: spread_environments,
        judged: judged_environments,
        qualifier_environments: judges
            .into_iter()
            .map(|rows| {
                rows.into_iter()
                    .map(|index| environment_id(&all[index]))
                    .collect()
            })
            .collect(),
    }))
}

fn active_environments(all: &[Value]) -> Vec<usize> {
    let mut active: Vec<usize> = all
        .iter()
        .enumerate()
        .filter_map(|(index, environment)| is_enabled(environment).then_some(index))
        .collect();
    if active.is_empty() {
        active.push(0);
    }
    active
}

fn spread_indices(
    call: &str,
    all: &[Value],
    requested: Option<&Value>,
    active: &[usize],
) -> Result<Vec<usize>, Value> {
    Ok(match requested {
        None => vec![0],
        Some(env) if env == "all" => active.to_vec(),
        Some(env) => vec![select(all, env, call, "env")?.0 - 1],
    })
}

fn qualifier_judges(qualifiers: &[Value], all: &[Value], active: &[usize]) -> Vec<Vec<usize>> {
    qualifiers
        .iter()
        .map(|row| {
            active
                .iter()
                .copied()
                .filter(|&index| {
                    row["enabled"] == true
                        && (row["env"].is_null()
                            || (row["env"] == all[index]["id"] && is_enabled(&all[index])))
                })
                .collect()
        })
        .collect()
}

pub(super) fn design_seen_in(
    call: &str,
    raw: &Value,
    design: &Design,
    environment: &Value,
    catalogs: &Arc<Catalogs>,
) -> Result<Seen, Value> {
    let variant = materialize(raw, environment, call, catalogs)?;
    Ok(Seen {
        design: parse_design(&variant, catalogs)?,
        front_factors: layer_thickness_factors(raw, environment, design, &design.front_layers),
        back_factors: layer_thickness_factors(raw, environment, design, &design.back_layers),
    })
}

fn environment_id(environment: &Value) -> String {
    environment["id"]
        .as_str()
        .unwrap_or(BASE_ENVIRONMENT)
        .to_string()
}

fn require_layers(call: &str, design: &Design, mode: EvalMode, number: usize) -> Result<(), Value> {
    let front = !design.front_layers.is_empty();
    let back = !design.back_layers.is_empty();
    let has_layers = match mode {
        EvalMode::Front => front,
        EvalMode::Back => back,
        EvalMode::Total => front || back,
    };
    if has_layers {
        return Ok(());
    }
    let suffix = if number > 1 {
        format!(" in environment {number}")
    } else {
        String::new()
    };
    Err(error(format!(
        "{call}: the design has no layers to perturb on the side it is scored on{suffix}"
    )))
}

fn require_resolved<'a>(design: &Design, environments: impl IntoIterator<Item = &'a Value>) -> Result<(), Value> {
    let mut missing = design.unresolved_materials();
    for environment in environments {
        let ids = [
            &environment["incidentMedium"],
            &environment["exitMedium"],
            &environment["substrate"]["material"],
        ];
        let swaps = environment["materialSwaps"]
            .as_object()
            .into_iter()
            .flat_map(|map| map.values());
        for id in ids.into_iter().chain(swaps).filter_map(Value::as_str) {
            if !id.is_empty()
                && !missing.iter().any(|missing| missing == id)
                && design.material(id).is_err()
            {
                missing.push(id.to_string());
            }
        }
    }
    if missing.is_empty() {
        Ok(())
    } else {
        Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )))
    }
}
