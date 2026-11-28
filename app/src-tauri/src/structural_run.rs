//! The structural run the Structural Optimizer window starts: off the window's thread, with what
//! it does, every history row and every best design it finds sent as events, and a Stop that ends
//! it between iterations of a refinement. The events are those of [`crate::synthesis_run`]. These
//! types cross into TypeScript: `npm run types` writes their definitions to
//! `app/src/backend/types/`.

use crate::error::AppError;
use crate::synthesis_run::{Sink, SynthesisEvent, without_answer};
use crate::synthesis_view::{SynthLayer, count, finite, inner_method_of, layers_of};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Duration;
use tf_design::{Design, Layer, Side};
use tf_materials::Catalogs;
use tf_merit::Operand;
use tf_synth::{
    History, MUTATIONS, Mutation, Shown, Stop, StructuralActivity, StructuralObserver,
    StructuralRow, StructuralSeed, StructuralSettings, StructuralStep, SynthError,
    run_structural_in_environments, run_structural_with,
};
use ts_rs::TS;

/// A starting design: the layers of the coating the run works on, as a design file holds them.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct StructuralSeedRequest {
    pub name: String,
    #[ts(type = "unknown[]")]
    pub layers: Vec<Value>,
}

/// The history a run goes on from, for a window that keeps one across runs.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct StructuralHistory {
    /// The generation number of the last row.
    pub generation: u32,
    /// Whether the history has rows, so that the starting design's row is the next generation.
    pub has_rows: bool,
    /// The time of the last row, ms.
    pub elapsed_ms: f64,
    /// The iteration of the last trend point.
    pub trend_iteration: u32,
}

/// What the Structural Optimizer window asks of a run.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct StructuralRunRequest {
    /// The design as the interface holds it, in the shape of a design file, with the definitions
    /// of the materials it and the pool use.
    #[ts(type = "unknown")]
    pub design: Value,
    /// Every enabled merit row, the thickness limits included, as the design file holds them,
    /// when they are not the design's own.
    #[ts(type = "unknown")]
    pub operands: Option<Value>,
    /// The ids of the materials a proposal may add.
    pub pool: Vec<String>,
    pub max_iterations: u32,
    /// The merit at which the run stops.
    pub target_merit: f64,
    /// The starting temperature, as a relative rise in merit.
    pub temperature: f64,
    /// How far a perturb moves a thickness, as a share of it.
    pub jitter: f64,
    pub refine_iterations: u32,
    /// The thinnest a layer may be, nm.
    pub min_thickness_nm: f64,
    /// The thickest a layer may be, nm; none for no limit.
    pub max_thickness_nm: Option<f64>,
    /// The thickest a randomly added layer starts at, nm.
    pub add_max_nm: f64,
    pub max_layers: u32,
    /// The mutations that may be proposed: `add`, `remove`, `split`, `merge` or `perturb`.
    pub kinds: Vec<String>,
    pub deep_search: bool,
    /// The time after which deep search ends, ms; none for no limit.
    pub deep_budget_ms: Option<f64>,
    pub seed: u32,
    /// The method that refines each proposal.
    pub inner_method: String,
    /// How many proposals each iteration refines at once; the answer depends on it.
    pub threads: u32,
    /// Starting designs to refine first, the run beginning from the best of them.
    #[serde(default)]
    pub seeds: Vec<StructuralSeedRequest>,
    #[serde(default)]
    pub history: StructuralHistory,
}

impl StructuralRunRequest {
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
    pub fn settings(&self) -> Result<StructuralSettings, AppError> {
        let bad = |name: &str, value: String| AppError::BadSetting {
            name: name.into(),
            value,
        };
        let kinds = self
            .kinds
            .iter()
            .map(|name| Mutation::from_name(name).ok_or_else(|| bad("kinds", name.clone())))
            .collect::<Result<Vec<_>, _>>()?;
        let layers = |list: &[Value]| -> Result<Vec<Layer>, AppError> {
            list.iter()
                .map(|layer| {
                    serde_json::from_value(layer.clone()).map_err(|e| bad("seeds", e.to_string()))
                })
                .collect()
        };
        let seeds = self
            .seeds
            .iter()
            .map(|seed| {
                Ok(StructuralSeed {
                    name: seed.name.clone(),
                    layers: layers(&seed.layers)?,
                })
            })
            .collect::<Result<Vec<_>, AppError>>()?;
        Ok(StructuralSettings {
            max_iterations: self.max_iterations as usize,
            target_merit: self.target_merit,
            temperature: self.temperature,
            jitter: self.jitter,
            refine_iterations: self.refine_iterations as usize,
            d_min_nm: self.min_thickness_nm,
            d_max_nm: self.max_thickness_nm.unwrap_or(f64::INFINITY),
            add_max_nm: self.add_max_nm,
            max_layers: self.max_layers as usize,
            kinds: MUTATIONS
                .into_iter()
                .filter(|k| kinds.contains(k))
                .collect(),
            deep_search: self.deep_search,
            deep_budget: self
                .deep_budget_ms
                .filter(|ms| *ms > 0.0)
                .map(|ms| Duration::from_secs_f64(ms / 1000.0)),
            seed: self.seed,
            method: inner_method_of(&self.inner_method)?,
            threads: self.threads as usize,
            seeds,
            history: History {
                generation: self.history.generation as usize,
                has_rows: self.history.has_rows,
                elapsed: Duration::from_secs_f64(self.history.elapsed_ms.max(0.0) / 1000.0),
                trend_iteration: self.history.trend_iteration as usize,
            },
        })
    }
}

/// A design the run reports, with the merits and the layer count that go with it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ShownView {
    pub front_layers: Vec<SynthLayer>,
    pub back_layers: Vec<SynthLayer>,
    pub merit: Option<f64>,
    pub optical_merit: Option<f64>,
    /// The layers of the coating the run works on.
    pub layers: u32,
}

/// What the run tells as it goes. A merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum StructuralStepView {
    /// What the run is doing: `baseline`, `smartSeeding`, `refining` or `reheat`.
    Activity {
        id: String,
        count: Option<u32>,
    },
    /// The seed the random draws come from.
    Seed {
        seed: u32,
    },
    Iteration {
        iteration: u32,
    },
    Temperature {
        temperature: Option<f64>,
    },
    /// The share of iterations whose move the chain took, null before the first.
    AcceptRate {
        rate: Option<f64>,
    },
    Reheats {
        count: u32,
    },
    /// The starting design the run begins from, refined.
    Started {
        shown: ShownView,
    },
    /// A new best design.
    Best {
        shown: ShownView,
    },
    /// A point of the merit trend.
    Trend {
        iteration: u32,
        current: Option<f64>,
        best: Option<f64>,
        redraw: bool,
    },
}

/// A history row.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct StructuralRowView {
    pub generation: u32,
    pub seed: u32,
    pub merit: Option<f64>,
    pub optical_merit: Option<f64>,
    pub d_merit: Option<f64>,
    /// `front` or `back`.
    pub side: String,
    /// `seed`, `baseline` or the mutation: `add`, `remove`, `split`, `merge` or `perturb`.
    pub kind: String,
    pub layer_count: u32,
    pub total_nm: f64,
    pub elapsed_ms: f64,
    pub inserted: Option<String>,
    pub front_layers: Vec<SynthLayer>,
    pub back_layers: Vec<SynthLayer>,
    /// The layers of the coating the run works on.
    pub layers: Vec<SynthLayer>,
}

fn shown_of(shown: &Shown) -> ShownView {
    ShownView {
        front_layers: layers_of(&shown.front),
        back_layers: layers_of(&shown.back),
        merit: finite(shown.merit),
        optical_merit: shown.optical_merit.and_then(finite),
        layers: count(shown.layers),
    }
}

fn step_of(step: &StructuralStep) -> StructuralStepView {
    match step {
        StructuralStep::Activity(activity) => {
            let (id, number) = match activity {
                StructuralActivity::Baseline => ("baseline", None),
                StructuralActivity::SmartSeeding { count: n } => ("smartSeeding", Some(count(*n))),
                StructuralActivity::Refining { count: n } => ("refining", Some(count(*n))),
                StructuralActivity::Reheating { count: n } => ("reheat", Some(count(*n))),
            };
            StructuralStepView::Activity {
                id: id.into(),
                count: number,
            }
        }
        StructuralStep::Seed(seed) => StructuralStepView::Seed { seed: *seed },
        StructuralStep::Iteration(iteration) => StructuralStepView::Iteration {
            iteration: count(*iteration),
        },
        StructuralStep::Temperature(temperature) => StructuralStepView::Temperature {
            temperature: finite(*temperature),
        },
        StructuralStep::AcceptRate(rate) => StructuralStepView::AcceptRate {
            rate: rate.and_then(finite),
        },
        StructuralStep::Reheats(n) => StructuralStepView::Reheats { count: count(*n) },
        StructuralStep::Started(shown) => StructuralStepView::Started {
            shown: shown_of(shown),
        },
        StructuralStep::Best(shown) => StructuralStepView::Best {
            shown: shown_of(shown),
        },
        StructuralStep::Trend {
            iteration,
            current,
            best,
            redraw,
        } => StructuralStepView::Trend {
            iteration: count(*iteration),
            current: finite(*current),
            best: finite(*best),
            redraw: *redraw,
        },
    }
}

fn row_of(row: &StructuralRow) -> StructuralRowView {
    StructuralRowView {
        generation: count(row.generation),
        seed: row.seed,
        merit: finite(row.merit),
        optical_merit: row.optical_merit.and_then(finite),
        d_merit: row.d_merit.and_then(finite),
        side: match row.side {
            Side::Front => "front",
            Side::Back => "back",
        }
        .into(),
        kind: row.kind.clone(),
        layer_count: count(row.layer_count),
        total_nm: row.total_nm,
        elapsed_ms: row.elapsed.as_secs_f64() * 1000.0,
        inserted: row.inserted.clone(),
        front_layers: layers_of(&row.front),
        back_layers: layers_of(&row.back),
        layers: layers_of(&row.layers),
    }
}

/// Sends what a run tells to the sink.
struct Reporter<'a> {
    run: u32,
    sink: &'a dyn Sink,
}

impl StructuralObserver for Reporter<'_> {
    fn step(&mut self, step: &StructuralStep) {
        self.sink.send(SynthesisEvent::StructuralStep {
            run: self.run,
            step: step_of(step),
        });
    }

    fn row(&mut self, row: &StructuralRow) {
        self.sink.send(SynthesisEvent::StructuralRow {
            run: self.run,
            row: row_of(row),
        });
    }
}

/// Runs the structural optimization of `request` as run `run` and sends its events to `sink`, the
/// last of them the one that says how it ended. The design is not changed: the interface applies
/// the designs it is told of and the layers the run ends on.
pub fn execute(
    run: u32,
    request: &StructuralRunRequest,
    catalogs: Option<Arc<Catalogs>>,
    cancel: &AtomicBool,
    sink: &dyn Sink,
) {
    sink.send(SynthesisEvent::Started { run });
    let outcome = request.design(catalogs).and_then(|design| {
        let rows = crate::automation::synthesis_rows(&design, request.rows(&design));
        let settings = request.settings()?;
        let mut reporter = Reporter { run, sink };
        let stop = Stop::when(cancel);
        if let Some(environments) = crate::automation::synthesis_environments(&design) {
            return Ok(run_structural_in_environments(
                &design, &rows, &request.pool, &settings, environments, stop, &mut reporter,
            )?);
        }
        Ok(run_structural_with(
            &design,
            &rows,
            &request.pool,
            &settings,
            stop,
            &mut reporter,
        )?)
    });
    let event = match outcome {
        Ok(out) => {
            let (merit, optical, front, back) = match &out.best {
                Some(best) => (
                    finite(best.merit),
                    best.optical_merit.and_then(finite),
                    Some(layers_of(&best.front)),
                    Some(layers_of(&best.back)),
                ),
                None => (None, None, None, None),
            };
            let refine_failed = match &out.end {
                tf_synth::StructuralEnd::RefineFailed(message) => Some(message.clone()),
                _ => None,
            };
            let patience = match out.end {
                tf_synth::StructuralEnd::Patience(n) => Some(count(n)),
                _ => None,
            };
            SynthesisEvent::StructuralFinished {
                run,
                completed: true,
                end: out.end.name().into(),
                merit,
                optical_merit: optical,
                front_layers: front,
                back_layers: back,
                iterations: count(out.iterations),
                reheats: count(out.reheats),
                seed: out.seed,
                patience,
                error: refine_failed,
            }
        }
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
    use serde_json::json;
    use std::sync::Mutex;

    #[derive(Default)]
    struct Collector(Mutex<Vec<SynthesisEvent>>);

    impl Sink for Collector {
        fn send(&self, event: SynthesisEvent) {
            self.0.lock().unwrap().push(event);
        }
    }

    fn request() -> StructuralRunRequest {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        StructuralRunRequest {
            design: serde_json::to_value(&design).unwrap(),
            operands: None,
            pool: vec!["builtin:MgF2".into(), "builtin:TiO2".into()],
            max_iterations: 4,
            target_merit: 1e-9,
            temperature: 0.3,
            jitter: 0.15,
            refine_iterations: 10,
            min_thickness_nm: 15.0,
            max_thickness_nm: None,
            add_max_nm: 200.0,
            max_layers: 4,
            kinds: MUTATIONS.iter().map(|k| k.name().to_string()).collect(),
            deep_search: false,
            deep_budget_ms: None,
            seed: 5,
            inner_method: "cg".into(),
            threads: 2,
            seeds: Vec::new(),
            history: StructuralHistory::default(),
        }
    }

    fn run_of(request: &StructuralRunRequest, cancel: &AtomicBool) -> Vec<SynthesisEvent> {
        let sink = Collector::default();
        execute(3, request, None, cancel, &sink);
        sink.0.into_inner().unwrap()
    }

    #[test]
    fn a_run_tells_its_steps_its_rows_and_how_it_ends() {
        let events = run_of(&request(), &AtomicBool::new(false));
        assert!(matches!(
            events.first(),
            Some(SynthesisEvent::Started { run: 3 })
        ));
        assert!(events.iter().any(|e| matches!(
            e,
            SynthesisEvent::StructuralStep {
                step: StructuralStepView::Seed { seed: 5 },
                ..
            }
        )));
        assert!(
            events
                .iter()
                .any(|e| matches!(e, SynthesisEvent::StructuralRow { .. }))
        );
        let Some(SynthesisEvent::StructuralFinished {
            completed,
            end,
            iterations,
            seed,
            front_layers,
            error,
            ..
        }) = events.last()
        else {
            panic!("the last message is not the end: {:?}", events.last());
        };
        assert!(*completed && error.is_none());
        assert_eq!(end, "maxIter");
        assert_eq!((*iterations, *seed), (4, 5));
        assert!(front_layers.as_ref().is_some_and(|l| !l.is_empty()));
    }

    #[test]
    fn a_stop_ends_the_run_and_a_bad_setting_is_named() {
        let events = run_of(&request(), &AtomicBool::new(true));
        let Some(SynthesisEvent::Finished { completed, end, .. }) = events.last() else {
            panic!("no end");
        };
        assert!(!completed);
        assert_eq!(end, "stopped");

        let mut bad = request();
        bad.kinds = vec!["swap".into()];
        let events = run_of(&bad, &AtomicBool::new(false));
        let Some(SynthesisEvent::Finished { end, error, .. }) = events.last() else {
            panic!("no end");
        };
        assert_eq!(end, "failed");
        assert_eq!(
            error.as_deref(),
            Some("swap is not a value the setting kinds takes.")
        );
    }

    #[test]
    fn the_settings_pass_through_in_the_order_of_the_kinds() {
        let mut asked = request();
        asked.kinds = vec!["perturb".into(), "add".into()];
        asked.max_thickness_nm = Some(300.0);
        asked.deep_search = true;
        asked.deep_budget_ms = Some(60_000.0);
        asked.history = StructuralHistory {
            generation: 4,
            has_rows: true,
            elapsed_ms: 2500.0,
            trend_iteration: 9,
        };
        let settings = asked.settings().unwrap();
        assert_eq!(settings.kinds, vec![Mutation::Add, Mutation::Perturb]);
        assert_eq!(settings.d_max_nm, 300.0);
        assert_eq!(settings.deep_budget, Some(Duration::from_secs(60)));
        assert_eq!(settings.history.generation, 4);
        assert_eq!(settings.history.elapsed, Duration::from_millis(2500));
    }
}
