use super::{CallResult, error, history::History, options, parse_design, pool};
use crate::automation::environments;
use crate::{
    deep_run::{self, DeepRunRequest},
    gradual_run::{self, GradualRunRequest},
    structural_run::{self, StructuralRunRequest},
    synthesis_run::{self, NeedleRunRequest, Sink, SynthesisEvent},
};
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc::{SyncSender, sync_channel},
};
use std::time::Instant;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_synth::{DeepMethod, ar_seed_candidates};

enum Request {
    Needle(NeedleRunRequest),
    Gradual(GradualRunRequest),
    Structural(StructuralRunRequest),
    Deep(DeepRunRequest, DeepMethod),
}

impl Request {
    fn check(&self) -> Result<(), Value> {
        match self {
            Self::Needle(request) => request.settings().map(|_| ()),
            Self::Gradual(request) => request.settings().map(|_| ()),
            Self::Structural(request) => request.settings().map(|_| ()),
            Self::Deep(request, _) => request.settings().map(|_| ()),
        }
        .map_err(|err| error(err.to_string()))
    }
}

fn validate_numbers(method: &str, settings: &Value) -> Result<(), Value> {
    for key in ["maxLayers", "maxGeCycles", "maxIter", "refineIter"] {
        let minimum = if key == "refineIter" && method == "structural" {
            0
        } else {
            1
        };
        if settings
            .get(key)
            .is_some_and(|value| super::whole(value, minimum, u32::MAX as usize).is_none())
        {
            return Err(error(format!(
                "synthesize: {key} must be a whole number of {minimum} or more"
            )));
        }
    }
    for key in [
        "targetMF",
        "T0",
        "jitterPct",
        "deepMaxMin",
        "consolidateTol",
    ] {
        if settings
            .get(key)
            .is_some_and(|value| value.as_f64().is_none_or(|number| number < 0.0))
        {
            return Err(error(format!(
                "synthesize: {key} must be a number of 0 or more"
            )));
        }
    }
    for key in ["dMin", "deltaNm", "addMaxNm"] {
        let zero_allowed = method == "deep" && key == "dMin";
        if settings.get(key).is_some_and(|value| {
            value
                .as_f64()
                .is_none_or(|number| number < 0.0 || (number == 0.0 && !zero_allowed))
        }) {
            return Err(error(format!(
                "synthesize: {key} must be a valid thickness in nm"
            )));
        }
    }
    if settings
        .get("kinds")
        .is_some_and(|value| value.as_array().is_none_or(Vec::is_empty))
    {
        return Err(error(
            "synthesize: kinds must be a nonempty list of mutations",
        ));
    }
    Ok(())
}

fn decode<T: DeserializeOwned>(value: Value) -> Result<T, Value> {
    serde_json::from_value(value).map_err(|err| error(format!("synthesize: {err}")))
}

fn random_seed() -> u32 {
    let elapsed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    (elapsed.as_nanos() as u32).max(1)
}

struct Bounds {
    min_nm: f64,
    max_nm: f64,
}

impl Bounds {
    fn for_design(raw: &Value, design: &Design, rows: &[Value], pool: &[String]) -> Self {
        let mut bounds = Self {
            min_nm: 0.0,
            max_nm: f64::INFINITY,
        };
        let envs = environments::entries(raw);
        if envs.len() <= 1 {
            bounds.include(rows.iter(), 1.0, 1.0);
            return bounds;
        }
        let materials = pool
            .iter()
            .cloned()
            .chain(
                design
                    .front_layers
                    .iter()
                    .chain(&design.back_layers)
                    .filter_map(|layer| layer.material.clone()),
            )
            .collect::<Vec<_>>();
        for env in envs.iter().filter(|env| environments::is_enabled(env)) {
            let factors = environments::project_materials(raw, env, design, &materials);
            let (min_factor, max_factor) = factors
                .iter()
                .fold((1.0_f64, 1.0_f64), |(min, max), (_, factor)| {
                    (min.min(*factor), max.max(*factor))
                });
            let own_rows = rows
                .iter()
                .filter(|row| row["env"].is_null() || row["env"] == env["id"]);
            bounds.include(own_rows, min_factor, max_factor);
        }
        bounds
    }

    fn include<'a>(
        &mut self,
        rows: impl Iterator<Item = &'a Value>,
        min_factor: f64,
        max_factor: f64,
    ) {
        for row in rows.filter(|row| row["enabled"] != false) {
            if let Some(target) = row["target"].as_f64() {
                match row["type"].as_str() {
                    Some("MNT") => self.min_nm = self.min_nm.max(target / min_factor),
                    Some("MXT") => self.max_nm = self.max_nm.min(target / max_factor),
                    _ => {}
                }
            }
        }
    }

    fn floor(&self, given: &Value, default_nm: f64) -> f64 {
        match given.get("dMin") {
            None if self.min_nm > 0.0 => self.min_nm,
            value => value.and_then(Value::as_f64).unwrap_or(default_nm),
        }
    }

    fn constrained(&self, given: &Value, default_nm: f64) -> (Value, Value) {
        let min_nm = self.floor(given, default_nm).max(self.min_nm);
        (json!(min_nm), json!(self.max_nm.max(min_nm + 1.0)))
    }
}

fn seed_requests(
    design: &Design,
    pool: &[String],
    method: &str,
    max_layers: usize,
) -> Result<Value, Value> {
    let candidates =
        ar_seed_candidates(design, pool, max_layers).map_err(|err| error(err.to_string()))?;
    Ok(Value::Array(
        candidates
            .into_iter()
            .map(|seed| {
                if method == "structural" {
                    let layers = if design.surface_mode() == "back_only" {
                        seed.back_layers
                    } else {
                        seed.front_layers
                    };
                    json!({ "name": seed.name, "layers": layers })
                } else {
                    json!({
                        "name": seed.name,
                        "frontLayers": seed.front_layers, "backLayers": seed.back_layers,
                    })
                }
            })
            .collect(),
    ))
}

fn request<'a>(
    method: &str,
    raw: &Value,
    design: &Design,
    pool: Vec<String>,
    given: &'a Value,
) -> Result<(Request, History<'a>), Value> {
    let rows = raw["meritOperands"]
        .as_array()
        .filter(|rows| rows.iter().any(|row| row["enabled"] != false))
        .ok_or_else(|| {
            error("synthesize: the design has no merit function; set one with setMerit")
        })?;
    let unresolved = design.unresolved_materials();
    if !unresolved.is_empty() {
        return Err(error(format!(
            "Unresolved materials: {}",
            unresolved.join(", ")
        )));
    }
    let known: &[&str] = match method {
        "needle" => &[
            "maxLayers",
            "targetMF",
            "deltaNm",
            "dMin",
            "refineIter",
            "innerEngine",
            "candidateSearch",
            "sensitivity",
            "threads",
            "smartSeed",
            "history",
        ],
        "ge" => &[
            "maxLayers",
            "maxGeCycles",
            "targetMF",
            "dMin",
            "refineIter",
            "innerEngine",
            "candidateSearch",
            "sensitivity",
            "threads",
            "smartSeed",
            "seedMode",
            "consolidate",
            "consolidateTol",
            "deepSearch",
            "history",
        ],
        "structural" => &[
            "maxIter",
            "targetMF",
            "T0",
            "jitterPct",
            "refineIter",
            "dMin",
            "addMaxNm",
            "maxLayers",
            "kinds",
            "deepSearch",
            "deepMaxMin",
            "seed",
            "innerEngine",
            "smartSeed",
            "threads",
            "history",
        ],
        "deep" => &["dMin", "maxLayers", "seed", "threads", "method"],
        _ => {
            return Err(error(
                "synthesize: method must be 'needle', 'ge', 'structural' or 'deep'",
            ));
        }
    };
    if given.get("pool").is_some() {
        return Err(error(
            "synthesize: give the pool as `pool`, a list of material ids",
        ));
    }
    options("synthesize settings", Some(given), known)?;
    let history = History::read(method, &given["history"])?;
    let mut settings = given.clone();
    if method != "deep"
        && let Some(fields) = settings.as_object_mut()
    {
        fields.retain(|_, value| !value.is_null());
    }
    let settings = &settings;
    validate_numbers(method, settings)?;
    let preserve_bulk = match settings.get("seedMode") {
        None => method == "ge",
        Some(value) if value == "preserve-bulk" => true,
        Some(value) if value == "refine" => false,
        _ => {
            return Err(error(
                "synthesize: seedMode must be 'preserve-bulk' or 'refine'",
            ));
        }
    };
    let smart_seed = match settings.get("smartSeed") {
        None => method == "ge",
        Some(value) => value
            .as_bool()
            .ok_or_else(|| error("synthesize: smartSeed must be true or false"))?,
    };
    let get = |name: &str, default: Value| settings.get(name).cloned().unwrap_or(default);
    let count = |name: &str, default| {
        settings[name]
            .as_f64()
            .map_or(default, |number| number as u32)
    };
    let thread_count = get("threads", json!(1));
    let threads = super::whole(&thread_count, 1, u32::MAX as usize)
        .ok_or_else(|| error("synthesize: threads must be a positive whole number"))?;
    let seed = match settings.get("seed").filter(|v| !v.is_null()) {
        Some(value) => super::whole(value, 1, u32::MAX as usize)
            .ok_or_else(|| error("synthesize: seed must be a positive 32-bit whole number"))?
            as u32,
        None => random_seed(),
    };
    let max_layers = count(
        "maxLayers",
        match method {
            "needle" => 60,
            "ge" => 50,
            "structural" => 80,
            _ => 40,
        },
    );
    let seeds = if smart_seed && !preserve_bulk {
        seed_requests(design, &pool, method, max_layers as usize)?
    } else {
        json!([])
    };
    let mut native = json!({
        "design": raw, "operands": rows, "pool": pool,
        "maxLayers": max_layers,
        "targetMerit": get("targetMF", json!(0.0005)),
        "refineIterations": count("refineIter", if method == "ge" { 30 } else { 60 }),
        "innerMethod": get("innerEngine", if method == "needle" { json!("trust-region") } else { json!("cg") }),
        "candidateSearch": get("candidateSearch", json!("balanced")),
        "sensitivity": get("sensitivity", json!("off")),
        "batchSize": threads, "seeds": seeds, "meritBefore": history.best_merit,
    });
    let bounds = Bounds::for_design(raw, design, rows, &pool);
    let request = match method {
        "needle" => {
            native["minThicknessNm"] = get("dMin", json!(1));
            native["deltaNm"] = get("deltaNm", json!(0.5));
            decode(native).map(Request::Needle)
        }
        "ge" => {
            native["maxSteps"] = json!(count("maxGeCycles", 16));
            native["minThicknessNm"] = json!(bounds.floor(given, 15.0));
            native["preserveBulk"] = json!(preserve_bulk);
            native["consolidate"] = get("consolidate", json!(true));
            native["consolidateTolerance"] = get("consolidateTol", json!(0.05));
            native["deepSearch"] = get("deepSearch", json!(false));
            native["stepsBefore"] = json!(history.steps);
            native["hasRows"] = json!(history.has_rows);
            decode(native).map(Request::Gradual)
        }
        "structural" => {
            native["maxIterations"] = json!(count("maxIter", 80));
            native["temperature"] = get("T0", json!(0.3));
            native["jitter"] = get("jitterPct", json!(0.15));
            (native["minThicknessNm"], native["maxThicknessNm"]) = bounds.constrained(given, 1.0);
            native["addMaxNm"] = get("addMaxNm", json!(500));
            native["kinds"] = get(
                "kinds",
                json!(["add", "remove", "split", "merge", "perturb"]),
            );
            native["deepSearch"] = get("deepSearch", json!(false));
            native["deepBudgetMs"] = settings["deepMaxMin"]
                .as_f64()
                .map_or(Value::Null, |min| json!(min * 60_000.0));
            native["history"] = json!({
                "generation": history.generation, "hasRows": history.has_rows,
                "elapsedMs": history.elapsed_ms, "trendIteration": history.trend_iteration,
            });
            native["seed"] = json!(seed);
            native["threads"] = json!(threads);
            decode(native).map(Request::Structural)
        }
        _ => {
            let method = super::deep::method(settings.get("method"))?;
            let (min_nm, max_nm) = bounds.constrained(given, 20.0);
            let request = decode(json!({
                "design": raw, "operands": rows, "pool": native["pool"],
                "minThicknessNm": min_nm, "maxThicknessNm": max_nm,
                "maxLayers": max_layers, "seed": seed, "threads": threads,
            }))?;
            Ok(Request::Deep(request, method))
        }
    }?;
    Ok((request, history))
}

struct Events(SyncSender<SynthesisEvent>);

impl Sink for Events {
    fn send(&self, event: SynthesisEvent) {
        let _ = self.0.send(event);
    }
}

fn layers(value: &Value, assign_ids: bool) -> Value {
    let Some(layers) = value.as_array() else {
        return Value::Null;
    };
    Value::Array(
        layers
            .iter()
            .map(|layer| {
                let mut cooked = json!({
                    "material": layer["material"],
                    "thickness": layer.get("thicknessNm").unwrap_or(&layer["thickness"]),
                    "locked": layer["locked"] == true,
                });
                if let Some(id) = layer["id"].as_str() {
                    cooked["id"] = json!(id);
                } else if assign_ids {
                    cooked["id"] = json!(tf_design::new_layer_id());
                }
                cooked
            })
            .collect(),
    )
}

fn row(method: &str, value: &Value) -> Value {
    let back = value["side"] == "back";
    let front_layers = layers(&value["frontLayers"], false);
    let back_layers = layers(&value["backLayers"], false);
    let mut row = json!({
        "genNum": value.get("generation").or_else(|| value.get("number")),
        "mf": value["merit"], "omf": value["opticalMerit"], "dMF": value["dMerit"],
        "layerCount": value["layerCount"], "tot": value["totalNm"], "insertMat": value["inserted"],
        "side": value["side"],
        "layers": if back { &back_layers } else { &front_layers },
        "frontSnap": front_layers, "backSnap": back_layers,
    });
    match method {
        "ge" => {
            row["id"] = value["id"].clone();
            row["type"] = value["kind"].clone();
        }
        "structural" => {
            row["seed"] = value["seed"].clone();
            row["kind"] = value["kind"].clone();
            row["layers"] = layers(&value["layers"], false);
            row["tMs"] = value["elapsedMs"].clone();
        }
        _ => {
            if value["rescued"] == true {
                row["rescued"] = json!(true);
            }
            if value["closing"] == true {
                row["final"] = json!(true);
            }
        }
    }
    row
}

fn emit_event(
    method: &str,
    event: &Value,
    history: &History<'_>,
    started: Instant,
    emit: &mut impl FnMut(&str, Value),
) {
    match event["kind"].as_str() {
        Some("started") if method != "deep" => {
            emit("onStart", json!([]));
            if method != "structural" {
                emit(
                    "onProgress",
                    json!([{ "phase": if method == "needle" { "scanning" } else { "refining" }, "activity": null }]),
                );
            }
        }
        Some("activity") => emit(
            "onProgress",
            json!([{ "phase": event["phase"], "activity": event["activity"] }]),
        ),
        Some("candidatePreview") => emit(
            "onProgress",
            json!([{ "live": {
                "mf": event["merit"], "omf": event["opticalMerit"],
                "frontLayers": layers(&event["frontLayers"], false),
                "backLayers": layers(&event["backLayers"], false),
            } }]),
        ),
        Some("generation") => {
            let mut row = row(method, &event["generation"]);
            history.continue_row(&mut row, started.elapsed());
            if !history.shows_final_winner(&row) {
                emit("onGeneration", json!([row]));
            }
        }
        Some("row") => {
            let mut row = row(method, &event["row"]);
            history.continue_row(&mut row, started.elapsed());
            emit(
                "onRow",
                json!([row, {
                    "replacesLast": event["replacesLast"], "layerCount": event["layerCount"],
                    "mfBest": event["bestMerit"], "omf": event["opticalMerit"],
                }]),
            );
        }
        Some("structuralRow") => emit("onRow", json!([row(method, &event["row"])])),
        Some("structuralStep") => {
            let step = &event["step"];
            let pairs = match step["kind"].as_str() {
                Some("activity") if step["id"] == "smartSeeding" => {
                    emit(
                        "onProgress",
                        json!([{ "activity": { "id": "smartSeeding", "count": step["count"] } }]),
                    );
                    return;
                }
                Some("seed") => ("seed", &step["seed"]),
                Some("iteration") => ("iter", &step["iteration"]),
                Some("temperature") => ("temp", &step["temperature"]),
                Some("acceptRate") => ("accRate", &step["rate"]),
                Some("reheats") => ("reheats", &step["count"]),
                _ => {
                    emit("onProgress", json!([step]));
                    return;
                }
            };
            emit(
                "onProgress",
                json!([Map::from_iter([(pairs.0.to_owned(), pairs.1.clone())])]),
            );
        }
        Some("seeded") => {
            let front = layers(&event["frontLayers"], false);
            let back = layers(&event["backLayers"], false);
            let count = front.as_array().map_or(0, Vec::len) + back.as_array().map_or(0, Vec::len);
            emit(
                "onProgress",
                json!([{
                    "mf": event["merit"], "mfBest": event["merit"], "layerCount": count,
                    "design": { "frontLayers": front, "backLayers": back },
                }]),
            );
        }
        Some("reported" | "restarted") => emit(
            "onProgress",
            json!([{
                "mf": event["merit"], "omf": event["opticalMerit"], "layerCount": event["layerCount"],
                "design": { "frontLayers": layers(&event["frontLayers"], false), "backLayers": layers(&event["backLayers"], false) },
            }]),
        ),
        Some("deepStep") if event["step"]["kind"] == "started" => emit(
            "onStart",
            json!([{ "seed": event["step"]["seed"], "parts": event["step"]["parts"] }]),
        ),
        Some("deepStep") => {
            let mut step = event["step"].clone();
            if let Some(object) = step.as_object_mut() {
                if let Some(kind) = object.remove("kind") {
                    object.insert("type".to_owned(), kind);
                }
            }
            emit("onEvent", json!([step, event["runBest"]]));
        }
        _ => {}
    }
}

fn finish(raw: &Value, method: &str, side: &str, event: &Value) -> Value {
    let stopped = event["end"] == "stopped";
    let mut next = raw.clone();
    let mut reason = event["end"].clone();
    if reason == "failed" {
        reason = json!("workerError");
    }
    let mut result = json!({ "completed": event["completed"] == true, "stopReason": reason, "mf": event["merit"] });
    if method == "deep" {
        result["layers"] = event["layers"].clone();
        if !event["layers"].is_null() {
            let key = if side == "back" {
                "backLayers"
            } else {
                "frontLayers"
            };
            next[key] = layers(&event["layers"], true);
        }
        if !event["seed"].is_null() {
            result["side"] = json!(side);
            for key in ["seed", "parts", "start", "search"] {
                result[key] = event[key].clone();
            }
        }
    } else {
        for key in ["frontLayers", "backLayers"] {
            result[key] = layers(&event[key], false);
            if !stopped && !event[key].is_null() {
                next[key] = layers(&event[key], true);
            }
        }
        if method == "ge" {
            result["geSteps"] = event["steps"].clone();
        } else {
            result["omf"] = event["opticalMerit"].clone();
        }
        if method == "structural" {
            result["iters"] = event["iterations"].clone();
            for key in ["seed", "reheats", "patience"] {
                if !event[key].is_null() {
                    result[key] = event[key].clone();
                }
            }
        }
    }
    if next != *raw && raw["surfaceMode"] == "symmetric" {
        let mut mirrored = next["frontLayers"].as_array().cloned().unwrap_or_default();
        mirrored.reverse();
        for layer in &mut mirrored {
            if let Some(id) = layer["id"].as_str() {
                layer["id"] = json!(format!("b-{id}"));
            }
        }
        next["backLayers"] = json!(mirrored);
    }
    if !event["error"].is_null() {
        result["message"] = event["error"].clone();
    }
    if event["end"] == "target" {
        result["stopMF"] = event["merit"].clone();
    }
    json!({ "result": result, "design": next })
}

pub(in crate::automation) fn run(
    args: &[Value],
    catalogs: &Arc<Catalogs>,
    stop: &AtomicBool,
    mut emit: impl FnMut(&str, Value),
) -> CallResult {
    let raw = args
        .first()
        .ok_or_else(|| error("synthesize: design is required"))?;
    let design = parse_design(raw, catalogs)?;
    let input = args
        .get(1)
        .ok_or_else(|| error("synthesize: request is required"))?;
    options("synthesize", Some(input), &["method", "pool", "settings"])?;
    let method = input["method"].as_str().unwrap_or("");
    let pool = pool(&design, input.get("pool"))?;
    let empty = json!({});
    let (request, history) = request(
        method,
        raw,
        &design,
        pool,
        input.get("settings").unwrap_or(&empty),
    )?;
    request.check()?;
    let side = if design.surface_mode() == "back_only" {
        "back"
    } else {
        "front"
    };
    if stop.load(Ordering::Relaxed) {
        return Ok(finish(raw, method, side, &json!({ "end": "stopped" })));
    }
    let started = Instant::now();
    std::thread::scope(|scope| {
        let (send, receive) = sync_channel(0);
        scope.spawn(move || {
            let sink = Events(send);
            let catalogs = Some(Arc::clone(catalogs));
            match request {
                Request::Needle(request) => {
                    synthesis_run::execute(0, &request, catalogs, stop, &sink)
                }
                Request::Gradual(request) => {
                    gradual_run::execute(0, &request, catalogs, stop, &sink)
                }
                Request::Structural(request) => {
                    structural_run::execute(0, &request, catalogs, stop, &sink)
                }
                Request::Deep(request, method) => {
                    deep_run::execute_with_method(0, &request, catalogs, stop, &sink, method)
                }
            }
        });
        let mut finished = None;
        for event in receive {
            let event = serde_json::to_value(event).map_err(|err| error(err.to_string()))?;
            if matches!(
                event["kind"].as_str(),
                Some("finished" | "structuralFinished" | "deepFinished")
            ) {
                finished = Some(finish(raw, method, side, &event));
            } else {
                emit_event(method, &event, &history, started, &mut emit);
            }
        }
        finished.ok_or_else(|| error("synthesize: the native run ended without a result"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask<'a>(method: &str, settings: &'a Value) -> Result<(Request, History<'a>), Value> {
        request(
            method,
            &json!({ "meritOperands": [{ "type": "MNT", "target": 25, "enabled": true }] }),
            &Design::new("bounds"),
            vec!["SiO2".into()],
            settings,
        )
    }

    #[test]
    fn null_legacy_settings_take_the_method_defaults() {
        let given = json!({ "dMin": null, "refineIter": null, "threads": null, "history": null });
        let (Request::Gradual(ge), _) = ask("ge", &given).unwrap() else {
            panic!("expected a GE request");
        };
        assert_eq!(ge.min_thickness_nm, 15.0);
        assert_eq!(ge.refine_iterations, 30);
        assert_eq!(ge.batch_size, 1);
        let omitted = json!({});
        let (Request::Gradual(ge), _) = ask("ge", &omitted).unwrap() else {
            panic!("expected a GE request");
        };
        assert_eq!(ge.min_thickness_nm, 25.0);

        let (Request::Needle(needle), _) = ask("needle", &given).unwrap() else {
            panic!("expected a Needle request");
        };
        assert_eq!(needle.min_thickness_nm, 1.0);
        assert_eq!(needle.refine_iterations, 60);
        let (Request::Structural(structural), _) = ask("structural", &given).unwrap() else {
            panic!("expected a Structural request");
        };
        assert_eq!(structural.min_thickness_nm, 25.0);
        assert!(ask("ge", &json!({ "notAnOption": null })).is_err());
        assert!(ask("deep", &json!({ "dMin": null })).is_err());
    }

    #[test]
    fn structural_and_deep_combine_explicit_floors_with_merit_bounds() {
        let design = Design::new("bounds");
        let settings = json!({ "dMin": 5, "seed": 7, "threads": 1 });
        for (mnt, ceiling) in [(31, 45.0), (65, 66.0)] {
            let rows = [
                json!({ "type": "MNT", "target": mnt, "enabled": true }),
                json!({ "type": "MXT", "target": 45, "enabled": true }),
                json!({ "type": "MNT", "target": 500, "enabled": false }),
            ];
            for method in ["structural", "deep"] {
                let (parsed, _) = request(
                    method,
                    &json!({ "meritOperands": rows }),
                    &design,
                    vec!["SiO2".into()],
                    &settings,
                )
                .unwrap();
                let (min_nm, max_nm) = match parsed {
                    Request::Structural(run) => (run.min_thickness_nm, run.max_thickness_nm),
                    Request::Deep(run, _) => (run.min_thickness_nm, run.max_thickness_nm),
                    _ => unreachable!(),
                };
                assert_eq!((min_nm, max_nm), (f64::from(mnt), Some(ceiling)));
                assert!(ask(method, &json!({ "dMax": 100 })).is_err());
            }
        }
    }

    #[test]
    fn environmental_bounds_follow_enabled_rows_and_projected_materials() {
        let raw = json!({
            "environments": [
                { "id": "base" },
                { "id": "expanded", "thicknessFactors": { "TiO2": 1.25, "SiO2": 0.5 } },
                { "id": "off", "enabled": false, "thicknessFactors": { "TiO2": 0.1 } },
            ],
        });
        let rows = [
            json!({ "type": "MNT", "target": 31, "env": "expanded" }),
            json!({ "type": "MXT", "target": 100, "env": "expanded" }),
            json!({ "type": "MNT", "target": 500, "env": "off" }),
        ];
        let design = Design::new("bounds");
        let bounds = Bounds::for_design(&raw, &design, &rows, &["TiO2".into(), "SiO2".into()]);
        assert_eq!((bounds.min_nm, bounds.max_nm), (62.0, 80.0));
    }

    #[test]
    fn smart_seed_options_supply_the_native_seed_lists() {
        let settings = json!({ "smartSeed": true });
        let (Request::Needle(needle), _) = ask("needle", &settings).unwrap() else {
            panic!("expected a Needle request");
        };
        assert_eq!(needle.seeds.len(), 4);
        assert_eq!(needle.seeds[0].name, "current");
        let (Request::Structural(structural), _) = ask("structural", &settings).unwrap() else {
            panic!("expected a Structural request");
        };
        assert_eq!(structural.seeds.len(), 4);
        assert_eq!(structural.seeds[1].layers[0]["material"], "SiO2");

        let (Request::Gradual(ge), _) = ask("ge", &settings).unwrap() else {
            panic!("expected a GE request");
        };
        assert!(ge.preserve_bulk && ge.seeds.is_empty());
        let refine = json!({ "seedMode": "refine" });
        let (Request::Gradual(ge), _) = ask("ge", &refine).unwrap() else {
            panic!("expected a GE request");
        };
        assert!(!ge.preserve_bulk);
        assert_eq!(ge.seeds.len(), 4);
    }

    #[test]
    fn smart_seed_hooks_report_candidate_count_and_winner() {
        let history = History::read("structural", &Value::Null).unwrap();
        let mut events = Vec::new();
        let mut record = |name: &str, args| events.push((name.to_owned(), args));
        emit_event(
            "structural",
            &json!({ "kind": "structuralStep", "step": {
                "kind": "activity", "id": "smartSeeding", "count": 4,
            } }),
            &history,
            Instant::now(),
            &mut record,
        );
        emit_event(
            "needle",
            &json!({ "kind": "seeded", "merit": 0.1,
                "frontLayers": [{ "material": "SiO2", "thicknessNm": 73 }], "backLayers": [],
            }),
            &history,
            Instant::now(),
            &mut record,
        );
        assert_eq!(events[0].0, "onProgress");
        assert_eq!(
            events[0].1,
            json!([{ "activity": { "id": "smartSeeding", "count": 4 } }])
        );
        assert_eq!(events[1].0, "onProgress");
        assert_eq!(events[1].1[0]["mfBest"], 0.1);
        assert_eq!(events[1].1[0]["layerCount"], 1);
        assert_eq!(events[1].1[0]["design"]["frontLayers"][0]["thickness"], 73);
    }

    #[test]
    fn synthesis_carries_the_pinned_ge_and_structural_history() {
        let settings = json!({
            "history": { "genNum": 5, "geSteps": 2, "bestMF": 1e-3, "elapsedMs": 1000, "hasRows": true },
        });
        let (Request::Gradual(ge), history) = ask("ge", &settings).unwrap() else {
            panic!("expected a GE request");
        };
        assert_eq!(ge.steps_before, 2);
        assert_eq!(ge.merit_before, Some(1e-3));
        assert!(ge.has_rows);
        let mut emitted = None;
        emit_event(
            "ge",
            &json!({ "kind": "row", "row": { "number": 1 } }),
            &history,
            Instant::now(),
            &mut |_, args| emitted = Some(args),
        );
        let emitted = emitted.unwrap();
        assert_eq!(emitted[0]["genNum"], 6);
        assert!(emitted[0]["tMs"].as_f64().unwrap() >= 1000.0);

        let settings = json!({
            "seed": 4, "history": { "genNum": 4, "hasRows": true, "elapsedMs": 1000, "trendIter": 7 },
        });
        let (Request::Structural(structural), _) = ask("structural", &settings).unwrap() else {
            panic!("expected a Structural request");
        };
        let history = structural.history;
        assert_eq!(history.generation, 4);
        assert!(history.has_rows);
        assert_eq!(history.elapsed_ms, 1000.0);
        assert_eq!(history.trend_iteration, 7);
        assert!(ask("ge", &json!({ "history": { "gesteps": 2 } })).is_err());
        assert!(ask("structural", &json!({ "history": { "trendIters": 2 } })).is_err());
    }

    #[test]
    fn needle_uses_the_previous_merit_and_does_not_repeat_a_final_row() {
        let settings = json!({
            "history": { "genNum": 3, "bestMF": 0.1, "rows": [{
                "mf": 0.1, "frontSnap": [], "backSnap": []
            }] },
        });
        let (Request::Needle(needle), history) = ask("needle", &settings).unwrap() else {
            panic!("expected a Needle request");
        };
        assert_eq!(needle.merit_before, Some(0.1));
        let event = json!({
            "kind": "generation", "generation": {
                "number": 1, "merit": 0.1, "frontLayers": [], "backLayers": [], "closing": true,
            },
        });
        emit_event("needle", &event, &history, Instant::now(), &mut |_, _| {
            panic!("the previous row already describes the winner")
        });
        assert!(ask("needle", &json!({ "history": { "rows": false } })).is_err());
    }
}
