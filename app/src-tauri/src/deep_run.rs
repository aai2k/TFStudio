//! The deep synthesis run the Deep Synthesis window starts: off the window's thread, with its phases,
//! gradual evolution steps, search rounds and every new best design sent as events, and a Stop that
//! ends it at its next batch of jobs. The events are those of [`crate::synthesis_run`]. These types
//! cross into TypeScript: `npm run types` writes their definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::synthesis_run::{Sink, SynthesisEvent, without_answer};
use crate::synthesis_view::{count, finite};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::Operand;
use tf_synth::{
    DeepEvent, DeepMethod, DeepObserver, DeepOutcome, DeepSettings, Held, Parts, SearchStats, Stop,
    SynthError, run_deep_synthesis_in_environments, run_deep_synthesis_with,
};
use ts_rs::TS;

/// What the Deep Synthesis window asks of a run.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DeepRunRequest {
    /// The design as the interface holds it, in the shape of a design file, with the definitions
    /// of the materials it and the pool use.
    #[ts(type = "unknown")]
    pub design: Value,
    /// Every enabled merit row, as the design file holds them, when they are not the design's own.
    #[ts(type = "unknown")]
    pub operands: Option<Value>,
    /// The ids of the materials the run may build the coating from.
    pub pool: Vec<String>,
    /// The thinnest a layer may be, nm; 0 is a run without a floor.
    pub min_thickness_nm: f64,
    /// The thickest a layer may be, nm; none for no limit.
    pub max_thickness_nm: Option<f64>,
    pub max_layers: u32,
    pub seed: u32,
    /// How many jobs run side by side; the answer does not depend on it.
    pub threads: u32,
}

impl DeepRunRequest {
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
    pub fn settings(&self) -> Result<DeepSettings, AppError> {
        let bad = |name: &str, value: String| AppError::BadSetting {
            name: name.into(),
            value,
        };
        if !(self.min_thickness_nm.is_finite() && self.min_thickness_nm >= 0.0) {
            return Err(bad("minThicknessNm", self.min_thickness_nm.to_string()));
        }
        if self.max_layers == 0 {
            return Err(bad("maxLayers", self.max_layers.to_string()));
        }
        if self.threads == 0 {
            return Err(bad("threads", self.threads.to_string()));
        }
        Ok(DeepSettings {
            d_min_nm: self.min_thickness_nm,
            d_max_nm: self.max_thickness_nm.unwrap_or(f64::INFINITY),
            max_layers: self.max_layers as usize,
            seed: self.seed,
            threads: self.threads as usize,
            method: DeepMethod::DEFAULT,
            ..DeepSettings::default()
        })
    }
}

/// A layer of a design the run reports, as the window keeps the engine's layers.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DeepLayerView {
    pub material: String,
    /// nm.
    pub thickness: f64,
}

/// A design with its merit; a merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DeepHeldView {
    pub layers: Vec<DeepLayerView>,
    pub mf: Option<f64>,
}

fn layers_of(layers: &[tf_synth::Film]) -> Vec<DeepLayerView> {
    layers
        .iter()
        .map(|l| DeepLayerView {
            material: l.material.clone(),
            thickness: l.thickness,
        })
        .collect()
}

fn held_of(held: &Held) -> DeepHeldView {
    DeepHeldView {
        layers: layers_of(&held.layers),
        mf: finite(held.mf),
    }
}

/// What the run tells as it goes.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum DeepStepView {
    /// The run is under way: its seed, the rounds its search runs and the parts of the method it
    /// uses.
    Started {
        seed: u32,
        rounds: u32,
        #[ts(type = "unknown")]
        parts: Value,
    },
    /// A phase begins: `comb`, `ge`, `refine`, `trim` or `search`.
    Phase { phase: String },
    /// Gradual evolution took a step.
    GeStep {
        step: u32,
        layers: Vec<DeepLayerView>,
        mf: Option<f64>,
    },
    /// A round of the search ended.
    Round {
        round: u32,
        incumbent: DeepHeldView,
        best: DeepHeldView,
        accepted: u32,
    },
    /// The search found a new best design, by the destroy and the repair named.
    Best {
        round: u32,
        layers: Vec<DeepLayerView>,
        mf: Option<f64>,
        destroy: String,
        repair: String,
    },
    /// The run moved to a denser sampling grid; its best design has this merit on it.
    Regrid { best_mf: Option<f64> },
}

fn step_of(event: &DeepEvent) -> DeepStepView {
    match event {
        DeepEvent::Phase(phase) => DeepStepView::Phase {
            phase: phase.name().into(),
        },
        DeepEvent::GeStep { step, layers, mf } => DeepStepView::GeStep {
            step: count(*step),
            layers: layers_of(layers),
            mf: finite(*mf),
        },
        DeepEvent::Round {
            round,
            incumbent,
            best,
            accepted,
            ..
        } => DeepStepView::Round {
            round: count(*round),
            incumbent: held_of(incumbent),
            best: held_of(best),
            accepted: count(*accepted),
        },
        DeepEvent::Best {
            round,
            layers,
            mf,
            destroy,
            repair,
        } => DeepStepView::Best {
            round: count(*round),
            layers: layers_of(layers),
            mf: finite(*mf),
            destroy: (*destroy).into(),
            repair: (*repair).into(),
        },
        DeepEvent::Regrid { best_mf } => DeepStepView::Regrid {
            best_mf: best_mf.and_then(finite),
        },
    }
}

/// The parts of the method a run uses, as the window reads them.
fn parts_json(parts: &Parts) -> Value {
    json!({
        "refine": {
            "engine": "trust-region",
            "model": if parts.refine.newton { "newton" } else { "gaussNewton" },
            "why": parts.refine.why,
        },
        "halfWave": { "on": parts.half_wave_on, "why": parts.half_wave_why, "passPoints": parts.pass_points },
        "comb": { "on": parts.comb_on, "why": parts.comb_why, "passRuns": parts.pass_runs },
        "pairs": { "on": parts.pairs_on, "why": parts.pairs_why },
    })
}

fn search_json(stats: &SearchStats) -> Value {
    let mut bests = serde_json::Map::new();
    for (name, n) in &stats.new_bests {
        bests.insert((*name).into(), json!(n));
    }
    json!({
        "rounds": stats.rounds, "children": stats.children, "accepted": stats.accepted,
        "restarted": stats.restarted, "returned": stats.returned, "repeats": stats.repeats,
        "stalled": stats.stalled, "since": stats.since, "newBests": bests,
        "weights": { "destroy": stats.destroy_weights, "repair": stats.repair_weights },
    })
}

fn start_json(outcome: &DeepOutcome) -> Value {
    let Some(start) = &outcome.start else {
        return Value::Null;
    };
    json!({
        "kind": start.kind.name(), "mf": finite(start.mf), "n": start.layers, "steps": start.steps,
        "reason": start.reason.map(|r| r.name()),
        "comb": start.comb.map(|(mf, n)| json!({ "mf": finite(mf), "n": n })),
        "trimmedFrom": start.trimmed_from,
    })
}

/// Sends what a run tells to the sink.
struct Reporter<'a> {
    run: u32,
    seed: u32,
    rounds: u32,
    sink: &'a dyn Sink,
}

impl DeepObserver for Reporter<'_> {
    fn started(&mut self, parts: &Parts) {
        self.sink.send(SynthesisEvent::DeepStep {
            run: self.run,
            step: DeepStepView::Started {
                seed: self.seed,
                rounds: self.rounds,
                parts: parts_json(parts),
            },
            run_best: None,
        });
    }

    fn event(&mut self, event: &DeepEvent, best: Option<&Held>) {
        self.sink.send(SynthesisEvent::DeepStep {
            run: self.run,
            step: step_of(event),
            run_best: best.map(held_of),
        });
    }
}

fn finished(run: u32, outcome: DeepOutcome) -> SynthesisEvent {
    let end = if outcome.stopped {
        "stopped"
    } else if outcome.best.is_none() {
        "noDesign"
    } else {
        "done"
    };
    SynthesisEvent::DeepFinished {
        run,
        completed: !outcome.stopped,
        end: end.into(),
        merit: outcome.best.as_ref().and_then(|b| finite(b.mf)),
        layers: outcome.best.as_ref().map(|b| layers_of(&b.layers)),
        seed: outcome.seed,
        parts: parts_json(&outcome.parts),
        start: start_json(&outcome),
        search: outcome.search.as_ref().map_or(Value::Null, search_json),
    }
}

/// Runs the deep synthesis of `request` as run `run` and sends its events to `sink`, the last of
/// them the one that says how it ended. The design is not changed: the interface applies the
/// designs it is told of and the layers the run ends on.
pub fn execute(
    run: u32,
    request: &DeepRunRequest,
    catalogs: Option<Arc<Catalogs>>,
    cancel: &AtomicBool,
    sink: &dyn Sink,
) {
    execute_with_method(run, request, catalogs, cancel, sink, DeepMethod::DEFAULT);
}

pub(crate) fn execute_with_method(
    run: u32,
    request: &DeepRunRequest,
    catalogs: Option<Arc<Catalogs>>,
    cancel: &AtomicBool,
    sink: &dyn Sink,
    method: DeepMethod,
) {
    sink.send(SynthesisEvent::Started { run });
    let outcome = request.design(catalogs).and_then(|design| {
        let rows = crate::automation::synthesis_rows(&design, request.rows(&design));
        let settings = DeepSettings {
            method,
            ..request.settings()?
        };
        let mut reporter = Reporter {
            run,
            seed: settings.seed,
            rounds: count(settings.method.search.rounds),
            sink,
        };
        let stop = Stop::when(cancel);
        if let Some(environments) = crate::automation::synthesis_environments(&design) {
            return Ok(run_deep_synthesis_in_environments(
                &design, &rows, &request.pool, &settings, environments, stop, &mut reporter,
            )?);
        }
        Ok(run_deep_synthesis_with(
            &design,
            &rows,
            &request.pool,
            &settings,
            stop,
            &mut reporter,
        )?)
    });
    let event = match outcome {
        Ok(out) => finished(run, out),
        Err(AppError::Synth(SynthError::Stopped)) => without_answer(run, "stopped", None),
        Err(AppError::Synth(SynthError::NoRows)) => without_answer(run, "noOperands", None),
        Err(AppError::Synth(SynthError::NoMaterials)) => without_answer(run, "noMaterials", None),
        Err(AppError::Synth(SynthError::Locked)) => without_answer(run, "locked", None),
        Err(error) => without_answer(run, "failed", Some(error.to_string())),
    };
    sink.send(event);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use tf_design::Layer;

    #[derive(Default)]
    struct Collector(Mutex<Vec<SynthesisEvent>>);

    impl Sink for Collector {
        fn send(&self, event: SynthesisEvent) {
            self.0.lock().unwrap().push(event);
        }
    }

    fn request() -> DeepRunRequest {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:SiO2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        DeepRunRequest {
            design: serde_json::to_value(&design).unwrap(),
            operands: None,
            pool: vec!["builtin:SiO2".into(), "builtin:TiO2".into()],
            min_thickness_nm: 10.0,
            max_thickness_nm: None,
            max_layers: 3,
            seed: 5,
            threads: 2,
        }
    }

    fn run_of(request: &DeepRunRequest, cancel: &AtomicBool) -> Vec<SynthesisEvent> {
        let sink = Collector::default();
        execute(3, request, None, cancel, &sink);
        sink.0.into_inner().unwrap()
    }

    #[test]
    fn a_run_tells_its_phases_and_how_it_ends() {
        let events = run_of(&request(), &AtomicBool::new(false));
        assert!(matches!(
            events.first(),
            Some(SynthesisEvent::Started { run: 3 })
        ));
        let phases: Vec<&str> = events
            .iter()
            .filter_map(|e| match e {
                SynthesisEvent::DeepStep {
                    step: DeepStepView::Phase { phase },
                    ..
                } => Some(phase.as_str()),
                _ => None,
            })
            .collect();
        assert_eq!(phases.first(), Some(&"refine"));
        assert_eq!(phases.last(), Some(&"search"));
        let Some(SynthesisEvent::DeepFinished {
            completed,
            end,
            merit,
            layers,
            seed,
            parts,
            ..
        }) = events.last()
        else {
            panic!("the last message is not the end: {:?}", events.last());
        };
        assert!(*completed);
        assert_eq!((end.as_str(), *seed), ("done", 5));
        assert!(merit.is_some_and(|m| m < 0.04));
        assert!(
            layers
                .as_ref()
                .is_some_and(|l| !l.is_empty() && l.len() <= 3)
        );
        assert_eq!(parts["pairs"]["on"], json!(true));
        assert_eq!(parts["refine"]["model"], json!("newton"));
    }

    #[test]
    fn a_stop_ends_the_run_on_what_it_has_and_a_bad_request_is_named() {
        let events = run_of(&request(), &AtomicBool::new(true));
        let Some(SynthesisEvent::DeepFinished { completed, end, .. }) = events.last() else {
            panic!("no end");
        };
        assert!(!completed);
        assert_eq!(end, "stopped");

        let mut bad = request();
        bad.threads = 0;
        let events = run_of(&bad, &AtomicBool::new(false));
        let Some(SynthesisEvent::Finished { end, error, .. }) = events.last() else {
            panic!("no end");
        };
        assert_eq!(end, "failed");
        assert_eq!(
            error.as_deref(),
            Some("0 is not a value the setting threads takes.")
        );

        let mut empty = request();
        empty.pool = Vec::new();
        let events = run_of(&empty, &AtomicBool::new(false));
        assert!(
            matches!(events.last(), Some(SynthesisEvent::Finished { end, .. }) if end == "noMaterials")
        );
    }
}
