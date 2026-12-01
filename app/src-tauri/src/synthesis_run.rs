//! The needle run the Needle window starts: off the window's thread, with what it does and every
//! generation it accepts sent as events, and a Stop that ends it between iterations. After
//! `windowRun.js` and `runNeedle.js` of the JavaScript app. These types cross into TypeScript:
//! `npm run types` writes their definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::gradual_view::{GradualRow, row_of};
use crate::deep_run::{DeepHeldView, DeepLayerView, DeepStepView};
use crate::structural_run::{StructuralRowView, StructuralStepView};
use crate::synthesis_view::{
    GenerationView, SynthLayer, count, finite, generation_of, inner_method_of, layers_of,
    search_of, sensitivity_of,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tf_design::{Design, Layer, Side};
use tf_materials::Catalogs;
use tf_merit::Operand;
use tf_refine::Engine;
use tf_synth::{
    Activity, CandidatePreview, GeRow, Generation, NeedleSettings, Observer, Report, Restart,
    RowInfo, Seed, Seeded, Stop, SynthError, run_needle_in_environments, run_needle_with,
};
use ts_rs::TS;
use web_time::{Duration, Instant};

/// The name of the event every message of a synthesis run is sent under.
pub const EVENT: &str = "synthesis";

/// What the Needle window asks of a run.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct NeedleRunRequest {
    /// The design as the interface holds it, in the shape of a design file, with the definitions
    /// of the materials it and the pool use.
    #[ts(type = "unknown")]
    pub design: Value,
    /// The merit rows to fit, as the design file holds them, when they are not the design's own.
    #[ts(type = "unknown")]
    pub operands: Option<Value>,
    /// The ids of the materials a needle may be made of.
    pub pool: Vec<String>,
    /// The most layers a side may grow to.
    pub max_layers: u32,
    /// The merit at which the run stops; none stops it at its first accepted generation.
    pub target_merit: Option<f64>,
    /// The thickness step that probes each position, nm.
    pub delta_nm: f64,
    /// The thinnest a needle goes in, and the thinnest any layer may get, nm.
    pub min_thickness_nm: f64,
    /// The refinement iterations after each insertion.
    pub refine_iterations: u32,
    /// The method that refines the stack after each insertion.
    pub inner_method: String,
    /// How many batches of candidates a cycle refines: `fast`, `balanced` or `thorough`.
    pub candidate_search: String,
    /// How weak a candidate may be, beside the strongest, and still be tried: `off`, `light`,
    /// `medium` or `aggressive`.
    pub sensitivity: String,
    /// How many candidates are refined as one batch; the answer depends on it.
    pub batch_size: u32,
    /// The best merit of the generations the run carries on from, none for a run of its own.
    pub merit_before: Option<f64>,
    /// Starting designs to refine first, the run beginning from the best of them.
    #[serde(default)]
    pub seeds: Vec<SeedRequest>,
}

/// A starting design: the layers of both coatings, as a design file holds them.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SeedRequest {
    pub name: String,
    #[ts(type = "unknown[]")]
    pub front_layers: Vec<Value>,
    #[ts(type = "unknown[]")]
    pub back_layers: Vec<Value>,
}

impl SeedRequest {
    pub(crate) fn seed(&self) -> Result<Seed, AppError> {
        let layers = |list: &[Value]| -> Result<Vec<Layer>, AppError> {
            list.iter()
                .map(|layer| {
                    serde_json::from_value(layer.clone()).map_err(|e| AppError::BadSetting {
                        name: "seeds".into(),
                        value: e.to_string(),
                    })
                })
                .collect()
        };
        Ok(Seed {
            name: self.name.clone(),
            front_layers: layers(&self.front_layers)?,
            back_layers: layers(&self.back_layers)?,
        })
    }
}

impl NeedleRunRequest {
    /// The design of the request, read as a design file is, resolving the materials its ids name
    /// against `catalogs` as well.
    pub fn design(&self, catalogs: Option<Arc<Catalogs>>) -> Result<Design, AppError> {
        let mut design = Design::from_json(&self.design.to_string())?;
        design.catalogs = catalogs;
        Ok(design)
    }

    /// The rows asked for: the ones sent, or the design's own.
    pub fn rows(&self, design: &Design) -> Vec<Operand> {
        match &self.operands {
            Some(Value::Array(rows)) => rows.iter().map(Operand::from_value).collect(),
            Some(_) => Vec::new(),
            None => Operand::rows_of(design),
        }
    }

    /// The settings of the run, refused by name where one is not a value it takes.
    pub fn settings(&self) -> Result<NeedleSettings, AppError> {
        Ok(NeedleSettings {
            max_layers: self.max_layers as usize,
            target_merit: self.target_merit.unwrap_or(f64::INFINITY),
            delta_nm: self.delta_nm,
            d_min_nm: self.min_thickness_nm,
            refine_iterations: self.refine_iterations as usize,
            inner_method: inner_method_of(&self.inner_method)?,
            max_batches: search_of(&self.candidate_search)?,
            batch_size: self.batch_size as usize,
            threads: self.batch_size as usize,
            sensitivity_floor: sensitivity_of(&self.sensitivity)?,
            merit_before: self.merit_before.unwrap_or(f64::INFINITY),
            seeds: self
                .seeds
                .iter()
                .map(SeedRequest::seed)
                .collect::<Result<_, _>>()?,
        })
    }
}

/// What a run is doing, as the status line says it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ActivityView {
    /// `scanning`, `refiningCandidates`, `rescueTrying`, `smartSeeding`, `seedKeptBulk`,
    /// `seedRefining`, `geScanning`, `freeing`, `perturbing` or `consolidating`.
    pub id: String,
    /// How many candidates, thicker copies or starting designs are being refined.
    pub count: Option<u32>,
    /// `front` or `back`, where both coatings are scanned.
    pub side: Option<String>,
}

/// One message of a run. A merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SynthesisEvent {
    /// The run has started.
    Started { run: u32 },
    /// The run began new work: `phase` is `scanning` or `refining`.
    Activity {
        run: u32,
        phase: String,
        activity: ActivityView,
    },
    /// An in-flight candidate, before the run decides whether to accept it.
    CandidatePreview {
        run: u32,
        front_layers: Vec<SynthLayer>,
        back_layers: Vec<SynthLayer>,
        merit: Option<f64>,
        optical_merit: Option<f64>,
    },
    /// A generation was accepted, or the closing row of the final winner was recorded.
    Generation {
        run: u32,
        generation: GenerationView,
    },
    /// The run chose the design it begins from among its seeds.
    Seeded {
        run: u32,
        merit: Option<f64>,
        front_layers: Vec<SynthLayer>,
        back_layers: Vec<SynthLayer>,
    },
    /// A history row of a gradual evolution run, new or, with `replaces_last`, the last row again
    /// refined further. `layer_count` and `best_merit` are the readout that goes with it.
    Row {
        run: u32,
        row: GradualRow,
        replaces_last: bool,
        layer_count: u32,
        best_merit: Option<f64>,
        optical_merit: Option<f64>,
    },
    /// A gradual evolution run moved to another design; a readout it does not move is null.
    Reported {
        run: u32,
        front_layers: Vec<SynthLayer>,
        back_layers: Vec<SynthLayer>,
        merit: Option<f64>,
        optical_merit: Option<f64>,
        best_merit: Option<f64>,
        best_optical_merit: Option<f64>,
        layer_count: Option<u32>,
        steps: Option<u32>,
    },
    /// The run left a stall for a copy of the design `factor` times as thick, `total_nm` of film
    /// in all.
    Restarted {
        run: u32,
        factor: f64,
        total_nm: f64,
        merit: Option<f64>,
        front_layers: Vec<SynthLayer>,
        back_layers: Vec<SynthLayer>,
    },
    /// What a structural run does or finds as it goes.
    StructuralStep {
        run: u32,
        step: StructuralStepView,
    },
    /// A history row of a structural run.
    StructuralRow {
        run: u32,
        row: StructuralRowView,
    },
    /// A structural run that ended on its own. `end` is `maxIter`, `iterationCap`, `target`,
    /// `patience` (with `patience`, the iterations without a new best it waited), `budget`,
    /// `layerCap`, `noMutation` or `refineFailed` (with the refinement's error in `error`, and no
    /// layers).
    StructuralFinished {
        run: u32,
        completed: bool,
        end: String,
        merit: Option<f64>,
        optical_merit: Option<f64>,
        front_layers: Option<Vec<SynthLayer>>,
        back_layers: Option<Vec<SynthLayer>>,
        iterations: u32,
        reheats: u32,
        seed: u32,
        patience: Option<u32>,
        error: Option<String>,
    },
    /// What a deep synthesis run does or finds as it goes, with the best design within the layer
    /// cap the run holds at that moment.
    DeepStep {
        run: u32,
        step: DeepStepView,
        run_best: Option<DeepHeldView>,
    },
    /// A deep synthesis run that ended on its own or on a Stop. `end` is `done`, `noDesign` (no
    /// design within the layer cap) or `stopped`; `merit` and `layers` are the best design within
    /// the cap, and `parts`, `start` and `search` say what the run did.
    DeepFinished {
        run: u32,
        completed: bool,
        end: String,
        merit: Option<f64>,
        layers: Option<Vec<DeepLayerView>>,
        seed: u32,
        #[ts(type = "unknown")]
        parts: serde_json::Value,
        #[ts(type = "unknown")]
        start: serde_json::Value,
        #[ts(type = "unknown")]
        search: serde_json::Value,
    },
    /// The run is over. `end` is `maxLayers`, `needleOptimal`, `target`, `stopped`, `noOperands`,
    /// `noMaterials` or `failed` (with `error`). `layers` are the design a completed run ends on,
    /// none where it ended with nothing grown.
    Finished {
        run: u32,
        completed: bool,
        end: String,
        merit: Option<f64>,
        optical_merit: Option<f64>,
        front_layers: Option<Vec<SynthLayer>>,
        back_layers: Option<Vec<SynthLayer>>,
        /// The forced steps and freed layers of a gradual evolution run.
        steps: Option<u32>,
        error: Option<String>,
    },
}

/// Where the events of a run go.
pub trait Sink: Send + Sync {
    fn send(&self, event: SynthesisEvent);
}

#[cfg(not(target_arch = "wasm32"))]
impl<R: tauri::Runtime> Sink for tauri::AppHandle<R> {
    fn send(&self, event: SynthesisEvent) {
        use tauri::Emitter;
        let _ = self.emit(EVENT, event);
    }
}

/// Sends what a run tells to the sink.
pub(crate) struct Reporter<'a> {
    run: u32,
    sink: &'a dyn Sink,
    last_preview: Mutex<Option<Instant>>,
}

impl<'a> Reporter<'a> {
    pub(crate) fn new(run: u32, sink: &'a dyn Sink) -> Self {
        Self {
            run,
            sink,
            last_preview: Mutex::new(None),
        }
    }
}

impl CandidatePreview for Reporter<'_> {
    fn iteration(&self, start: &Design, engine: &Engine) {
        let Ok(mut last) = self.last_preview.try_lock() else {
            return;
        };
        if last
            .as_ref()
            .is_some_and(|at| at.elapsed() < Duration::from_millis(100))
        {
            return;
        }
        *last = Some(Instant::now());
        let design = engine.design(start);
        self.sink.send(SynthesisEvent::CandidatePreview {
            run: self.run,
            front_layers: layers_of(&design.front_layers),
            back_layers: layers_of(&design.back_layers),
            merit: finite(engine.merit()),
            optical_merit: finite(engine.optical_merit()),
        });
    }
}

/// The message that tells a run began ctivity.
fn activity_event(run: u32, activity: &Activity) -> SynthesisEvent {
    let label = |side: &Option<Side>| {
        side.map(|side| match side {
            Side::Front => "front",
            Side::Back => "back",
        })
        .map(str::to_string)
    };
    let (phase, id, number, side) = match activity {
        Activity::Scanning { side } => ("scanning", "scanning", None, label(side)),
        Activity::RefiningCandidates { count: n, side } => (
            "refining",
            "refiningCandidates",
            Some(count(*n)),
            label(side),
        ),
        Activity::RescueTrying { count: n } => ("refining", "rescueTrying", Some(count(*n)), None),
        Activity::SmartSeeding { count: n } => ("refining", "smartSeeding", Some(count(*n)), None),
        Activity::SeedKeptBulk => ("refining", "seedKeptBulk", None, None),
        Activity::SeedRefining => ("refining", "seedRefining", None, None),
        Activity::ForcedScanning => ("scanning", "geScanning", None, None),
        Activity::Freeing => ("refining", "freeing", None, None),
        Activity::Perturbing => ("refining", "perturbing", None, None),
        Activity::Consolidating => ("refining", "consolidating", None, None),
    };
    SynthesisEvent::Activity {
        run,
        phase: phase.into(),
        activity: ActivityView {
            id: id.into(),
            count: number,
            side,
        },
    }
}

impl Observer for Reporter<'_> {
    fn activity(&mut self, activity: &Activity) {
        self.sink.send(activity_event(self.run, activity));
    }

    fn candidate_preview(&self) -> Option<&dyn CandidatePreview> {
        Some(self)
    }

    fn row(&mut self, row: &GeRow, info: &RowInfo) {
        self.sink.send(SynthesisEvent::Row {
            run: self.run,
            row: row_of(row),
            replaces_last: info.replaces_last,
            layer_count: count(info.layer_count),
            best_merit: finite(info.best_merit),
            optical_merit: info.optical_merit.and_then(finite),
        });
    }

    fn reported(&mut self, report: &Report) {
        self.sink.send(SynthesisEvent::Reported {
            run: self.run,
            front_layers: layers_of(&report.front_layers),
            back_layers: layers_of(&report.back_layers),
            merit: finite(report.merit),
            optical_merit: report.optical_merit.and_then(finite),
            best_merit: report.best_merit.and_then(finite),
            best_optical_merit: report.best_optical_merit.and_then(finite),
            layer_count: report.layer_count.map(count),
            steps: report.steps.map(count),
        });
    }

    fn generation(&mut self, generation: &Generation) {
        self.sink.send(SynthesisEvent::Generation {
            run: self.run,
            generation: generation_of(generation),
        });
    }

    fn seeded(&mut self, seeded: &Seeded) {
        self.sink.send(SynthesisEvent::Seeded {
            run: self.run,
            merit: finite(seeded.merit),
            front_layers: layers_of(&seeded.front_layers),
            back_layers: layers_of(&seeded.back_layers),
        });
    }

    fn restarted(&mut self, restart: &Restart) {
        self.sink.send(SynthesisEvent::Restarted {
            run: self.run,
            factor: restart.factor,
            total_nm: restart.total_nm,
            merit: finite(restart.merit),
            front_layers: layers_of(&restart.front_layers),
            back_layers: layers_of(&restart.back_layers),
        });
    }
}

/// The end of a run that has no answer: its reason, and the error where it failed.
pub(crate) fn without_answer(run: u32, end: &str, error: Option<String>) -> SynthesisEvent {
    SynthesisEvent::Finished {
        run,
        completed: false,
        end: end.into(),
        merit: None,
        optical_merit: None,
        front_layers: None,
        back_layers: None,
        steps: None,
        error,
    }
}

/// Runs the needle optimization of `request` as run `run` and sends its events to `sink`, the
/// last of them the one that says how it ended. The design is not changed: the interface applies
/// the layers of the generations it is told of and those the run ends on.
pub fn execute(
    run: u32,
    request: &NeedleRunRequest,
    catalogs: Option<Arc<Catalogs>>,
    cancel: &AtomicBool,
    sink: &dyn Sink,
) {
    sink.send(SynthesisEvent::Started { run });
    let outcome = request.design(catalogs).and_then(|design| {
        let rows = crate::automation::synthesis_rows(&design, request.rows(&design));
        let settings = request.settings()?;
        let mut reporter = Reporter::new(run, sink);
        let stop = Stop::when(cancel);
        if let Some(environments) = crate::automation::synthesis_environments(&design) {
            return Ok(run_needle_in_environments(
                &design, &rows, &request.pool, &settings, environments, stop, &mut reporter,
            )?);
        }
        Ok(run_needle_with(&design, &rows, &request.pool, &settings, stop, &mut reporter)?)
    });
    let event = match outcome {
        Ok(out) => SynthesisEvent::Finished {
            run,
            completed: true,
            end: out.end.name().into(),
            merit: out.merit.and_then(finite),
            optical_merit: out.optical_merit.and_then(finite),
            front_layers: out.design.as_ref().map(|d| layers_of(&d.front_layers)),
            back_layers: out.design.as_ref().map(|d| layers_of(&d.back_layers)),
            steps: None,
            error: None,
        },
        Err(AppError::Synth(SynthError::Stopped)) => without_answer(run, "stopped", None),
        Err(AppError::Synth(SynthError::NoRows)) => without_answer(run, "noOperands", None),
        Err(AppError::Synth(SynthError::NoMaterials)) => without_answer(run, "noMaterials", None),
        Err(error) => without_answer(run, "failed", Some(error.to_string())),
    };
    sink.send(event);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::refinement_run::RunRegistry;
    use serde_json::json;
    use std::sync::Mutex;
    use tf_design::Layer;

    #[derive(Default)]
    struct Collector(Mutex<Vec<SynthesisEvent>>);

    impl Sink for Collector {
        fn send(&self, event: SynthesisEvent) {
            self.0.lock().unwrap().push(event);
        }
    }

    fn request() -> NeedleRunRequest {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        NeedleRunRequest {
            design: serde_json::to_value(&design).unwrap(),
            operands: None,
            pool: vec!["builtin:MgF2".into(), "builtin:TiO2".into()],
            max_layers: 3,
            target_merit: Some(1e-6),
            delta_nm: 0.5,
            min_thickness_nm: 1.0,
            refine_iterations: 12,
            inner_method: "trust-region".into(),
            candidate_search: "balanced".into(),
            sensitivity: "off".into(),
            batch_size: 3,
            merit_before: None,
            seeds: Vec::new(),
        }
    }

    fn run_of(request: &NeedleRunRequest, cancel: &AtomicBool) -> Vec<SynthesisEvent> {
        let sink = Collector::default();
        execute(4, request, None, cancel, &sink);
        sink.0.into_inner().unwrap()
    }

    #[test]
    fn a_run_tells_what_it_does_and_every_generation_and_ends() {
        let events = run_of(&request(), &AtomicBool::new(false));
        assert!(matches!(
            events.first(),
            Some(SynthesisEvent::Started { run: 4 })
        ));
        assert!(matches!(
            events[1],
            SynthesisEvent::Activity { ref phase, .. } if phase == "scanning"
        ));
        let preview = events.iter().position(|event| matches!(
            event,
            SynthesisEvent::CandidatePreview { run: 4, front_layers, merit: Some(_), optical_merit: Some(_), .. }
                if front_layers.len() > 1
        )).expect("candidate preview");
        assert!(
            events[..preview]
                .iter()
                .all(|e| !matches!(e, SynthesisEvent::Generation { .. }))
        );
        let generations = events
            .iter()
            .filter(|e| matches!(e, SynthesisEvent::Generation { .. }))
            .count();
        assert!(generations >= 1);
        let Some(SynthesisEvent::Finished {
            completed,
            end,
            merit,
            front_layers,
            error,
            ..
        }) = events.last()
        else {
            panic!("the last message is not the end: {:?}", events.last());
        };
        assert!(*completed && error.is_none());
        assert_eq!(end, "maxLayers");
        assert!(merit.unwrap() < 5e-3);
        let layers = front_layers.as_ref().expect("the layers the run ends on");
        assert!(layers.len() > 1 && layers.iter().all(|l| l.id.is_some()));
    }

    #[test]
    fn a_stop_ends_the_run_and_a_failure_says_why() {
        let events = run_of(&request(), &AtomicBool::new(true));
        let Some(SynthesisEvent::Finished { completed, end, .. }) = events.last() else {
            panic!("no end");
        };
        assert!(!completed);
        assert_eq!(end, "stopped");

        let mut none = request();
        none.pool = Vec::new();
        let events = run_of(&none, &AtomicBool::new(false));
        let Some(SynthesisEvent::Finished { end, .. }) = events.last() else {
            panic!("no end");
        };
        assert_eq!(end, "noMaterials");

        let mut bad = request();
        bad.inner_method = "de".into();
        let events = run_of(&bad, &AtomicBool::new(false));
        let Some(SynthesisEvent::Finished { end, error, .. }) = events.last() else {
            panic!("no end");
        };
        assert_eq!(end, "failed");
        assert_eq!(
            error.as_deref(),
            Some("de is not a value the setting innerMethod takes.")
        );
    }

    #[test]
    fn a_target_that_is_none_stops_at_the_first_generation() {
        let mut first = request();
        first.target_merit = None;
        first.max_layers = 6;
        let events = run_of(&first, &AtomicBool::new(false));
        let Some(SynthesisEvent::Finished { end, .. }) = events.last() else {
            panic!("no end");
        };
        assert_eq!(end, "target");
    }

    #[test]
    fn a_run_with_seeds_begins_from_the_best_refined_one() {
        let mut seeded = request();
        seeded.seeds = vec![
            SeedRequest {
                name: "current".into(),
                front_layers: vec![
                    json!({ "id": "a", "material": "builtin:MgF2", "thickness": 100.0 }),
                ],
                back_layers: Vec::new(),
            },
            SeedRequest {
                name: "quarter wave".into(),
                front_layers: vec![
                    json!({ "id": "b", "material": "builtin:MgF2", "thickness": 99.0 }),
                ],
                back_layers: Vec::new(),
            },
        ];
        let events = run_of(&seeded, &AtomicBool::new(false));
        assert!(events.iter().any(|e| matches!(
            e,
            SynthesisEvent::Activity { activity, .. }
                if activity.id == "smartSeeding" && activity.count == Some(2)
        )));
        let Some(SynthesisEvent::Seeded {
            merit,
            front_layers,
            ..
        }) = events
            .iter()
            .find(|e| matches!(e, SynthesisEvent::Seeded { .. }))
        else {
            panic!("no seed was chosen");
        };
        assert!(merit.unwrap() < 0.1);
        assert_eq!(front_layers.len(), 1);
        assert!(matches!(
            events.last(),
            Some(SynthesisEvent::Finished {
                completed: true,
                ..
            })
        ));

        let mut bad = request();
        bad.seeds = vec![SeedRequest {
            name: "broken".into(),
            front_layers: vec![json!("not a layer")],
            back_layers: Vec::new(),
        }];
        assert!(bad.settings().is_err());
    }

    #[test]
    fn a_run_is_known_to_the_registry_until_it_closes() {
        let runs = RunRegistry::default();
        let (run, flag) = runs.open();
        assert!(runs.stop(run));
        assert!(flag.load(std::sync::atomic::Ordering::Relaxed));
        runs.close(run);
        assert!(!runs.stop(run));
    }
}
