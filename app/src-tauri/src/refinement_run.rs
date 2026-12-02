//! The refinement run the Refinement window starts: off the window's thread, with the readout
//! sent as events and a Stop that ends it between iterations. After `windowRun.js` and
//! `runRefinement.js` of the JavaScript app. These types cross into TypeScript: `npm run types`
//! writes their definitions to `app/src/backend/types/`.

use crate::automation::run_recipe_refinement;
use crate::error::AppError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_refine::{Hooks, MethodRecord, Progress, RunMethod, RunSettings};
use ts_rs::TS;

/// The name of the event every message of a run is sent under.
pub const EVENT: &str = "refinement";

/// The shortest time between two progress messages of a run, so a fast method does not flood the
/// window (`POST_MS` of `optimizerJob.js`).
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);

/// What the Refinement window asks of a run.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RefinementRequest {
    /// The design as the interface holds it, in the shape of a design file.
    #[ts(type = "unknown")]
    pub design: Value,
    /// The rows to score, as the design file holds them, when they are not the design's own.
    #[ts(type = "unknown")]
    pub operands: Option<Value>,
    /// The methods, tried one after another from the same start with the best kept: `dls`,
    /// `newton`, `trust-region`, `newton-cg`, `sqp`, `cg`, `de`, `sa`, `dls-multi`, or `all` for
    /// every one of them.
    pub methods: Vec<String>,
    /// Optional iteration limit for each method and each multi-start restart.
    pub max_iterations: Option<u32>,
    /// Without an explicit limit, use automatic ceilings for method lists too.
    #[ts(optional)]
    pub automatic_limits: Option<bool>,
    /// Maximum native workers for optical evaluations, DE candidates and DLS restarts.
    pub threads: Option<u32>,
    /// The restarts of a multi-start and how far each moves a thickness, in percent either way.
    pub restarts: Option<u32>,
    pub perturb_percent: Option<f64>,
    /// The seed of the random numbers; none draws one, which the run reports.
    pub seed: Option<u32>,
    /// The thinnest any layer may get, nm; none keeps the engine's own floor.
    #[serde(default)]
    pub min_thickness_nm: Option<f64>,
}

/// The thicknesses of a design's layers, nm, in the order of its layers.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RefinementLayers {
    pub front: Vec<f64>,
    pub back: Vec<f64>,
}

impl RefinementLayers {
    fn of(design: &Design) -> RefinementLayers {
        let thicknesses = |layers: &[tf_design::Layer]| {
            layers.iter().map(tf_design::Layer::thickness_nm).collect()
        };
        RefinementLayers {
            front: thicknesses(&design.front_layers),
            back: thicknesses(&design.back_layers),
        }
    }
}

/// One message of a run. A merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RefinementEvent {
    /// The run has started. `seed` is the seed of its random numbers, none for a run that draws
    /// none.
    Started { run: u32, seed: Option<u32> },
    /// The merit and optical merit of the design the run starts from.
    Start {
        run: u32,
        merit: Option<f64>,
        optical_merit: Option<f64>,
    },
    /// The readout changed: the method running, the iterations of the whole run so far, the
    /// lowest merit of that method and of the run, and the layers at the method's best point.
    Progress {
        run: u32,
        method: String,
        method_index: u32,
        restarts_done: u32,
        iteration: u32,
        merit: Option<f64>,
        optical_merit: Option<f64>,
        best_merit: Option<f64>,
        layers: RefinementLayers,
    },
    /// A method ran to its own end: a row of the Design History. `history` is the merit after
    /// each iteration, as `[iteration, merit]`.
    Record {
        run: u32,
        method: String,
        restarts: Option<u32>,
        iterations: u32,
        merit: Option<f64>,
        optical_merit: Option<f64>,
        layers: RefinementLayers,
        history: Vec<(u32, f64)>,
        seed: Option<u32>,
    },
    /// The run is over. `end` is `target`, `maxiter`, `stalled`, `best:<method>`, `restartsDone`,
    /// `stopped`, `noOperands` or `invalidOperand` (with `message`); `layers` are the best
    /// design's, which a completed run offers as its answer. `error` is set where the run could
    /// not be made at all.
    Finished {
        run: u32,
        completed: bool,
        end: String,
        message: Option<String>,
        merit: Option<f64>,
        optical_merit: Option<f64>,
        initial_merit: Option<f64>,
        initial_optical_merit: Option<f64>,
        iterations: u32,
        layers: Option<RefinementLayers>,
        seed: Option<u32>,
        error: Option<String>,
    },
}

fn finite(value: f64) -> Option<f64> {
    value.is_finite().then_some(value)
}

fn count(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

/// Where the events of a run go.
pub trait Sink: Send + Sync {
    fn send(&self, event: RefinementEvent);
}

#[cfg(not(target_arch = "wasm32"))]
impl<R: tauri::Runtime> Sink for tauri::AppHandle<R> {
    fn send(&self, event: RefinementEvent) {
        use tauri::Emitter;
        let _ = self.emit(EVENT, event);
    }
}

/// The runs that are going, so that a Stop reaches the one it names.
#[derive(Default)]
pub struct RunRegistry {
    next: AtomicU32,
    runs: Mutex<HashMap<u32, Arc<AtomicBool>>>,
}

impl RunRegistry {
    /// A number for a new run and the flag that stops it.
    pub fn open(&self) -> (u32, Arc<AtomicBool>) {
        let run = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let flag = Arc::new(AtomicBool::new(false));
        self.runs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(run, flag.clone());
        (run, flag)
    }

    /// Asks run `run` to stop; false where no such run is going.
    pub fn stop(&self, run: u32) -> bool {
        let runs = self.runs.lock().unwrap_or_else(PoisonError::into_inner);
        runs.get(&run)
            .map(|flag| flag.store(true, Ordering::Relaxed))
            .is_some()
    }

    /// The run is over.
    pub fn close(&self, run: u32) {
        self.runs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&run);
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.runs.lock().unwrap_or_else(PoisonError::into_inner).len()
    }
}

impl RefinementRequest {
    /// The design of the request, read as a design file is, resolving the materials its ids name
    /// against `catalogs` as well.
    pub fn design(&self, catalogs: Option<Arc<Catalogs>>) -> Result<Design, AppError> {
        let mut design = Design::from_json(&self.design.to_string())?;
        design.catalogs = catalogs;
        Ok(design)
    }

    /// The rows asked for: the ones sent, or the design's own.
    fn rows(&self) -> &[Value] {
        self.operands
            .as_ref()
            .unwrap_or(&self.design["meritOperands"])
            .as_array()
            .map_or(&[], Vec::as_slice)
    }

    /// The settings of the run, refused by name where a method is not one.
    pub fn settings(&self) -> Result<RunSettings, AppError> {
        let mut methods = Vec::new();
        for name in &self.methods {
            if name == "all" {
                methods.extend(RunMethod::ALL);
            } else {
                methods.push(RunMethod::from_name(name).ok_or_else(|| AppError::BadSetting {
                    name: "methods".into(),
                    value: name.clone(),
                })?);
            }
        }
        let mut settings = RunSettings::new(methods);
        settings.threads = self.threads.map(|n| n as usize);
        settings.max_iterations = self.max_iterations.map(|n| n as usize);
        settings.automatic_limits = self.automatic_limits.unwrap_or_default();
        if let Some(n) = self.restarts {
            settings.restarts = n as usize;
        }
        if let Some(percent) = self.perturb_percent {
            settings.perturb_percent = percent;
        }
        settings.seed = self.seed;
        settings.min_thickness_nm = self.min_thickness_nm;
        settings.check()?;
        Ok(settings)
    }
}

/// Sends what a run tells to the sink, and reads the flag the run is stopped by.
struct Reporter<'a> {
    run: u32,
    cancel: &'a AtomicBool,
    sink: &'a dyn Sink,
}

impl Hooks for Reporter<'_> {
    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    fn started(&mut self, seed: Option<u32>) {
        self.sink.send(RefinementEvent::Started {
            run: self.run,
            seed,
        });
    }

    fn start_values(&mut self, merit: f64, optical_merit: f64) {
        self.sink.send(RefinementEvent::Start {
            run: self.run,
            merit: finite(merit),
            optical_merit: finite(optical_merit),
        });
    }

    fn progress_interval(&self) -> Option<Duration> {
        Some(PROGRESS_INTERVAL)
    }

    fn progress(&mut self, progress: &Progress<'_>) {
        self.sink.send(RefinementEvent::Progress {
            run: self.run,
            method: progress.method.name().to_string(),
            method_index: count(progress.method_index),
            restarts_done: count(progress.restarts_done),
            iteration: count(progress.iteration),
            merit: finite(progress.merit),
            optical_merit: finite(progress.optical_merit),
            best_merit: finite(progress.best_merit),
            layers: RefinementLayers::of(progress.design),
        });
    }

    fn record(&mut self, record: &MethodRecord) {
        self.sink.send(RefinementEvent::Record {
            run: self.run,
            method: record.method.name().to_string(),
            restarts: record.restarts.map(count),
            iterations: count(record.iterations),
            merit: finite(record.merit),
            optical_merit: finite(record.optical_merit),
            layers: RefinementLayers::of(&record.design),
            history: record
                .history
                .iter()
                .map(|&(iteration, merit)| (count(iteration), merit))
                .collect(),
            seed: record.seed,
        });
    }
}

/// Runs the refinement of `request` as run `run` and sends its events to `sink`, the last of them
/// the one that says how it ended. The design is not changed: the interface applies the layers
/// the run ends on.
pub fn execute(
    run: u32,
    request: &RefinementRequest,
    catalogs: Option<Arc<Catalogs>>,
    cancel: &AtomicBool,
    sink: &dyn Sink,
) {
    let failed = |error: String| RefinementEvent::Finished {
        run,
        completed: false,
        end: "stopped".into(),
        message: None,
        merit: None,
        optical_merit: None,
        initial_merit: None,
        initial_optical_merit: None,
        iterations: 0,
        layers: None,
        seed: None,
        error: Some(error),
    };
    let outcome = request
        .design(catalogs)
        .map_err(|error| error.to_string())
        .and_then(|design| {
            let settings = request.settings().map_err(|error| error.to_string())?;
            let mut reporter = Reporter { run, cancel, sink };
            run_recipe_refinement(
                &request.design,
                &design,
                request.rows(),
                &settings,
                &mut reporter,
            )
            .map_err(|error| error["message"].as_str().unwrap_or_default().to_owned())
        });
    let event = match outcome {
        Err(error) => failed(error),
        Ok(outcome) => RefinementEvent::Finished {
            run,
            completed: outcome.completed,
            end: outcome.end.name(),
            message: match &outcome.end {
                tf_refine::RunEnd::InvalidRow(message) => Some(message.clone()),
                _ => None,
            },
            merit: outcome.merit.and_then(finite),
            optical_merit: outcome.optical_merit.and_then(finite),
            initial_merit: outcome.initial_merit.and_then(finite),
            initial_optical_merit: outcome.initial_optical_merit.and_then(finite),
            iterations: count(outcome.iterations),
            layers: outcome.design.as_ref().map(RefinementLayers::of),
            seed: outcome.seed,
            error: None,
        },
    };
    sink.send(event);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{fmt::Write, path::PathBuf};
    use tf_design::Layer;

    #[test]
    fn export_bindings_refinement_cycle_limits() {
        let directory = PathBuf::from(
            std::env::var_os("TS_RS_EXPORT_DIR").unwrap_or_else(|| "bindings".into()),
        );
        let limits: [(&str, fn(RunMethod) -> usize); 2] = [
            ("REFINEMENT_CYCLE_LIMITS", RunMethod::default_iterations),
            ("REFINEMENT_AUTOMATIC_LIMITS", RunMethod::automatic_iterations),
        ];
        let mut source = String::from("// Generated by npm run types. Do not edit.\n");
        for (name, cap) in limits {
            writeln!(source, "\nexport const {name} = {{").unwrap();
            for method in RunMethod::ALL {
                writeln!(source, "    '{}': {},", method.name(), cap(method)).unwrap();
            }
            source.push_str("} as const;\n");
        }
        std::fs::create_dir_all(&directory).unwrap();
        std::fs::write(directory.join("refinementCycleLimits.ts"), source).unwrap();
    }

    #[derive(Default)]
    struct Collector(Mutex<Vec<RefinementEvent>>);

    impl Sink for Collector {
        fn send(&self, event: RefinementEvent) {
            self.0.lock().unwrap().push(event);
        }
    }

    fn request(methods: &[&str]) -> RefinementRequest {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![
            Layer::new("builtin:TiO2", 25.0),
            Layer::new("builtin:SiO2", 40.0),
            Layer::new("builtin:TiO2", 110.0),
            Layer::new("builtin:SiO2", 85.0),
        ];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        RefinementRequest {
            design: serde_json::to_value(&design).unwrap(),
            operands: None,
            methods: methods.iter().map(|m| m.to_string()).collect(),
            max_iterations: Some(40),
            automatic_limits: None,
            threads: Some(2),
            restarts: None,
            perturb_percent: None,
            seed: None,
            min_thickness_nm: None,
        }
    }

    fn run_of(request: &RefinementRequest, cancel: &AtomicBool) -> Vec<RefinementEvent> {
        let sink = Collector::default();
        execute(7, request, None, cancel, &sink);
        sink.0.into_inner().unwrap()
    }

    #[test]
    fn comparison_request_deserializes_the_optional_automatic_limits_choice() {
        let mut payload = json!({"design": {}, "methods": ["all"]});
        let legacy = serde_json::from_value::<RefinementRequest>(payload.clone()).unwrap();
        assert!(!legacy.settings().unwrap().automatic_limits);
        payload["automaticLimits"] = json!(true);
        let automatic = serde_json::from_value::<RefinementRequest>(payload).unwrap();
        assert!(automatic.settings().unwrap().automatic_limits);
    }

    #[test]
    fn a_run_tells_how_it_starts_goes_and_ends() {
        let events = run_of(&request(&["dls"]), &AtomicBool::new(false));
        assert!(matches!(
            events.first(),
            Some(RefinementEvent::Started {
                run: 7,
                seed: None
            })
        ));
        assert!(matches!(events[1], RefinementEvent::Start { run: 7, .. }));
        assert!(
            events
                .iter()
                .any(|e| matches!(e, RefinementEvent::Progress { .. }))
        );
        let records = events
            .iter()
            .filter(|e| matches!(e, RefinementEvent::Record { .. }))
            .count();
        assert_eq!(records, 1);
        let Some(RefinementEvent::Finished {
            completed,
            end,
            merit,
            initial_merit,
            layers,
            error,
            ..
        }) = events.last()
        else {
            panic!("the last message is not the end: {:?}", events.last());
        };
        assert!(*completed && error.is_none());
        assert!(["maxiter", "stalled", "target"].contains(&end.as_str()), "{end}");
        assert!(merit.unwrap() < initial_merit.unwrap());
        assert_eq!(layers.as_ref().unwrap().front.len(), 4);
    }

    #[test]
    fn the_window_refines_the_rows_it_sent_across_environments() {
        let mut req = request(&["dls"]);
        req.max_iterations = Some(5);
        req.design["environments"] = json!([
            {"id": "base"},
            {"id": "wet", "incidentMedium": "H2O", "thicknessFactors": {"SiO2": 0.85}},
        ]);
        req.operands = Some(json!([
            {"id": "off", "type": "BLNK", "enabled": false},
            {"id": "dry-r", "type": "R", "enabled": true, "lambdaStart": 550, "aoi": 0,
                "target": 0, "weight": 1, "env": "base"},
            {"id": "wet-r", "type": "R", "enabled": true, "lambdaStart": 620, "aoi": 0,
                "target": 0.02, "weight": 4, "env": "wet"},
        ]));
        let events = run_of(&req, &AtomicBool::new(false));
        let Some(RefinementEvent::Finished {
            completed: true,
            merit: Some(mf),
            initial_merit: Some(start),
            layers: Some(layers),
            ..
        }) = events.last()
        else {
            panic!("no completed refinement: {:?}", events.last());
        };
        let mut raw = req.design.clone();
        raw["meritOperands"] = req.operands.unwrap();
        let catalogs = Arc::new(Catalogs::new());
        let score = |raw: Value| {
            crate::automation::call("merit", vec![raw], &catalogs).unwrap()["total"]
                .as_f64()
                .unwrap()
        };
        assert!((score(raw.clone()) - start).abs() < 1e-12);
        for (layer, nm) in raw["frontLayers"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .zip(&layers.front)
        {
            layer["thickness"] = json!(nm);
        }
        assert!((score(raw) - mf).abs() < 1e-12);
        assert!(mf < start);
        assert!(events.iter().any(|event| matches!(event, RefinementEvent::Record { merit: Some(record), .. } if record == mf)));
    }

    #[test]
    fn a_floor_keeps_every_layer_of_the_answer_above_it() {
        let mut floored = request(&["dls"]);
        floored.min_thickness_nm = Some(30.0);
        let events = run_of(&floored, &AtomicBool::new(false));
        let Some(RefinementEvent::Finished { layers, .. }) = events.last() else {
            panic!("no end");
        };
        let layers = layers.as_ref().expect("the layers of the answer");
        assert!(layers.front.iter().all(|nm| *nm >= 30.0 - 1e-9), "{:?}", layers.front);
    }

    #[test]
    fn a_stop_ends_the_run_with_the_best_design_it_had() {
        let cancel = AtomicBool::new(true);
        let events = run_of(&request(&["dls"]), &cancel);
        let Some(RefinementEvent::Finished { completed, end, .. }) = events.last() else {
            panic!("no end");
        };
        assert!(!completed);
        assert_eq!(end, "stopped");
    }

    #[test]
    fn a_run_that_cannot_be_made_ends_with_the_reason() {
        let mut bad = request(&["lbfgs"]);
        let events = run_of(&bad, &AtomicBool::new(false));
        let Some(RefinementEvent::Finished { error, completed, .. }) = events.last() else {
            panic!("no end");
        };
        assert!(!completed);
        assert_eq!(
            error.as_deref(),
            Some("lbfgs is not a value the setting methods takes.")
        );
        bad.methods = vec!["dls".into(), "dls".into()];
        assert!(bad.settings().unwrap_err().to_string().contains("twice"));
    }

    #[test]
    fn all_is_every_method_and_a_multi_start_reports_its_seed() {
        let mut every = request(&["all"]);
        every.max_iterations = None;
        let all = every.settings().unwrap();
        assert_eq!(all.methods.len(), RunMethod::ALL.len());
        let mut multi = request(&["dls-multi"]);
        multi.max_iterations = Some(10);
        multi.restarts = Some(2);
        multi.seed = Some(5);
        let events = run_of(&multi, &AtomicBool::new(false));
        let Some(RefinementEvent::Finished { seed, end, .. }) = events.last() else {
            panic!("no end");
        };
        assert_eq!(*seed, Some(5));
        assert_eq!(end, "restartsDone");
    }

    #[test]
    fn a_stop_reaches_the_run_it_names() {
        let runs = RunRegistry::default();
        let (first, flag) = runs.open();
        let (second, other) = runs.open();
        assert_ne!(first, second);
        assert!(runs.stop(first));
        assert!(flag.load(Ordering::Relaxed) && !other.load(Ordering::Relaxed));
        runs.close(first);
        assert!(!runs.stop(first));
        assert_eq!(runs.len(), 1);
    }
}
