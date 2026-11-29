//! The synthesis the Optimizer Benchmark runs in its Needle, Gradual Evolution and seed cells:
//! off the window's thread, with each new best sent as an event and a Stop that ends it. These
//! types cross into TypeScript: `npm run types` writes their definitions to
//! `app/src/backend/types/`.

use crate::error::AppError;
use crate::synthesis_view::{SynthLayer, layers_of};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use web_time::{Duration, Instant};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::Operand;
use tf_refine::Method;
use tf_synth::{BenchSettings, BenchTick, Stop, SynthError, rank_bench_seeds, run_bench_synthesis};
use ts_rs::TS;

/// The name of the event every message of a run is sent under.
pub const EVENT: &str = "benchmark";

/// What a cell of the benchmark asks of a run.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkRequest {
    /// `needle`, `ge` (gradual evolution) or `seed` (the best of `seeds`).
    pub kind: String,
    /// The design a needle or gradual evolution run starts from, in the shape of a design file.
    #[ts(type = "unknown")]
    #[serde(default)]
    pub design: Option<Value>,
    /// The starting designs a seed run refines and ranks, each in the shape of a design file.
    #[ts(type = "Array<unknown>")]
    #[serde(default)]
    pub seeds: Vec<Value>,
    /// The rows to fit, as a design file holds them.
    #[ts(type = "unknown")]
    pub operands: Value,
    /// The materials needles and forced layers are made of.
    pub pool: Vec<String>,
    /// The thinnest layer kept, nm.
    pub min_thickness_nm: f64,
    /// The method that refines each candidate: `dls`, `cg`, `newton`, `newton-cg` or `sqp`.
    pub engine: String,
    /// The iterations each refinement is given.
    pub refine_iterations: u32,
    /// The time after which a needle or gradual evolution run starts no new step, ms.
    pub budget_ms: f64,
    pub max_layers: u32,
    pub max_steps: u32,
    /// Whether the best design has its redundant layers taken out, a removal kept while the merit
    /// rises by no more than `consolidate_tolerance` of the best.
    pub consolidate: bool,
    pub consolidate_tolerance: f64,
}

/// A run the request makes.
enum Job {
    Synthesis {
        start: Box<Design>,
        settings: BenchSettings,
    },
    Seed {
        seeds: Vec<Design>,
    },
}

fn bad(name: &str, value: impl ToString) -> AppError {
    AppError::BadSetting {
        name: name.into(),
        value: value.to_string(),
    }
}

impl BenchmarkRequest {
    fn read(value: &Value, catalogs: &Option<Arc<Catalogs>>) -> Result<Design, AppError> {
        let mut design = Design::from_json(&value.to_string())?;
        design.catalogs = catalogs.clone();
        Ok(design)
    }

    fn method(&self) -> Result<Method, AppError> {
        Method::from_name(&self.engine)
            .filter(|m| !m.is_stochastic())
            .ok_or_else(|| bad("engine", &self.engine))
    }

    fn rows(&self) -> Vec<Operand> {
        match &self.operands {
            Value::Array(rows) => rows.iter().map(Operand::from_value).collect(),
            _ => Vec::new(),
        }
    }

    /// The run asked for, refused by name where a setting is not one it can take.
    fn job(&self, catalogs: Option<Arc<Catalogs>>) -> Result<Job, AppError> {
        self.method()?;
        if self.min_thickness_nm.is_nan() || self.min_thickness_nm <= 0.0 {
            return Err(bad("minThicknessNm", self.min_thickness_nm));
        }
        match self.kind.as_str() {
            "seed" => Ok(Job::Seed {
                seeds: self
                    .seeds
                    .iter()
                    .map(|seed| Self::read(seed, &catalogs))
                    .collect::<Result<_, _>>()?,
            }),
            "needle" | "ge" => {
                let design = self.design.as_ref().ok_or_else(|| bad("design", "none"))?;
                let budget = Duration::try_from_secs_f64(self.budget_ms / 1000.0)
                    .map_err(|_| bad("budgetMs", self.budget_ms))?;
                Ok(Job::Synthesis {
                    start: Box::new(Self::read(design, &catalogs)?),
                    settings: BenchSettings {
                        forced: self.kind == "ge",
                        d_min_nm: self.min_thickness_nm,
                        method: self.method()?,
                        refine_iterations: self.refine_iterations as usize,
                        budget,
                        max_layers: self.max_layers as usize,
                        max_steps: self.max_steps as usize,
                        consolidate: self.consolidate,
                        consolidate_tolerance: self.consolidate_tolerance,
                    },
                })
            }
            other => Err(bad("kind", other)),
        }
    }

    /// Refuses a request no run can be made from, before one is started.
    pub fn check(&self, catalogs: Option<Arc<Catalogs>>) -> Result<(), AppError> {
        self.job(catalogs).map(|_| ())
    }
}

/// One message of a run. A merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BenchmarkEvent {
    /// A new best design of a needle or gradual evolution run: its optical merit, the layers of
    /// its front coating, the steps taken before it and the time since the start was refined, ms.
    Best {
        run: u32,
        merit: Option<f64>,
        layers: u32,
        steps: u32,
        elapsed_ms: f64,
    },
    /// The run is over. `end` is `done`, `stopped`, or `failed` with the `error`. A run that is
    /// done has the front layers of its best design and their optical merit, none for a seed run
    /// without a seed, the steps it took and its time, ms.
    Finished {
        run: u32,
        end: String,
        merit: Option<f64>,
        front_layers: Option<Vec<SynthLayer>>,
        steps: u32,
        elapsed_ms: f64,
        error: Option<String>,
    },
}

/// Where a run's messages go.
pub trait Sink: Send + Sync {
    fn send(&self, event: BenchmarkEvent);
}

#[cfg(not(target_arch = "wasm32"))]
impl<R: tauri::Runtime> Sink for tauri::AppHandle<R> {
    fn send(&self, event: BenchmarkEvent) {
        use tauri::Emitter;
        let _ = self.emit(EVENT, event);
    }
}

fn finite(value: f64) -> Option<f64> {
    value.is_finite().then_some(value)
}

fn count(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

fn ms(elapsed: Duration) -> f64 {
    elapsed.as_secs_f64() * 1000.0
}

/// What a run came to: the merit and front layers of its best design, its steps and time.
struct Answer {
    merit: f64,
    front_layers: Option<Vec<SynthLayer>>,
    steps: usize,
    elapsed: Duration,
}

fn answer(
    request: &BenchmarkRequest,
    job: Job,
    cancel: &AtomicBool,
    on_best: &mut dyn FnMut(&BenchTick),
) -> Result<Answer, SynthError> {
    let rows = request.rows();
    let stop = Stop::when(cancel);
    #[cfg(target_arch = "wasm32")]
    let stop = stop.with_poll(crate::browser::should_stop);
    match job {
        Job::Synthesis { start, settings } => {
            let outcome = run_bench_synthesis(
                &start,
                &rows,
                &request.pool,
                &settings,
                stop,
                on_best,
            )?;
            Ok(Answer {
                merit: outcome.merit,
                front_layers: Some(layers_of(&outcome.design.front_layers)),
                steps: outcome.steps,
                elapsed: outcome.elapsed,
            })
        }
        Job::Seed { seeds } => {
            let started = Instant::now();
            let best = rank_bench_seeds(
                &seeds,
                &rows,
                request.min_thickness_nm,
                request.method().unwrap_or_default(),
                request.refine_iterations as usize,
                stop,
            )?;
            Ok(Answer {
                merit: best.as_ref().map_or(f64::INFINITY, |b| b.merit),
                front_layers: best.map(|b| layers_of(&b.design.front_layers)),
                steps: 0,
                elapsed: started.elapsed(),
            })
        }
    }
}

/// Runs `request` as run `run` and sends its messages to `sink`, the last of them the one that
/// says how it ended.
pub fn execute(
    run: u32,
    request: &BenchmarkRequest,
    catalogs: Option<Arc<Catalogs>>,
    cancel: &AtomicBool,
    sink: &dyn Sink,
) {
    let mut on_best = |tick: &BenchTick| {
        sink.send(BenchmarkEvent::Best {
            run,
            merit: finite(tick.merit),
            layers: count(tick.layers),
            steps: count(tick.steps),
            elapsed_ms: ms(tick.elapsed),
        });
    };
    let outcome = request
        .job(catalogs)
        .map_err(|e| e.to_string())
        .map(|job| answer(request, job, cancel, &mut on_best));
    let ended = |end: &str, error: Option<String>| BenchmarkEvent::Finished {
        run,
        end: end.into(),
        merit: None,
        front_layers: None,
        steps: 0,
        elapsed_ms: 0.0,
        error,
    };
    sink.send(match outcome {
        Ok(Ok(a)) => BenchmarkEvent::Finished {
            run,
            end: "done".into(),
            merit: finite(a.merit),
            front_layers: a.front_layers,
            steps: count(a.steps),
            elapsed_ms: ms(a.elapsed),
            error: None,
        },
        Ok(Err(SynthError::Stopped)) => ended("stopped", None),
        Ok(Err(error)) => ended("failed", Some(error.to_string())),
        Err(error) => ended("failed", Some(error)),
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Mutex;

    #[derive(Default)]
    struct Collector(Mutex<Vec<BenchmarkEvent>>);

    impl Sink for Collector {
        fn send(&self, event: BenchmarkEvent) {
            self.0.lock().unwrap().push(event);
        }
    }

    fn design(layers: &[(&str, f64)]) -> Value {
        json!({
            "incidentMedium": "Air", "exitMedium": "Air",
            "substrate": { "material": "BK7", "thickness": 1.0 },
            "frontLayers": layers.iter().enumerate().map(|(i, (m, d))| json!({
                "id": format!("S{i}"), "material": m, "thickness": d, "locked": false,
            })).collect::<Vec<_>>(),
            "backLayers": [], "surfaceMode": "front_only", "mfEvalMode": "side",
        })
    }

    /// Gradual evolution of a broadband antireflection coating from two thin layers.
    fn request() -> BenchmarkRequest {
        BenchmarkRequest {
            kind: "ge".into(),
            design: Some(design(&[("TiO2", 30.0), ("SiO2", 50.0)])),
            seeds: Vec::new(),
            operands: json!([{
                "id": "t", "type": "TGT", "enabled": true, "lambdaStart": 420, "lambdaEnd": 680,
                "aoi": 0, "pol": "avg", "target": 1, "targetEnd": 1, "weight": 1,
            }]),
            pool: vec!["TiO2".into(), "SiO2".into()],
            min_thickness_nm: 1.0,
            engine: "dls".into(),
            refine_iterations: 40,
            budget_ms: 60_000.0,
            max_layers: 45,
            max_steps: 3,
            consolidate: false,
            consolidate_tolerance: 0.05,
        }
    }

    fn run_of(request: &BenchmarkRequest, cancel: &AtomicBool) -> Vec<BenchmarkEvent> {
        let sink = Collector::default();
        execute(7, request, None, cancel, &sink);
        sink.0.into_inner().unwrap()
    }

    #[test]
    fn a_run_tells_each_new_best_and_ends_with_the_best_design() {
        let events = run_of(&request(), &AtomicBool::new(false));
        let bests: Vec<f64> = events
            .iter()
            .filter_map(|e| match e {
                BenchmarkEvent::Best { merit, .. } => *merit,
                _ => None,
            })
            .collect();
        assert!(
            !bests.is_empty() && bests.windows(2).all(|w| w[1] < w[0]),
            "{bests:?}"
        );
        let Some(BenchmarkEvent::Finished {
            end,
            merit: Some(merit),
            front_layers: Some(layers),
            steps,
            ..
        }) = events.last()
        else {
            panic!("no answer: {:?}", events.last());
        };
        assert_eq!(end, "done");
        assert_eq!(*steps, 3);
        assert_eq!(*merit, *bests.last().unwrap());
        assert!(layers.len() > 2 && layers.iter().all(|l| l.thickness_nm >= 1.0));
    }

    #[test]
    fn a_seed_run_keeps_the_best_seed_and_a_stop_ends_a_run() {
        let merit_of = |seeds: Vec<Value>| {
            let mut request = request();
            request.kind = "seed".into();
            request.design = None;
            request.seeds = seeds;
            match run_of(&request, &AtomicBool::new(false)).as_slice() {
                [
                    BenchmarkEvent::Finished {
                        end,
                        merit: Some(merit),
                        front_layers: Some(_),
                        ..
                    },
                ] if end == "done" => *merit,
                other => panic!("no answer: {other:?}"),
            }
        };
        let one = design(&[("SiO2", 94.0)]);
        let two = design(&[("TiO2", 15.0), ("SiO2", 100.0)]);
        let both = merit_of(vec![one.clone(), two.clone()]);
        assert_eq!(both, merit_of(vec![one]).min(merit_of(vec![two])));
        let events = run_of(&request(), &AtomicBool::new(true));
        assert!(matches!(
            events.last(),
            Some(BenchmarkEvent::Finished { end, front_layers: None, .. }) if end == "stopped"
        ));
    }

    #[test]
    fn a_request_a_run_cannot_take_is_refused() {
        let mut stochastic = request();
        stochastic.engine = "de".into();
        assert!(stochastic.check(None).is_err());
        let mut no_floor = request();
        no_floor.min_thickness_nm = 0.0;
        assert!(no_floor.check(None).is_err());
        let mut no_kind = request();
        no_kind.kind = "anneal".into();
        assert!(no_kind.check(None).is_err());
        assert!(request().check(None).is_ok());
    }
}
