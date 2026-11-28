//! The context of one deep synthesis run: the evaluator, the runner of its jobs, the log, the random
//! stream and what the run tells its caller as it goes. Every random draw is made on the calling
//! thread from the run's stream and every refinement is a job on the runner, so the result does not
//! depend on the thread count.

use super::evaluator::{Evaluator, Spec};
use super::film::{Film, Held};
use super::prep::{Item, Prep};
use super::race::{RaceJob, RaceOpts, Raced, Reject, race_refine};
use super::runner::Runner;
use super::trace::Log;
use crate::error::SynthError;
use crate::grid::regrid_for;
use crate::hooks::Stop;
use std::sync::Arc;
use tf_refine::Rng;

/// The phase a run is in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Comb,
    Ge,
    Refine,
    Trim,
    Search,
}

impl Phase {
    /// `comb`, `ge`, `refine`, `trim` or `search`.
    pub fn name(self) -> &'static str {
        match self {
            Phase::Comb => "comb",
            Phase::Ge => "ge",
            Phase::Refine => "refine",
            Phase::Trim => "trim",
            Phase::Search => "search",
        }
    }
}

/// What a run tells its caller.
#[derive(Clone, Debug)]
pub enum DeepEvent {
    /// A phase begins.
    Phase(Phase),
    /// Gradual evolution took a step.
    GeStep {
        step: usize,
        layers: Vec<Film>,
        mf: f64,
    },
    /// A round of the search ended.
    Round {
        round: usize,
        incumbent: Held,
        record: Held,
        best: Held,
        accepted: usize,
        destroy_weights: Vec<f64>,
        repair_weights: Vec<f64>,
    },
    /// The search found a new best design.
    Best {
        round: usize,
        layers: Vec<Film>,
        mf: f64,
        destroy: &'static str,
        repair: &'static str,
    },
    /// The run moved to a denser sampling grid; its best design, rescored on it, has this merit.
    Regrid { best_mf: Option<f64> },
}

/// Hears a run. `best` is the run's best design within the layer cap at that moment.
pub trait DeepObserver {
    /// The run is set up: these are the parts of the method it uses.
    fn started(&mut self, _parts: &super::Parts) {}

    fn event(&mut self, _event: &DeepEvent, _best: Option<&Held>) {}
}

/// An observer that ignores everything.
pub struct Mute;

impl DeepObserver for Mute {}

/// One run.
pub struct Run<'a> {
    pub ev: Evaluator<'a>,
    pub runner: Runner<'a>,
    pub log: Log,
    pub stop: Stop<'a>,
    pub rng: Rng,
    /// The best design within the layer cap so far, what the run ends with when a job is lost.
    pub best: Option<Held>,
    pub race: RaceOpts,
    /// Gradual evolution's steps offer the kept design to `best` (the evolution of the start).
    pub ge_offers: bool,
    observer: &'a mut dyn DeepObserver,
}

impl<'a> Run<'a> {
    pub fn new(
        spec: Spec,
        runner: Runner<'a>,
        seed: u32,
        race: RaceOpts,
        observer: &'a mut dyn DeepObserver,
    ) -> Run<'a> {
        Run {
            ev: runner.evaluator(Arc::new(spec)),
            stop: runner.stop,
            runner,
            log: Log::default(),
            rng: Rng::new(seed),
            best: None,
            race,
            ge_offers: false,
            observer,
        }
    }

    pub fn stopped(&self) -> bool {
        self.stop.requested()
    }

    pub fn spec(&self) -> Arc<Spec> {
        self.ev.spec().clone()
    }

    /// Tells the observer.
    pub fn emit(&mut self, event: DeepEvent) {
        if self.ge_offers && matches!(event, DeepEvent::GeStep { .. }) {
            let kept = self.log.keep.as_ref().and_then(|k| k.held());
            self.offer_best(kept);
        }
        self.observer.event(&event, self.best.as_ref());
    }

    /// `d` becomes the run's best when it is within the layer cap and below the best.
    pub fn offer_best(&mut self, d: Option<Held>) {
        let Some(d) = d else {
            return;
        };
        if d.layers.len() > self.ev.spec().max_layers {
            return;
        }
        if d.mf < self.best.as_ref().map_or(f64::INFINITY, |b| b.mf) {
            self.best = Some(d);
        }
    }

    /// The merit function moves to a denser sampling grid when the design about to be worked on
    /// needs more band samples than the run's grid holds: the evaluator becomes one on that grid
    /// and the best design is rescored on it. Returns whether it moved; the caller rescores what
    /// else it compares against.
    pub fn regrid(&mut self, layers: &[Film]) -> bool {
        let spec = self.ev.spec().clone();
        let Some(rows) = regrid_for(&spec.rows, &spec.design_of(layers)) else {
            return false;
        };
        self.ev = self.runner.evaluator(Arc::new(spec.with_rows(rows)));
        if let Some(best) = self.best.take() {
            let mf = self.ev.mf(&best.layers);
            self.best = Some(Held {
                layers: best.layers,
                mf: if self.stopped() { best.mf } else { mf },
            });
        }
        let best_mf = self.best.as_ref().map(|b| b.mf);
        self.emit(DeepEvent::Regrid { best_mf });
        true
    }

    /// One refinement to the end on the runner.
    pub fn refine_on_runner(&self, layers: &[Film]) -> Result<Held, SynthError> {
        let spec = self.spec();
        let item = Item::new(layers.to_vec(), None);
        let mut out = self.runner.rung(&spec, vec![item], spec.refine.max_iter)?;
        let item = out.remove(0);
        Ok(Held {
            layers: item.layers,
            mf: item.part.mf,
        })
    }

    /// Items prepared and refined by the race on the runner; `reject(layers, mf)` turns down a
    /// design whose refinement has ended.
    pub fn race_on_runner(
        &self,
        preps: Vec<Prep>,
        layers: &[Film],
        reject: Option<Reject<'_>>,
    ) -> Result<Vec<Raced>, SynthError> {
        let spec = self.spec();
        let items: Vec<Item> = preps
            .into_iter()
            .map(|p| Item::new(layers.to_vec(), Some(p)))
            .collect();
        let stopped = || self.stop.requested();
        let job = RaceJob {
            opts: self.race,
            max_iter: spec.refine.max_iter,
            reject,
            stopped: &stopped,
        };
        race_refine(items, &job, &mut |its, upto| {
            self.runner.rung(&spec, its, upto)
        })
    }
}
