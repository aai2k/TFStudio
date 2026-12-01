//! What a synthesis run tells its caller as it goes, and the flag that stops it.

use crate::ge::GeRow;
use crate::needle::Generation;
use std::sync::atomic::{AtomicBool, Ordering};
use tf_design::{Design, Layer, Side};
use tf_refine::Engine;

/// What a run is doing now. A side is named only where a design with independent sides is
/// scanned on both.
#[derive(Clone, Debug, PartialEq)]
pub enum Activity {
    /// Scanning every place a needle could go, in every material of the pool.
    Scanning { side: Option<Side> },
    /// Refining the best needles of a scan, `count` of them as one batch.
    RefiningCandidates { count: usize, side: Option<Side> },
    /// Refining the thicker copies of the design that a thin-start restart tries, `count` of them.
    RescueTrying { count: usize },
    /// Refining the starting designs the run may begin from, `count` of them.
    SmartSeeding { count: usize },
    /// Scoring the starting design without refining it, to keep its bulk.
    SeedKeptBulk,
    /// Refining the starting design.
    SeedRefining,
    /// Scanning the entrance and the exit for a forced step.
    ForcedScanning,
    /// Taking out the layer whose removal costs least, at the layer limit.
    Freeing,
    /// Perturbing the best design and refining it, with deep search.
    Perturbing,
    /// Taking out the layers of the best design that are not needed.
    Consolidating,
}

/// The starting design a run chose among its seeds: the best of them once refined.
#[derive(Clone, Debug)]
pub struct Seeded {
    pub merit: f64,
    pub front_layers: Vec<Layer>,
    pub back_layers: Vec<Layer>,
}

/// The design a thin-start restart goes on from: a copy of the stalled design `factor` times as
/// thick, refined. It can read worse than the design the run stalled on.
#[derive(Clone, Debug)]
pub struct Restart {
    pub factor: f64,
    /// The total thickness of both coatings, nm.
    pub total_nm: f64,
    pub merit: f64,
    pub front_layers: Vec<Layer>,
    pub back_layers: Vec<Layer>,
}

/// What goes with a history row of a gradual evolution run: whether it is the last row again,
/// refined further, and the readout that goes with it.
#[derive(Clone, Debug)]
pub struct RowInfo {
    pub replaces_last: bool,
    pub layer_count: usize,
    /// The lowest merit the run has reached.
    pub best_merit: f64,
    pub optical_merit: Option<f64>,
}

/// The design a gradual evolution run now goes on from, with the readout values that go with it.
#[derive(Clone, Debug)]
pub struct Report {
    pub front_layers: Vec<Layer>,
    pub back_layers: Vec<Layer>,
    pub merit: f64,
    pub optical_merit: Option<f64>,
    /// The lowest merit and optical merit, where the report moves them.
    pub best_merit: Option<f64>,
    pub best_optical_merit: Option<f64>,
    /// The layers of both coatings, where the report moves it.
    pub layer_count: Option<usize>,
    /// The forced steps and freed layers taken so far, where the report moves it.
    pub steps: Option<usize>,
}

/// Hears a run as it goes. Every method has a default that ignores what it is told.
pub trait Observer {
    /// The run has begun a new kind of work.
    fn activity(&mut self, _activity: &Activity) {}
    /// Receives candidate refinement iterations, which can run on multiple threads.
    fn candidate_preview(&self) -> Option<&dyn CandidatePreview> {
        None
    }
    /// A needle generation was accepted, or the closing row of the final winner was recorded.
    fn generation(&mut self, _generation: &Generation) {}
    /// The run left a stall for a thicker design.
    fn restarted(&mut self, _restart: &Restart) {}
    /// The run chose the design it begins from among its seeds.
    fn seeded(&mut self, _seeded: &Seeded) {}
    /// A history row of a gradual evolution run, new or its last one refined further.
    fn row(&mut self, _row: &GeRow, _info: &RowInfo) {}
    /// A gradual evolution run moved to another design.
    fn reported(&mut self, _report: &Report) {}
}

/// Receives the engine's current iterate for an in-flight candidate.
pub trait CandidatePreview: Sync {
    fn iteration(&self, start: &Design, engine: &Engine);
}

/// An observer that ignores everything.
pub struct Silent;

impl Observer for Silent {}

/// The flag a run is stopped by, read between the iterations of a refinement and between the
/// steps of a cycle.
#[derive(Clone, Copy, Default)]
pub struct Stop<'a> {
    flag: Option<&'a AtomicBool>,
    #[cfg(target_arch = "wasm32")]
    poll: Option<fn() -> bool>,
}

impl<'a> Stop<'a> {
    /// A flag that is never set.
    pub fn never() -> Stop<'static> {
        Stop::default()
    }

    /// The run stops once `flag` is set.
    pub fn when(flag: &'a AtomicBool) -> Stop<'a> {
        Stop {
            flag: Some(flag),
            ..Stop::default()
        }
    }

    /// Sample the browser's stop flag during a calculation.
    #[cfg(target_arch = "wasm32")]
    pub fn with_poll(mut self, poll: fn() -> bool) -> Self {
        self.poll = Some(poll);
        self
    }

    /// Whether the run has been asked to stop.
    pub fn requested(self) -> bool {
        #[cfg(target_arch = "wasm32")]
        if self.poll.is_some_and(|poll| poll()) {
            return true;
        }
        self.flag.is_some_and(|flag| flag.load(Ordering::Relaxed))
    }
}
