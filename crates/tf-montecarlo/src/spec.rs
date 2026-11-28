//! A trial's verdict on the design's specification.
//!
//! A check is judged on the design the trial makes in each environment it is judged in, and
//! passes when it passes in every one of them. Its value is the one of the environment that fails
//! it, or else of the first environment it is judged in. A design without environments is judged
//! on the trial itself.

use crate::request::Environment;
use crate::trial::{Context, Draws};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::sync::Arc;
use tf_design::Design;
use tf_merit::qualifier_results;

/// What a trial adds to the specification's counts, and its record's `spec`.
#[derive(Clone, Debug)]
pub struct Verdict {
    /// Whether any check was evaluated, so the trial counts in the yield.
    pub counted: bool,
    /// Whether every check that was evaluated passed.
    pub pass: bool,
    /// The indices of the checks that failed.
    pub failed: Vec<usize>,
    /// Each judged environment's own verdict, in the order of the run's list: none where it judges
    /// no check. None on a design without environments.
    pub environments: Option<Vec<Option<bool>>>,
    pub spec: Value,
}

// A check of an environment that is off, or that the design no longer has: it is judged nowhere
// and counts in no verdict.
fn nowhere() -> Value {
    json!({ "value": null, "pass": null, "deviation": null, "unit": "", "summaryKey": "environmentOff" })
}

fn disabled() -> Value {
    json!({ "value": null, "pass": null, "deviation": null, "unit": "", "summaryKey": "disabled", "environments": [] })
}

fn check(design: &Design, qualifiers: &[Value]) -> Option<Vec<Value>> {
    qualifier_results(design, qualifiers, false).ok()
}

fn is_enabled(qualifier: &Value) -> bool {
    qualifier
        .get("enabled")
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

// The environments check `index` is judged in, of the run's judged list, in its order.
fn judged_for<'a>(
    context: &Context,
    index: usize,
    judged: &'a [Arc<Environment>],
) -> Vec<&'a Arc<Environment>> {
    let ids = context
        .request
        .environments
        .as_ref()
        .and_then(|e| e.qualifier_environments.get(index));
    judged
        .iter()
        .filter(|env| ids.is_some_and(|ids| ids.contains(&env.id)))
        .collect()
}

// Each check of the specification on the trial in every environment of the run's judged list, one
// result for each check in order; each carries `environments`, one `{ number, id, name, result }`
// for each environment it is judged in.
fn environment_results(
    context: &Context,
    draws: &Draws,
    judged: &[Arc<Environment>],
) -> Option<Vec<Value>> {
    let qualifiers = &context.request.options.qualifiers;
    let wanted: HashSet<&str> = qualifiers
        .iter()
        .enumerate()
        .filter(|(_, q)| is_enabled(q))
        .flat_map(|(index, _)| judged_for(context, index, judged))
        .map(|env| env.id.as_str())
        .collect();
    let mut answers: Vec<(&str, Vec<Value>)> = Vec::new();
    for env in judged {
        if wanted.contains(env.id.as_str()) {
            answers.push((
                env.id.as_str(),
                check(&context.trial_design(draws, Some(env)), qualifiers)?,
            ));
        }
    }
    let answer = |id: &str, index: usize| -> Value {
        answers
            .iter()
            .find(|(i, _)| *i == id)
            .and_then(|(_, list)| list.get(index))
            .cloned()
            .unwrap_or(Value::Null)
    };
    Some(
        qualifiers
            .iter()
            .enumerate()
            .map(|(index, qualifier)| {
                if !is_enabled(qualifier) {
                    return disabled();
                }
                let environments: Vec<Value> = judged_for(context, index, judged)
                    .into_iter()
                    .map(|env| json!({ "number": env.number, "id": env.id, "name": env.name, "result": answer(&env.id, index) }))
                    .collect();
                let Some(first) = environments.first() else {
                    let mut result = nowhere();
                    result["environments"] = json!(environments);
                    return result;
                };
                let mut result = first["result"].clone();
                let every = environments.iter().all(|e| e["result"]["pass"] == Value::Bool(true));
                result["pass"] = Value::Bool(every);
                result["environments"] = json!(environments);
                result
            })
            .collect(),
    )
}

// What explains why check `result` fails: a check of every environment carries the value of the
// first environment it is judged in, which can pass while a later one fails it. Then the result
// in the first environment that fails it with that environment's number and name; otherwise the
// result itself.
fn failure_of(result: &Value) -> (Value, Option<Value>) {
    let failed = (result["pass"] == Value::Bool(false))
        .then(|| result["environments"].as_array())
        .flatten()
        .and_then(|list| {
            list.iter()
                .enumerate()
                .find(|(_, e)| e["result"]["pass"] == Value::Bool(false))
        });
    match failed {
        Some((position, entry)) if position > 0 => (
            entry["result"].clone(),
            Some(json!({ "number": entry["number"], "name": entry["name"] })),
        ),
        _ => (result.clone(), None),
    }
}

// How many checks were evaluated, how many of them passed and whether all did.
fn aggregate(results: &[Value]) -> (usize, usize, bool) {
    let (mut passing, mut total) = (0, 0);
    for result in results {
        if result["pass"].is_null() {
            continue;
        }
        total += 1;
        if result["pass"] == Value::Bool(true) {
            passing += 1;
        }
    }
    (passing, total, total > 0 && passing == total)
}

// The label of check `index`: its own label, else its kind, else its number.
fn label_of(qualifier: &Value, index: usize) -> String {
    ["label", "kind"]
        .iter()
        .filter_map(|key| qualifier.get(key).and_then(Value::as_str))
        .find(|text| !text.is_empty())
        .map_or_else(|| format!("#{}", index + 1), str::to_string)
}

// The trial's verdict on each check as its record keeps it. A check that fails records the value
// of the environment that fails it, with that environment.
fn format_record(
    qualifiers: &[Value],
    results: &[Value],
    passing: usize,
    total: usize,
    all_pass: bool,
) -> Value {
    let rows: Vec<Value> = results
        .iter()
        .enumerate()
        .map(|(index, result)| {
            let (said, environment) = failure_of(result);
            let mut record = json!({
                "label": label_of(&qualifiers[index], index),
                "pass": result["pass"],
                "value": said["value"],
                "unit": said["unit"],
            });
            if let Some(environment) = environment {
                record["env"] = environment;
            }
            record
        })
        .collect();
    json!({ "allPass": all_pass, "passing": passing, "total": total, "results": rows })
}

fn environment_verdicts(judged: &[Arc<Environment>], results: &[Value]) -> Vec<Option<bool>> {
    judged
        .iter()
        .map(|env| {
            let here: Vec<&Value> = results
                .iter()
                .filter_map(|r| r["environments"].as_array())
                .flatten()
                .filter(|entry| entry["id"] == env.id.as_str())
                .collect();
            (!here.is_empty()).then(|| {
                here.iter()
                    .all(|entry| entry["result"]["pass"] == Value::Bool(true))
            })
        })
        .collect()
}

/// The verdict of the trial `draws` on the specification: none when the run checks none, or the
/// trial's checks cannot be evaluated, which leaves the trial out of the counts.
pub fn judge(context: &Context, draws: &Draws) -> Option<Verdict> {
    let options = &context.request.options;
    if !(options.evaluate_spec && !options.qualifiers.is_empty()) {
        return None;
    }
    let judged = context
        .request
        .environments
        .as_ref()
        .map(|e| e.judged.as_slice());
    let results = match judged {
        None => check(&context.trial_design(draws, None), &options.qualifiers)?,
        Some(judged) => environment_results(context, draws, judged)?,
    };
    let (passing, total, all_pass) = aggregate(&results);
    Some(Verdict {
        counted: total > 0,
        pass: all_pass,
        failed: results
            .iter()
            .enumerate()
            .filter(|(_, r)| r["pass"] == Value::Bool(false))
            .map(|(i, _)| i)
            .collect(),
        environments: judged.map(|judged| environment_verdicts(judged, &results)),
        spec: format_record(&options.qualifiers, &results, passing, total, all_pass),
    })
}
