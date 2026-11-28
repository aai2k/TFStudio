//! The gradual evolution run the Gradual Evolution window starts: off the window's thread, with
//! what it does, every history row and every design it goes on from sent as events, and a Stop that
//! ends it between iterations. After `windowRun.js` and `runGradualEvolution.js` of the JavaScript
//! app. The events are those of [`crate::synthesis_run`]. These types cross into TypeScript:
//! `npm run types` writes their definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::gradual_view::row_of;
use crate::synthesis_run::{SeedRequest, Sink, SynthesisEvent, activity_event, without_answer};
use crate::synthesis_view::{count, finite, inner_method_of, layers_of, search_of, sensitivity_of};
use serde::Deserialize;
use serde_json::Value;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::Operand;
use tf_synth::{
    Activity, GeRow, GeSettings, Observer, Report, RowInfo, Stop, SynthError,
    run_gradual_evolution_in_environments, run_gradual_evolution_with,
};
use ts_rs::TS;

/// What the Gradual Evolution window asks of a run.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GradualRunRequest {
    /// The design as the interface holds it, in the shape of a design file, with the definitions
    /// of the materials it and the pool use.
    #[ts(type = "unknown")]
    pub design: Value,
    /// The merit rows to fit, as the design file holds them, when they are not the design's own.
    #[ts(type = "unknown")]
    pub operands: Option<Value>,
    /// The ids of the materials a needle may be made of.
    pub pool: Vec<String>,
    /// The most layers a side may hold; at the limit the run frees a layer rather than stopping.
    pub max_layers: u32,
    /// How many forced steps and freed layers the run may take in all.
    pub max_steps: u32,
    /// The merit at which the run stops; none stops it at its first accepted step.
    pub target_merit: Option<f64>,
    /// The thinnest a layer goes in, and the floor every layer is held at, nm.
    pub min_thickness_nm: f64,
    /// The refinement iterations after each insertion.
    pub refine_iterations: u32,
    /// The method that refines the stack between steps.
    pub inner_method: String,
    /// How many batches of candidates a step refines: `fast`, `balanced` or `thorough`.
    pub candidate_search: String,
    /// How weak a candidate may be, beside the strongest, and still be tried: `off`, `light`,
    /// `medium` or `aggressive`.
    pub sensitivity: String,
    /// How many candidates are refined as one batch; the answer depends on it.
    pub batch_size: u32,
    /// Whether the starting design keeps its bulk.
    pub preserve_bulk: bool,
    /// Whether the best design is consolidated at the end, and how much the merit may rise, as a
    /// share of it, when that takes a layer out.
    pub consolidate: bool,
    pub consolidate_tolerance: f64,
    /// Whether, with no step left, the run perturbs the best design and goes on.
    pub deep_search: bool,
    /// The forced steps and freed layers of the history the run carries on from.
    pub steps_before: u32,
    /// The best merit of that history, none for a run of its own.
    pub merit_before: Option<f64>,
    /// Whether that history has rows, so that the starting design is not recorded again.
    pub has_rows: bool,
    /// Starting designs to refine first, the run beginning from the best of them.
    #[serde(default)]
    pub seeds: Vec<SeedRequest>,
}

impl GradualRunRequest {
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
    pub fn settings(&self) -> Result<GeSettings, AppError> {
        Ok(GeSettings {
            max_layers: self.max_layers as usize,
            max_steps: self.max_steps as usize,
            target_merit: self.target_merit.unwrap_or(f64::INFINITY),
            refine_iterations: self.refine_iterations as usize,
            d_min_nm: self.min_thickness_nm,
            inner_method: inner_method_of(&self.inner_method)?,
            max_batches: search_of(&self.candidate_search)?,
            batch_size: self.batch_size as usize,
            threads: self.batch_size as usize,
            sensitivity_floor: sensitivity_of(&self.sensitivity)?,
            preserve_bulk: self.preserve_bulk,
            consolidate: self.consolidate,
            consolidate_tolerance: self.consolidate_tolerance,
            deep_search: self.deep_search,
            steps_before: self.steps_before as usize,
            merit_before: self.merit_before.unwrap_or(f64::INFINITY),
            has_rows: self.has_rows,
            seeds: self
                .seeds
                .iter()
                .map(SeedRequest::seed)
                .collect::<Result<_, _>>()?,
        })
    }
}

/// Sends what a run tells to the sink.
struct Reporter<'a> {
    run: u32,
    sink: &'a dyn Sink,
}

impl Observer for Reporter<'_> {
    fn activity(&mut self, activity: &Activity) {
        self.sink.send(activity_event(self.run, activity));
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
}

/// Runs the gradual evolution of `request` as run `run` and sends its events to `sink`, the last
/// of them the one that says how it ended. The design is not changed: the interface applies the
/// designs it is told of and the layers the run ends on.
pub fn execute(
    run: u32,
    request: &GradualRunRequest,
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
            return Ok(run_gradual_evolution_in_environments(
                &design, &rows, &request.pool, &settings, environments, stop, &mut reporter,
            )?);
        }
        Ok(run_gradual_evolution_with(
            &design,
            &rows,
            &request.pool,
            &settings,
            stop,
            &mut reporter,
        )?)
    });
    let event = match outcome {
        Ok(out) => SynthesisEvent::Finished {
            run,
            completed: true,
            end: out.end.name().into(),
            merit: finite(out.merit),
            optical_merit: None,
            front_layers: Some(layers_of(&out.design.front_layers)),
            back_layers: Some(layers_of(&out.design.back_layers)),
            steps: Some(count(out.steps)),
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

    fn request() -> GradualRunRequest {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        GradualRunRequest {
            design: serde_json::to_value(&design).unwrap(),
            operands: None,
            pool: vec!["builtin:MgF2".into(), "builtin:TiO2".into()],
            max_layers: 3,
            max_steps: 2,
            target_merit: Some(1e-9),
            min_thickness_nm: 15.0,
            refine_iterations: 12,
            inner_method: "cg".into(),
            candidate_search: "balanced".into(),
            sensitivity: "off".into(),
            batch_size: 3,
            preserve_bulk: false,
            consolidate: true,
            consolidate_tolerance: 0.05,
            deep_search: false,
            steps_before: 0,
            merit_before: None,
            has_rows: false,
            seeds: Vec::new(),
        }
    }

    fn run_of(request: &GradualRunRequest, cancel: &AtomicBool) -> Vec<SynthesisEvent> {
        let sink = Collector::default();
        execute(9, request, None, cancel, &sink);
        sink.0.into_inner().unwrap()
    }

    #[test]
    fn a_run_tells_its_rows_the_designs_it_goes_on_from_and_how_it_ends() {
        let events = run_of(&request(), &AtomicBool::new(false));
        assert!(matches!(
            events.first(),
            Some(SynthesisEvent::Started { run: 9 })
        ));
        let rows = events
            .iter()
            .filter(|e| matches!(e, SynthesisEvent::Row { .. }))
            .count();
        assert!(rows >= 2);
        assert!(
            events
                .iter()
                .any(|e| matches!(e, SynthesisEvent::Reported { steps: Some(_), .. }))
        );
        let Some(SynthesisEvent::Finished {
            completed,
            end,
            steps,
            front_layers,
            error,
            ..
        }) = events.last()
        else {
            panic!("the last message is not the end: {:?}", events.last());
        };
        assert!(*completed && error.is_none());
        assert_eq!(end, "maxGeCycles");
        assert!(steps.is_some());
        assert!(front_layers.as_ref().is_some_and(|l| !l.is_empty()));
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
    fn a_none_target_is_infinity_and_the_history_settings_pass_through() {
        let mut carried = request();
        carried.target_merit = None;
        carried.merit_before = Some(0.5);
        carried.steps_before = 3;
        carried.has_rows = true;
        carried.deep_search = true;
        let settings = carried.settings().unwrap();
        assert_eq!(settings.target_merit, f64::INFINITY);
        assert_eq!(settings.merit_before, 0.5);
        assert_eq!(settings.steps_before, 3);
        assert!(settings.has_rows && settings.deep_search);
    }
}
