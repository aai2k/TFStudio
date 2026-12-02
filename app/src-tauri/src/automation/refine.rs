use super::{CallResult, environments, error, parse_design, scoring};
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tf_design::{Design, mirror_layers};
use tf_materials::Catalogs;
use tf_merit::{Kind, Operand};
use tf_refine::{
    EnvironmentGroup, Hooks, MethodRecord, Progress, RunEnd, RunMethod, RunOutcome, RunSettings,
    run_refinement, run_refinement_in_environments,
};

const SETTING_NAMES: &[&str] = &[
    "method",
    "maxIter",
    "nRestarts",
    "perturbPct",
    "seed",
    "threads",
];

#[cfg(test)]
mod environment_tests;

pub(super) fn hooks(args: &[Value]) -> CallResult {
    Ok(if args.first().and_then(Value::as_str) == Some("refine") {
        json!([
            "signal",
            "onStart",
            "onProgress",
            "onMethodStart",
            "onRecord"
        ])
    } else {
        json!([])
    })
}

fn settings(value: Option<&Value>) -> Result<RunSettings, Value> {
    let Some(options) = value.and_then(Value::as_object) else {
        return Err(error("Refinement settings: settings is an object"));
    };
    if let Some(name) = options
        .keys()
        .find(|key| !SETTING_NAMES.contains(&key.as_str()))
    {
        return Err(json!({
            "message": format!("Refinement settings: unknown setting '{name}'"),
            "code": "unknownOption",
            "fields": {"call": "Refinement settings", "option": name, "options": SETTING_NAMES},
        }));
    }
    let mut settings = RunSettings::new(methods(options.get("method").unwrap_or(&Value::Null))?);
    let counts = [
        ("maxIter", "a whole number of 1 or more", usize::MAX as f64),
        (
            "nRestarts",
            "a whole number of 1 or more",
            usize::MAX as f64,
        ),
        ("threads", "a whole number of 1 or more", f64::from(u32::MAX)),
        (
            "seed",
            "a whole number from 1 to 2^32 - 1",
            f64::from(u32::MAX),
        ),
    ];
    for (name, takes, max) in counts {
        if let Some(value) = options.get(name).filter(|value| !value.is_null()) {
            let number = value
                .as_f64()
                .filter(|n| n.fract() == 0.0 && *n >= 1.0 && *n <= max)
                .ok_or_else(|| bad_setting(name, takes, value))?;
            match name {
                "maxIter" => settings.max_iterations = Some(number as usize),
                "nRestarts" => settings.restarts = number as usize,
                "seed" => settings.seed = Some(number as u32),
                "threads" => settings.threads = Some(number as usize),
                _ => unreachable!("known count setting"),
            }
        }
    }
    if let Some(value) = options.get("perturbPct").filter(|value| !value.is_null()) {
        settings.perturb_percent = value
            .as_f64()
            .filter(|&number| number >= 0.0)
            .ok_or_else(|| bad_setting("perturbPct", "a number of 0 or more", value))?;
    }
    settings
        .check()
        .map_err(|failure| error(failure.to_string()))?;
    Ok(settings)
}

fn methods(method: &Value) -> Result<Vec<RunMethod>, Value> {
    let named = |id: &Value| {
        id.as_str()
            .and_then(RunMethod::from_name)
            .ok_or_else(|| error(format!("Refinement settings: unknown method {id}")))
    };
    match method {
        Value::String(id) if id == "all" => Ok(RunMethod::ALL.to_vec()),
        Value::String(_) => Ok(vec![named(method)?]),
        Value::Array(ids) if !ids.is_empty() => ids.iter().map(named).collect(),
        _ => Err(error(
            "Refinement settings: method is a method id or a non-empty list of ids",
        )),
    }
}

fn bad_setting(name: &str, takes: &str, value: &Value) -> Value {
    json!({
        "message": format!("Refinement settings: {name} is {takes}"),
        "code": "badValue",
        "fields": {"call": "Refinement settings", "option": name, "takes": takes, "value": value},
    })
}

struct Reporter<'a, F> {
    stop: &'a AtomicBool,
    send: F,
    several_methods: bool,
    history: Vec<Value>,
    best: Option<(f64, f64)>,
}

impl<F: FnMut(&str, Value)> Reporter<'_, F> {
    fn patch(&mut self, patch: Value) {
        (self.send)("onProgress", json!([patch]));
    }
}

impl<F: FnMut(&str, Value)> Hooks for Reporter<'_, F> {
    fn cancelled(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }

    fn started(&mut self, seed: Option<u32>) {
        (self.send)("onStart", json!([{"seed": seed}]));
        self.patch(json!({"restartIdx": 0, "mfHistory": []}));
    }

    fn method_started(&mut self, method: RunMethod, index: usize) {
        (self.send)("onMethodStart", json!([method.name(), index]));
        if self.several_methods {
            self.patch(json!({"restartIdx": index + 1}));
        }
    }

    fn start_values(&mut self, merit: f64, optical_merit: f64) {
        if merit.is_finite() {
            self.best = Some((merit, optical_merit));
        }
        self.patch(json!({
            "mfInitial": merit, "mf": merit, "mfBest": merit,
            "omfInitial": optical_merit, "omf": optical_merit, "omfBest": optical_merit,
        }));
    }

    fn progress_interval(&self) -> Option<Duration> {
        Some(Duration::from_millis(250))
    }

    fn progress(&mut self, progress: &Progress<'_>) {
        let iteration = progress.iteration;
        let merit = progress.merit;
        let optical = progress.optical_merit;
        let best = progress.best_merit;
        let trend = if self.several_methods { best } else { merit };
        if trend.is_finite() {
            let sample = json!({"iter": iteration, "mf": trend});
            match self.history.last_mut() {
                Some(previous) if previous["iter"] == iteration => *previous = sample,
                _ => self.history.push(sample),
            }
        }
        let front = &progress.design.front_layers;
        let back = &progress.design.back_layers;
        let mut patch = json!({
            "iter": iteration, "mf": merit, "mfBest": best,
            "omf": optical, "mfHistory": self.history,
            "design": {"frontLayers": front, "backLayers": back},
        });
        if merit.is_finite() && merit == best && self.best.is_none_or(|(mf, _)| merit <= mf) {
            self.best = Some((merit, optical));
            patch["best"] = json!({"frontLayers": front, "backLayers": back, "mf": best,
                                   "omf": optical, "iter": iteration});
        }
        patch["omfBest"] = json!(self.best.map(|(_, omf)| omf));
        if progress.restarts_done > 0 && !self.several_methods {
            patch["restartIdx"] = json!(progress.restarts_done);
        }
        self.patch(patch);
    }

    fn record(&mut self, record: &MethodRecord) {
        let back_only = record.design.surface_mode() == "back_only";
        let history: Vec<Value> = record
            .history
            .iter()
            .filter(|(_, merit)| merit.is_finite())
            .map(|(iteration, merit)| json!({"iter": iteration, "mf": merit}))
            .collect();
        let mut row = json!({
            "method": record.method.name(), "iter": record.iterations,
            "mf": record.merit, "omf": record.optical_merit,
            "frontLayers": record.design.front_layers, "backLayers": record.design.back_layers,
            "layerSide": if back_only { "backLayers" } else { "frontLayers" }, "mfHistory": history,
        });
        if let Some(restarts) = record.restarts {
            row["restarts"] = json!(restarts);
            row["mfHistory"] = json!(self.history);
        }
        if let Some(seed) = record.seed {
            row["seed"] = json!(seed);
        }
        (self.send)("onRecord", json!([row]));
    }
}

fn groups(
    raw: &Value,
    base: &Design,
    source_rows: &[Value],
    rows: &[Operand],
    hooks: &dyn Hooks,
) -> Result<Vec<EnvironmentGroup>, Value> {
    let catalogs = base
        .catalogs
        .clone()
        .unwrap_or_else(|| Arc::new(Catalogs::new()));
    let envs = environments::entries(raw);
    let assigned = scoring::merit_group_rows(source_rows, envs);
    let mut groups = Vec::new();
    for (env, selected) in envs.iter().zip(assigned) {
        if hooks.cancelled() {
            break;
        }
        if !environments::is_enabled(env)
            || !selected.iter().any(|&index| {
                rows.get(index)
                    .is_some_and(|row| row.enabled && !matches!(row.kind, Kind::Blank | Kind::Dmfs))
            })
        {
            continue;
        }
        groups.push(environment_group(raw, env, base, selected, "refine", &catalogs)?);
    }
    Ok(groups)
}

pub(super) fn environment_group(
    raw: &Value,
    env: &Value,
    recipe: &Design,
    rows: Vec<usize>,
    call: &str,
    catalogs: &Arc<Catalogs>,
) -> Result<EnvironmentGroup, Value> {
    let (front, back) = match recipe.surface_mode() {
        "back_only" => (&[][..], recipe.back_layers.as_slice()),
        "both_independent" => (recipe.front_layers.as_slice(), recipe.back_layers.as_slice()),
        _ => (recipe.front_layers.as_slice(), &[][..]),
    };
    let materialized = environments::materialize(raw, env, call, catalogs)?;
    let design = parse_design(&materialized, catalogs)?;
    let factors = environments::layer_thickness_factors(raw, env, recipe, front.iter().chain(back))
        .into_iter()
        .map(|factor| factor.unwrap_or(1.0))
        .collect();
    Ok(EnvironmentGroup {
        design,
        rows,
        factors,
        base: env["id"] == "base",
    })
}

pub(crate) fn run_recipe_refinement(
    raw: &Value,
    design: &Design,
    source_rows: &[Value],
    settings: &RunSettings,
    hooks: &mut dyn Hooks,
) -> Result<RunOutcome, Value> {
    let rows: Vec<_> = source_rows.iter().map(Operand::from_value).collect();
    let outcome = if environments::entries(raw).len() > 1 {
        let groups = groups(raw, design, source_rows, &rows, hooks)?;
        run_refinement_in_environments(design, &rows, groups, settings, hooks)
    } else {
        run_refinement(design, &rows, settings, hooks)
    };
    outcome.map_err(|failure| error(failure.to_string()))
}

pub(super) fn run(
    args: &[Value],
    catalogs: &Arc<Catalogs>,
    stop: &AtomicBool,
    emit: impl FnMut(&str, Value),
) -> CallResult {
    let raw = args
        .first()
        .ok_or_else(|| error("refine: a design is required"))?;
    let design = parse_design(raw, catalogs)?;
    let missing = design.unresolved_materials();
    if !missing.is_empty() {
        return Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )));
    }
    let has_merit = raw["meritOperands"]
        .as_array()
        .is_some_and(|rows| rows.iter().any(|row| row["enabled"] != false));
    if !has_merit {
        return Err(json!({
            "message": "refine: the design has no merit function; set one with setMerit",
            "code": "noMerit", "fields": {"call": "refine"},
        }));
    }
    let settings = settings(args.get(1))?;
    let rows = raw["meritOperands"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let mut reporter = Reporter {
        stop,
        send: emit,
        several_methods: settings.methods.len() > 1,
        history: Vec::new(),
        best: None,
    };
    let mut outcome = run_recipe_refinement(raw, &design, rows, &settings, &mut reporter)?;
    if outcome.completed && reporter.several_methods {
        reporter.patch(json!({
            "iter": outcome.iterations, "mf": outcome.merit, "mfBest": outcome.merit,
            "omf": outcome.optical_merit, "omfBest": outcome.optical_merit,
            "mfHistory": reporter.history,
        }));
    }
    let front = outcome.design.as_ref().map(|best| &best.front_layers);
    let back = outcome.design.as_ref().map(|best| &best.back_layers);
    let mut result = json!({
        "completed": outcome.completed, "stopReason": outcome.end.name(),
        "mf": outcome.merit, "omf": outcome.optical_merit, "mfInitial": outcome.initial_merit,
        "omfInitial": outcome.initial_optical_merit, "iter": outcome.iterations,
        "seed": outcome.seed, "frontLayers": front, "backLayers": back,
    });
    if let RunEnd::InvalidRow(message) = outcome.end {
        result["message"] = json!(message);
    }
    let mut answer = raw.clone();
    if outcome.completed
        && let Some(best) = &mut outcome.design
    {
        best.ensure_layer_ids();
        if best.surface_mode() == "symmetric" {
            best.back_layers = mirror_layers(&best.front_layers);
        }
        answer["frontLayers"] = json!(best.front_layers);
        answer["backLayers"] = json!(best.back_layers);
    }
    Ok(json!({"result": result, "design": answer}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_legacy_settings_select_ordered_methods_and_stochastic_restarts() {
        let plan = settings(Some(&json!({
            "method": ["cg", "dls-multi"], "nRestarts": 4, "perturbPct": 15, "seed": 5, "threads": 1,
        }))).unwrap();
        assert_eq!(
            plan.methods
                .iter()
                .map(|method| method.name())
                .collect::<Vec<_>>(),
            ["cg", "dls-multi"]
        );
        assert_eq!(plan.restarts, 4);
        assert_eq!(plan.perturb_percent, 15.0);
        assert_eq!(plan.seed, Some(5));
        assert_eq!(
            settings(Some(&json!({"method": "all"}))).unwrap().methods,
            RunMethod::ALL
        );
        for method in [json!("all"), json!(["cg", "dls"])] {
            let capped = settings(Some(&json!({"method": method, "maxIter": 2}))).unwrap();
            assert_eq!(capped.max_iterations, Some(2));
        }
    }

    #[test]
    fn a_seeded_method_emits_legacy_hook_arguments_and_repeats_its_answer() {
        let catalogs = Arc::new(Catalogs::new());
        let stop = AtomicBool::new(false);
        let args = [
            json!({
                "substrate": {"material": "BK7"},
                "frontLayers": [
                    {"id": "h", "material": "TiO2", "thickness": 70},
                    {"id": "l", "material": "SiO2", "thickness": 90},
                ],
                "meritOperands": [{"enabled": true, "type": "RAV", "lambdaStart": 450, "lambdaEnd": 650,
                                   "aoi": 0, "pol": "avg", "target": 0, "weight": 1}],
            }),
            json!({"method": "sa", "seed": 43, "maxIter": 4}),
        ];
        let mut sent = Vec::new();
        let first = run(&args, &catalogs, &stop, |name, args| {
            sent.push((name.to_string(), args))
        })
        .unwrap();
        let second = run(&args, &catalogs, &stop, |_, _| {}).unwrap();
        assert_eq!(first, second);
        assert_eq!(
            sent.first().unwrap(),
            &("onStart".to_string(), json!([{"seed": 43}]))
        );
        assert!(
            sent.iter()
                .any(|(name, args)| name == "onMethodStart" && *args == json!(["sa", 0]))
        );
        let record = sent.iter().find(|(name, _)| name == "onRecord").unwrap();
        assert_eq!(record.1[0]["method"], "sa");
        assert_eq!(record.1[0]["seed"], 43);
        assert_eq!(first["result"]["completed"], true);
        assert_eq!(first["result"]["seed"], 43);
    }
}
