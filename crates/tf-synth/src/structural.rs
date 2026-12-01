//! Structural optimization: simulated annealing over the layer structure of a design.
//!
//! Needle optimization and gradual evolution only grow a stack, one layer at a time. This search
//! also takes layers out, splits and merges them and jitters their thicknesses, refines each
//! proposal, and accepts or rejects it by the Metropolis rule, so the design can leave a
//! structural local minimum that refinement at a fixed layer count and monotone growth cannot.
//!
//! Each iteration refines a batch of proposals side by side: the first are needle insertions
//! (the needles that lower the optical merit to first order, each put in at its best thickness),
//! the rest random mutations of the enabled kinds. The chain takes one of them by the rule of
//! synchronous parallel annealing, and the best design found is kept apart from it. Deep search
//! reheats from the best design when the chain stalls, and goes on until the time limit or a stop.
//!
//! The Metropolis test is scale invariant: it uses the relative worsening of the merit against a
//! dimensionless temperature, so a temperature of 0.1 means the same on every design. The random
//! draws all come from mulberry32, so the same seed, design, settings and thread count repeat a
//! run.
//!
//! Sources: Macleod, Thin-Film Optical Filters, 5th ed., chapter 3, Automatic Design (pp. 88-97);
//! Kirkpatrick, Gelatt and Vecchi, Science 220, 671 (1983) for the Metropolis rule; Roussel-Ragot
//! and Dreyfus, and Delamarre and Virot, RAIRO Rech. Oper. 32, 43 (1998), section 4.4.2, for
//! testing a batch of moves in a random order and taking the first accepted; Ferrero, Kolton and
//! Palassini, AIP Conf. Proc. 1610, 71 (2014), for its equivalence to the serial chain.
//!
//! Units: thicknesses in nm, merit dimensionless.

use crate::error::SynthError;
use crate::grid::regrid_for;
use crate::hooks::Stop;
use crate::needle::{INTRA_SAMPLES, NeedleEnvironments, layers_on, snapshot, total_nm};
use crate::parallel::map_parallel;
use crate::scan::{
    Candidate, Place, Scan, intra_minima, optimal_needle_thickness_by,
    optimal_needle_thickness_within, scan_needles,
};
use crate::smart_seed::preserves_locked_layers;
use std::collections::HashMap;
use tf_design::{Design, Layer, Side, cleanup_layers, mirror_layers};
use tf_merit::{
    Context as MeritContext, Kind, NeedleScanSpec, Operand, calc_mf, calc_omf, densify_for_run,
    evaluate_in,
};
use tf_refine::{Engine, Method, Options, Rng};
use web_time::{Duration, Instant};

/// The kinds of change a proposal makes to a stack.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mutation {
    /// A layer of a pool material at a random place.
    Add,
    /// A layer taken out, the thin ones more likely.
    Remove,
    /// A layer split in two with a layer of another material between the halves.
    Split,
    /// Two neighbours made one, of the material of the thicker.
    Merge,
    /// Every thickness moved by a random share.
    Perturb,
}

/// Every kind, in the order the settings list them.
pub const MUTATIONS: [Mutation; 5] = [
    Mutation::Add,
    Mutation::Remove,
    Mutation::Split,
    Mutation::Merge,
    Mutation::Perturb,
];

impl Mutation {
    /// `add`, `remove`, `split`, `merge` or `perturb`.
    pub fn name(self) -> &'static str {
        match self {
            Mutation::Add => "add",
            Mutation::Remove => "remove",
            Mutation::Split => "split",
            Mutation::Merge => "merge",
            Mutation::Perturb => "perturb",
        }
    }

    pub fn from_name(name: &str) -> Option<Mutation> {
        MUTATIONS.into_iter().find(|kind| kind.name() == name)
    }

    /// How likely the kind is to be tried first: growth and the thickness jitter a little more
    /// than the kinds that shrink the stack.
    fn weight(self) -> f64 {
        match self {
            Mutation::Add | Mutation::Split | Mutation::Perturb => 1.0,
            Mutation::Remove | Mutation::Merge => 0.7,
        }
    }

    fn free_layers_added(self) -> usize {
        match self {
            Mutation::Add => 1,
            Mutation::Split => 2,
            Mutation::Remove | Mutation::Merge | Mutation::Perturb => 0,
        }
    }
}

fn free_layer_count(layers: &[Layer]) -> usize {
    layers.iter().filter(|l| l.locked != Some(true)).count()
}

fn fitting_mutations(kinds: &[Mutation], room: usize) -> Vec<Mutation> {
    kinds
        .iter()
        .copied()
        .filter(|kind| kind.free_layers_added() <= room)
        .collect()
}

fn needle_free_layers(site: Place) -> usize {
    match site {
        Place::Gap(_) => 1,
        Place::Inside { .. } => 2,
    }
}

/// What a mutation may draw on and stay inside.
#[derive(Clone, Copy, Debug)]
pub struct MutationContext<'a> {
    /// The ids of the materials an added layer may be made of.
    pub pool: &'a [String],
    pub d_min_nm: f64,
    pub d_max_nm: f64,
    /// The thickest a layer starts at when it is added.
    pub add_max_nm: f64,
    /// How far a perturb moves a thickness, as a share of it.
    pub jitter: f64,
    /// The kinds that may be proposed.
    pub kinds: &'a [Mutation],
}

/// A changed stack and what changed it.
#[derive(Clone, Debug, PartialEq)]
pub struct Proposed {
    pub layers: Vec<Layer>,
    pub kind: Mutation,
    /// The material of the layer a mutation put in.
    pub inserted: Option<String>,
}

fn clamp_thickness(thickness: f64, d_min: f64, d_max: f64) -> f64 {
    if !thickness.is_finite() {
        return d_min;
    }
    d_max.min(d_min.max(thickness))
}

fn base36(mut value: u64) -> String {
    if value == 0 {
        return "0".to_string();
    }
    let mut digits = Vec::new();
    while value > 0 {
        digits.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(value % 36) as usize]);
        value /= 36;
    }
    digits.reverse();
    String::from_utf8(digits).expect("base 36 digits are ASCII")
}

/// A layer id from two draws.
fn make_id(rng: &mut Rng) -> String {
    let high = (rng.uniform() * f64::from(u32::MAX)).floor() as u64;
    let low = (rng.uniform() * 65535.0).floor() as u64;
    format!("m{}{}", base36(high), base36(low))
}

fn pick_weighted(rng: &mut Rng, weights: &[f64]) -> usize {
    let sum: f64 = weights.iter().map(|&w| if w > 0.0 { w } else { 0.0 }).sum();
    if sum.is_nan() || sum <= 0.0 {
        return (rng.uniform() * weights.len() as f64).floor() as usize;
    }
    let mut r = rng.uniform() * sum;
    for (index, &weight) in weights.iter().enumerate() {
        r -= if weight > 0.0 { weight } else { 0.0 };
        if r <= 0.0 {
            return index;
        }
    }
    weights.len() - 1
}

fn unlocked_indices(layers: &[Layer]) -> Vec<usize> {
    (0..layers.len())
        .filter(|&i| layers[i].locked != Some(true))
        .collect()
}

/// A pool material, one that differs from the `avoid` ones where there is one so the layer makes
/// an optical contrast.
fn pick_material<'a>(
    rng: &mut Rng,
    pool: &'a [String],
    avoid: &[Option<&str>],
) -> Option<&'a String> {
    if pool.is_empty() {
        return None;
    }
    let avoided = |id: &String| avoid.iter().flatten().any(|a| !a.is_empty() && a == id);
    let preferred: Vec<&String> = pool.iter().filter(|id| !avoided(id)).collect();
    let from: Vec<&String> = if preferred.is_empty() {
        pool.iter().collect()
    } else {
        preferred
    };
    Some(from[(rng.uniform() * from.len() as f64).floor() as usize])
}

fn new_layer(rng: &mut Rng, material: &str, thickness_nm: f64) -> Layer {
    let mut layer = Layer::new(material, thickness_nm);
    layer.id = Some(make_id(rng));
    layer
}

fn propose_add(layers: &[Layer], cx: &MutationContext, rng: &mut Rng) -> Option<Proposed> {
    if cx.pool.is_empty() {
        return None;
    }
    let position = (rng.uniform() * (layers.len() + 1) as f64).floor() as usize;
    let before = position
        .checked_sub(1)
        .and_then(|i| layers.get(i))
        .and_then(|l| l.material.as_deref());
    let after = layers.get(position).and_then(|l| l.material.as_deref());
    let material = pick_material(rng, cx.pool, &[before, after])?.clone();
    let thickness = clamp_thickness(
        cx.d_min_nm + rng.uniform() * (cx.add_max_nm - cx.d_min_nm).max(0.0),
        cx.d_min_nm,
        cx.d_max_nm,
    );
    let layer = new_layer(rng, &material, thickness);
    let mut out = layers.to_vec();
    out.insert(position, layer);
    Some(Proposed {
        layers: out,
        kind: Mutation::Add,
        inserted: Some(material),
    })
}

fn propose_remove(layers: &[Layer], cx: &MutationContext, rng: &mut Rng) -> Option<Proposed> {
    let free = unlocked_indices(layers);
    if free.is_empty() {
        return None;
    }
    // The thinner a layer, the likelier it goes: the cheapest simplification.
    let weights: Vec<f64> = free
        .iter()
        .map(|&i| 1.0 / (layers[i].thickness_nm() + cx.d_min_nm))
        .collect();
    let pick = free[pick_weighted(rng, &weights)];
    let mut out = layers.to_vec();
    out.remove(pick);
    Some(Proposed {
        layers: out,
        kind: Mutation::Remove,
        inserted: None,
    })
}

fn propose_split(layers: &[Layer], cx: &MutationContext, rng: &mut Rng) -> Option<Proposed> {
    if cx.pool.is_empty() {
        return None;
    }
    // Both halves have to clear the floor.
    let hosts: Vec<usize> = unlocked_indices(layers)
        .into_iter()
        .filter(|&i| layers[i].thickness_nm() >= 2.0 * cx.d_min_nm)
        .collect();
    if hosts.is_empty() {
        return None;
    }
    let at = hosts[(rng.uniform() * hosts.len() as f64).floor() as usize];
    let host = &layers[at];
    let thickness = host.thickness_nm();
    let fraction = 0.3 + 0.4 * rng.uniform();
    let first = clamp_thickness(fraction * thickness, cx.d_min_nm, cx.d_max_nm);
    let second = clamp_thickness((1.0 - fraction) * thickness, cx.d_min_nm, cx.d_max_nm);
    let material = pick_material(rng, cx.pool, &[host.material.as_deref()])?.clone();
    let inserted = clamp_thickness(
        cx.d_min_nm + rng.uniform() * (cx.add_max_nm.min(thickness * 0.5) - cx.d_min_nm).max(0.0),
        cx.d_min_nm,
        cx.d_max_nm,
    );
    let mut part1 = host.clone();
    part1.id = Some(make_id(rng));
    part1.thickness_nm = Some(first);
    let needle = new_layer(rng, &material, inserted);
    let mut part2 = host.clone();
    part2.id = Some(make_id(rng));
    part2.thickness_nm = Some(second);
    let mut out = layers[..at].to_vec();
    out.extend([part1, needle, part2]);
    out.extend_from_slice(&layers[at + 1..]);
    Some(Proposed {
        layers: out,
        kind: Mutation::Split,
        inserted: Some(material),
    })
}

fn propose_merge(layers: &[Layer], cx: &MutationContext, rng: &mut Rng) -> Option<Proposed> {
    let pairs: Vec<usize> = (0..layers.len().saturating_sub(1))
        .filter(|&i| layers[i].locked != Some(true) && layers[i + 1].locked != Some(true))
        .collect();
    if pairs.is_empty() {
        return None;
    }
    let at = pairs[(rng.uniform() * pairs.len() as f64).floor() as usize];
    let (a, b) = (&layers[at], &layers[at + 1]);
    let material = if a.thickness_nm() >= b.thickness_nm() {
        &a.material
    } else {
        &b.material
    };
    let thickness = clamp_thickness(
        a.thickness_nm() + b.thickness_nm(),
        cx.d_min_nm,
        cx.d_max_nm,
    );
    let mut merged = Layer::new("", thickness);
    merged.material = material.clone();
    merged.id = Some(make_id(rng));
    let mut out = layers[..at].to_vec();
    out.push(merged);
    out.extend_from_slice(&layers[at + 2..]);
    Some(Proposed {
        layers: out,
        kind: Mutation::Merge,
        inserted: None,
    })
}

fn propose_perturb(layers: &[Layer], cx: &MutationContext, rng: &mut Rng) -> Option<Proposed> {
    if unlocked_indices(layers).is_empty() {
        return None;
    }
    let out = layers
        .iter()
        .map(|layer| {
            let mut copy = layer.clone();
            if layer.locked != Some(true) {
                let factor = 1.0 + cx.jitter * (2.0 * rng.uniform() - 1.0);
                copy.thickness_nm = Some(clamp_thickness(
                    layer.thickness_nm() * factor,
                    cx.d_min_nm,
                    cx.d_max_nm,
                ));
            }
            copy
        })
        .collect();
    Some(Proposed {
        layers: out,
        kind: Mutation::Perturb,
        inserted: None,
    })
}

/// One random change to `layers`. The kinds are tried in a weighted random order until one
/// applies, so a kind that cannot (a merge in a stack of one layer) falls through to another and
/// no proposal is wasted. None when no enabled kind applies.
pub fn propose_mutation(layers: &[Layer], cx: &MutationContext, rng: &mut Rng) -> Option<Proposed> {
    let mut remaining: Vec<Mutation> = cx.kinds.to_vec();
    while !remaining.is_empty() {
        let weights: Vec<f64> = remaining.iter().map(|k| k.weight()).collect();
        let kind = remaining.remove(pick_weighted(rng, &weights));
        let proposed = match kind {
            Mutation::Add => propose_add(layers, cx, rng),
            Mutation::Remove => propose_remove(layers, cx, rng),
            Mutation::Split => propose_split(layers, cx, rng),
            Mutation::Merge => propose_merge(layers, cx, rng),
            Mutation::Perturb => propose_perturb(layers, cx, rng),
        };
        if proposed.is_some() {
            return proposed;
        }
    }
    None
}

/// The Metropolis test: a candidate that is no worse is accepted, a worse one with probability
/// `exp(-relative worsening / temperature)`, and one that is not a number never.
pub fn metropolis_accept(merit_old: f64, merit_new: f64, temperature: f64, rng: &mut Rng) -> bool {
    if !merit_new.is_finite() {
        return false;
    }
    if merit_new <= merit_old {
        return true;
    }
    if temperature.is_nan() || temperature <= 0.0 {
        return false;
    }
    let relative = (merit_new - merit_old) / merit_old.abs().max(1e-12);
    rng.uniform() < (-relative / temperature).exp()
}

/// Which of several moves, refined side by side from one design, the chain takes: each gets its
/// own Metropolis test, in a random order, and the first accepted is taken whatever its merit.
/// None when no move is accepted.
pub fn pick_accepted_move(
    merit_old: f64,
    merits: &[f64],
    temperature: f64,
    rng: &mut Rng,
) -> Option<usize> {
    let mut order: Vec<usize> = (0..merits.len()).collect();
    for i in (1..order.len()).rev() {
        let j = (rng.uniform() * (i + 1) as f64).floor() as usize;
        order.swap(i, j);
    }
    order
        .into_iter()
        .find(|&i| metropolis_accept(merit_old, merits[i], temperature, rng))
}

/// The temperature after the share `fraction` of the run, falling geometrically from `start` to
/// `end`.
pub fn temperature_at(fraction: f64, start: f64, end: f64) -> f64 {
    let f = fraction.clamp(0.0, 1.0);
    if start.is_nan() || start <= 0.0 {
        return 0.0;
    }
    start * (end.max(1e-9) / start).powf(f)
}

/// The temperature `iteration` iterations into one cooling cycle of `period` iterations.
pub fn deep_temperature(iteration: usize, period: usize, start: f64, end: f64) -> f64 {
    let period = if period > 0 { period as f64 } else { 1.0 };
    temperature_at(iteration as f64 / period, start, end)
}

/// A few stacked mutations, with the thickness jitter tripled, to jump out of the basin the chain
/// is in. A mutation that would leave no free layer is skipped.
pub fn basin_kick(layers: &[Layer], cx: &MutationContext, rng: &mut Rng) -> Vec<Layer> {
    basin_kick_with_limit(layers, cx, rng, usize::MAX)
}

fn basin_kick_with_limit(
    layers: &[Layer],
    cx: &MutationContext,
    rng: &mut Rng,
    max_layers: usize,
) -> Vec<Layer> {
    const MOST_STACKED: usize = 3;
    let jitter = (cx.jitter * 3.0).min(0.6);
    let count = 1 + (rng.uniform() * MOST_STACKED as f64).floor() as usize;
    let mut work: Vec<Layer> = layers.to_vec();
    let mut applied = 0;
    for _ in 0..count {
        let kinds = fitting_mutations(cx.kinds, max_layers.saturating_sub(free_layer_count(&work)));
        let stronger = MutationContext {
            jitter,
            kinds: &kinds,
            ..*cx
        };
        if let Some(proposed) = propose_mutation(&work, &stronger, rng)
            && proposed.layers.iter().any(|l| l.locked != Some(true))
        {
            work = proposed.layers;
            applied += 1;
        }
    }
    if applied > 0 { work } else { layers.to_vec() }
}

/// A starting design the run may begin from: the layers of the coating it works on.
#[derive(Clone, Debug, PartialEq)]
pub struct StructuralSeed {
    pub name: String,
    pub layers: Vec<Layer>,
}

/// The history a run goes on from, for a window that keeps one across runs.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct History {
    /// The generation number of the last row.
    pub generation: usize,
    /// Whether the history has rows, so that the starting design's row is the next generation.
    pub has_rows: bool,
    /// The time of the last row.
    pub elapsed: Duration,
    /// The iteration of the last trend point.
    pub trend_iteration: usize,
}

/// The settings of a structural run.
#[derive(Clone, Debug, PartialEq)]
pub struct StructuralSettings {
    /// The most iterations the search runs, without deep search.
    pub max_iterations: usize,
    /// The merit at which the search stops.
    pub target_merit: f64,
    /// The starting temperature, as a relative rise in merit.
    pub temperature: f64,
    /// How far a perturb moves a thickness, as a share of it.
    pub jitter: f64,
    /// The refinement iterations each proposal gets; 0 scores it as it is.
    pub refine_iterations: usize,
    pub d_min_nm: f64,
    /// The thickest a layer may be, infinity for no limit.
    pub d_max_nm: f64,
    /// The thickest a randomly added layer starts at.
    pub add_max_nm: f64,
    /// The most free layers the design may grow to.
    pub max_layers: usize,
    pub kinds: Vec<Mutation>,
    /// Whether the search reheats from the best design when it stalls, until a time limit or a
    /// stop.
    pub deep_search: bool,
    /// The time after which deep search ends, none for no limit.
    pub deep_budget: Option<Duration>,
    pub seed: u32,
    /// The method that refines each proposal.
    pub method: Method,
    /// How many proposals each iteration refines at once; the answer depends on it.
    pub threads: usize,
    /// Starting designs to refine first, the run beginning from the best of them.
    pub seeds: Vec<StructuralSeed>,
    pub history: History,
}

impl Default for StructuralSettings {
    fn default() -> StructuralSettings {
        StructuralSettings {
            max_iterations: 80,
            target_merit: 5e-4,
            temperature: 0.3,
            jitter: 0.15,
            refine_iterations: 60,
            d_min_nm: 1.0,
            d_max_nm: f64::INFINITY,
            add_max_nm: 500.0,
            max_layers: 80,
            kinds: MUTATIONS.to_vec(),
            deep_search: false,
            deep_budget: None,
            seed: 1,
            method: Method::TrustRegionNewton,
            threads: 4,
            seeds: Vec::new(),
            history: History::default(),
        }
    }
}

impl StructuralSettings {
    fn check(&self) -> Result<(), SynthError> {
        let bad = |what: &str| Err(SynthError::Settings(what.to_string()));
        if self.max_iterations == 0 || self.max_layers == 0 || self.threads == 0 {
            return bad("maxIter, maxLayers and threads are whole numbers of 1 or more");
        }
        if self.target_merit.is_nan() || self.target_merit < 0.0 {
            return bad("targetMF is a merit of 0 or more");
        }
        if !(self.temperature >= 0.0 && self.jitter >= 0.0) {
            return bad("T0 and jitterPct are numbers of 0 or more");
        }
        if !(self.d_min_nm > 0.0 && self.add_max_nm > 0.0) {
            return bad("dMin and addMaxNm are thicknesses in nm above 0");
        }
        if self.kinds.is_empty() {
            return bad("kinds lists one or more mutations");
        }
        Ok(())
    }
}

/// What a run is doing.
#[derive(Clone, Debug, PartialEq)]
pub enum StructuralActivity {
    /// Refining the starting design.
    Baseline,
    /// Refining the starting designs the run may begin from.
    SmartSeeding { count: usize },
    /// Refining a batch of proposals.
    Refining { count: usize },
    /// Reheating from the best design.
    Reheating { count: usize },
}

/// A design the run reports with the merits that go with it.
#[derive(Clone, Debug)]
pub struct Shown {
    pub front: Vec<Layer>,
    pub back: Vec<Layer>,
    pub merit: f64,
    pub optical_merit: Option<f64>,
    pub layers: usize,
}

/// What the run tells as it goes.
#[derive(Clone, Debug)]
pub enum StructuralStep {
    Activity(StructuralActivity),
    /// The seed the random draws come from.
    Seed(u32),
    Iteration(usize),
    Temperature(f64),
    /// The share of iterations whose move the chain took, none before the first.
    AcceptRate(Option<f64>),
    Reheats(usize),
    /// The starting design the run begins from, refined.
    Started(Shown),
    /// A new best design.
    Best(Shown),
    /// A point of the merit trend; `redraw` on even iterations and on a new best.
    Trend {
        iteration: usize,
        current: f64,
        best: f64,
        redraw: bool,
    },
}

/// A history row.
#[derive(Clone, Debug)]
pub struct StructuralRow {
    pub generation: usize,
    pub seed: u32,
    pub merit: f64,
    pub optical_merit: Option<f64>,
    pub d_merit: Option<f64>,
    pub side: Side,
    /// `seed`, `baseline` or the name of the mutation.
    pub kind: String,
    pub layer_count: usize,
    pub total_nm: f64,
    pub elapsed: Duration,
    pub inserted: Option<String>,
    pub front: Vec<Layer>,
    pub back: Vec<Layer>,
    /// The layers of the coating the run works on.
    pub layers: Vec<Layer>,
}

/// Hears a run as it goes.
pub trait StructuralObserver {
    fn step(&mut self, _step: &StructuralStep) {}
    fn row(&mut self, _row: &StructuralRow) {}
}

/// How a run ended.
#[derive(Clone, Debug, PartialEq)]
pub enum StructuralEnd {
    MaxIterations,
    /// Deep search reached its iteration limit.
    IterationLimit,
    Target(f64),
    /// No new best for this many iterations.
    Patience(usize),
    /// Deep search used its time.
    Budget,
    /// No kind is left to propose at the layer limit.
    LayerLimit,
    /// Nothing could be proposed.
    NoMutation,
    /// The starting design could not be refined.
    RefineFailed(String),
}

impl StructuralEnd {
    /// The name the app uses.
    pub fn name(&self) -> &'static str {
        match self {
            StructuralEnd::MaxIterations => "maxIter",
            StructuralEnd::IterationLimit => "iterationCap",
            StructuralEnd::Target(_) => "target",
            StructuralEnd::Patience(_) => "patience",
            StructuralEnd::Budget => "budget",
            StructuralEnd::LayerLimit => "layerCap",
            StructuralEnd::NoMutation => "noMutation",
            StructuralEnd::RefineFailed(_) => "refineFailed",
        }
    }
}

/// What a structural run came to.
#[derive(Clone, Debug)]
pub struct StructuralOutcome {
    pub end: StructuralEnd,
    /// The best design, none where the starting design could not be refined.
    pub best: Option<Shown>,
    pub iterations: usize,
    pub reheats: usize,
    pub seed: u32,
}

/// A design the run holds with the merit on the rows it scores.
#[derive(Clone, Debug)]
struct Held {
    merit: f64,
    optical_merit: Option<f64>,
    front: Vec<Layer>,
    back: Vec<Layer>,
}

/// A proposal refined: the best point the refinement reached, with its merit on the rows it
/// refines, and the design as the run keeps it, tidied, with its merit on every row.
struct Refined {
    merit: f64,
    front: Vec<Layer>,
    back: Vec<Layer>,
    scored: Held,
}

/// A proposal: the layers of the coating the run works on, and what made them.
struct Proposal {
    layers: Vec<Layer>,
    kind: Mutation,
    inserted: Option<String>,
}

/// What the parts of a run share and read from any thread.
struct Shared<'a> {
    settings: &'a StructuralSettings,
    pool: &'a [String],
    start: &'a Design,
    /// The rows the refinements fit: no thickness limits.
    refine_rows: Vec<Operand>,
    /// Every enabled row, which the designs are scored on.
    score_rows: Vec<Operand>,
    environments: Option<NeedleEnvironments<'a>>,
    side: Side,
    symmetric: bool,
    stop: Stop<'a>,
}

/// Refined proposals that came back to the design they started from, apart from those that moved.
struct Split {
    moves: Vec<Refined>,
    proposals: Vec<usize>,
    polish: Option<Refined>,
}

/// Two layers within this distance, nm, in the same material order, are the same design.
const SAME_DESIGN_NM: f64 = 0.5;
/// The step the needle scan probes with, nm.
const SCAN_DELTA_NM: f64 = 0.5;
/// Deep search ends at this iteration if nothing else ends it.
const ITERATION_LIMIT: usize = 2_000_000;
/// The merit a run must fall below, as a share of the best, for a design to count as new best.
const NEW_BEST_GAIN: f64 = 1e-12;

fn active_layers<'h>(shared: &Shared, front: &'h [Layer], back: &'h [Layer]) -> &'h [Layer] {
    match shared.side {
        Side::Front => front,
        Side::Back => back,
    }
}

fn layer_count(layers: &[Layer]) -> usize {
    layers.len()
}

fn present(layers: &[Layer]) -> Vec<Layer> {
    layers
        .iter()
        .map(|layer| {
            let mut copy = layer.clone();
            copy.thickness_nm = Some(layer.thickness_nm());
            copy.locked = Some(layer.locked == Some(true));
            copy
        })
        .collect()
}

impl Shared<'_> {
    fn with_layers(&self, front: &[Layer], back: &[Layer]) -> Design {
        let mut design = self.start.clone();
        design.front_layers = snapshot(front);
        design.back_layers = snapshot(back);
        design
    }

    /// The design with `active` on the coating the run works on and `other` on the other, the
    /// back mirroring the front on a symmetric design.
    fn design_for(&self, active: &[Layer], other: &[Layer]) -> Design {
        let mut design = self.start.clone();
        match self.side {
            Side::Front => {
                design.front_layers = present(active);
                design.back_layers = if self.symmetric {
                    mirror_layers(&design.front_layers)
                } else {
                    present(other)
                };
            }
            Side::Back => {
                design.back_layers = present(active);
                design.front_layers = present(other);
            }
        }
        design
    }

    /// The layers of a refined design as the run keeps them: the coating it works on tidied
    /// (neighbours of one material merged, layers under the floor taken out), and on a symmetric
    /// design the back the mirror of the front.
    fn tidy(&self, front: &[Layer], back: &[Layer]) -> (Vec<Layer>, Vec<Layer>) {
        let floor = self.settings.d_min_nm;
        match self.side {
            Side::Back => (front.to_vec(), cleanup_layers(back, floor)),
            Side::Front => {
                let tidied = cleanup_layers(front, floor);
                let back = if self.symmetric {
                    mirror_layers(&tidied)
                } else {
                    back.to_vec()
                };
                (tidied, back)
            }
        }
    }

    /// The merit and optical merit of the layers on every row; the fallbacks stand in where the
    /// merit cannot be computed.
    fn score(
        &self,
        front: &[Layer],
        back: &[Layer],
        fallback: f64,
        fallback_optical: Option<f64>,
    ) -> Result<(f64, Option<f64>), SynthError> {
        let design = self.with_layers(front, back);
        let scores = match self.environments {
            Some(env) => match env.merit.score(&design, &self.score_rows, self.stop) {
                Ok(scores) => Some(scores),
                Err(SynthError::Stopped) => return Err(SynthError::Stopped),
                Err(_) => None,
            },
            None => MeritContext::new(&design).ok().map(|context| {
                let values = evaluate_in(&context, &self.score_rows);
                (
                    calc_mf(&self.score_rows, &values, false),
                    calc_omf(&self.score_rows, &values),
                )
            }),
        };
        Ok(match scores {
            Some((merit, optical)) if merit.is_finite() => (
                merit,
                optical.is_finite().then_some(optical).or(fallback_optical),
            ),
            _ => (fallback, fallback_optical),
        })
    }

    /// `design` refined for the iterations the settings give, to the best point reached.
    fn refine(&self, design: &Design, tidy: bool) -> Result<Refined, SynthError> {
        let settings = self.settings;
        let options = Options {
            method: settings.method,
            min_thickness_nm: settings.d_min_nm,
            max_thickness_nm: settings.d_max_nm,
            max_iterations: settings.refine_iterations,
            cg_half_wave_probe: false,
            ..Options::default()
        };
        let mut engine = match self.environments {
            Some(env) => env
                .merit
                .engine(design, &self.refine_rows, options, self.stop)?,
            None => Engine::new(design, &self.refine_rows, options)?,
        };
        let mut steps = 0;
        while steps < settings.refine_iterations && !engine.is_converged() {
            if self.stop.requested() {
                return Err(SynthError::Stopped);
            }
            engine.step()?;
            steps += 1;
        }
        engine.restore_best();
        let best = engine.design(design);
        let merit = engine.best_merit();
        let optical = engine.optical_merit();
        let (front, back) = if tidy {
            self.tidy(&best.front_layers, &best.back_layers)
        } else {
            (best.front_layers.clone(), best.back_layers.clone())
        };
        let (scored_merit, scored_optical) = self.score(&front, &back, merit, Some(optical))?;
        Ok(Refined {
            merit,
            front: best.front_layers,
            back: best.back_layers,
            scored: Held {
                merit: scored_merit,
                optical_merit: scored_optical,
                front,
                back,
            },
        })
    }

    fn mutation_context<'a>(&'a self, kinds: &'a [Mutation]) -> MutationContext<'a> {
        MutationContext {
            pool: self.pool,
            d_min_nm: self.settings.d_min_nm,
            d_max_nm: self.settings.d_max_nm,
            add_max_nm: self.settings.add_max_nm,
            jitter: self.settings.jitter,
            kinds,
        }
    }

    /// Whether a refined proposal's layers are those of `held` again.
    fn is_same_design(&self, result: &Refined, held_active: &[Layer]) -> bool {
        let raw = active_layers(self, &result.front, &result.back);
        let floor = self.settings.d_min_nm;
        let next = cleanup_layers(raw, floor);
        let current = cleanup_layers(held_active, floor);
        next.len() == current.len()
            && next.iter().zip(&current).all(|(a, b)| {
                a.material == b.material
                    && (a.thickness_nm() - b.thickness_nm()).abs() <= SAME_DESIGN_NM
            })
    }

    fn needle_scan(&self, design: &Design) -> Result<Scan, SynthError> {
        if let Some(env) = self.environments {
            let fractions: Vec<f64> = (1..=INTRA_SAMPLES)
                .map(|i| i as f64 / (INTRA_SAMPLES + 1) as f64)
                .collect();
            let spec = NeedleScanSpec::for_design(
                design,
                self.side,
                self.pool,
                &fractions,
                self.settings.d_min_nm,
            );
            let mut scan =
                (env.profile)(design, &self.refine_rows, &spec, SCAN_DELTA_NM, self.stop)?;
            scan.candidates = intra_minima(scan.candidates);
            return Ok(scan);
        }
        scan_needles(
            &self.refine_rows,
            design,
            self.side,
            self.pool,
            SCAN_DELTA_NM,
            self.settings.d_min_nm,
            INTRA_SAMPLES,
        )
    }

    /// The thickness search on the recipe. If an environment cannot be evaluated,
    /// use the floor thickness as the needle's starting point.
    fn needle_thickness(&self, design: &Design, candidate: &Candidate) -> Result<f64, SynthError> {
        let floor = self.settings.d_min_nm;
        let ceiling = 500.0_f64.min(self.settings.d_max_nm);
        let Some(env) = self.environments else {
            return Ok(optimal_needle_thickness_within(
                &self.refine_rows,
                design,
                candidate,
                floor,
                ceiling,
            ));
        };
        let mut failure = None;
        let thickness = optimal_needle_thickness_by(floor, ceiling, |nm| {
            if failure.is_some() {
                return f64::INFINITY;
            }
            match env
                .merit
                .score(&candidate.insert(design, nm), &self.refine_rows, self.stop)
            {
                Ok((_, optical)) if optical.is_finite() => optical,
                Ok(_) => f64::INFINITY,
                Err(error) => {
                    failure = Some(error);
                    f64::INFINITY
                }
            }
        });
        match failure {
            Some(SynthError::Stopped) => Err(SynthError::Stopped),
            Some(_) => Ok(floor),
            None => Ok(thickness),
        }
    }

    /// The needles the scan finds for `current`, the best first, each put in at its best
    /// thickness: at most `count`.
    fn needle_proposals(
        &self,
        current: &Held,
        count: usize,
        room: usize,
    ) -> Result<Vec<Proposal>, SynthError> {
        if self.pool.is_empty() || count == 0 {
            return Ok(Vec::new());
        }
        let design = self.with_layers(&current.front, &current.back);
        let scan = match self.needle_scan(&design) {
            Ok(scan) => scan,
            Err(SynthError::Stopped) => return Err(SynthError::Stopped),
            // The unused needle slots are filled by random mutations.
            Err(_) => return Ok(Vec::new()),
        };
        let active = layers_on(&design, self.side);
        let mut candidates: Vec<Candidate> = scan
            .candidates
            .into_iter()
            .filter(|c| {
                c.d_merit < 0.0 && c.can_insert(active) && needle_free_layers(c.site) <= room
            })
            .collect();
        candidates.sort_by(|a, b| a.d_merit.total_cmp(&b.d_merit));
        candidates.truncate(count);
        let d_min = self.settings.d_min_nm;
        let proposals = map_parallel(&candidates, self.settings.threads, |candidate| {
            let mut thickness = self.needle_thickness(&design, candidate)?;
            if thickness.is_nan() || thickness < d_min {
                thickness = d_min;
            }
            let inserted = candidate.insert(&design, thickness);
            Ok(Proposal {
                layers: layers_on(&inserted, self.side).to_vec(),
                kind: if candidate.is_inside() {
                    Mutation::Split
                } else {
                    Mutation::Add
                },
                inserted: Some(candidate.material.clone()),
            })
        });
        if self.stop.requested() {
            return Err(SynthError::Stopped);
        }
        proposals.into_iter().collect()
    }
}

/// The state a run carries from iteration to iteration.
struct Chain<'a> {
    shared: Shared<'a>,
    observer: &'a mut dyn StructuralObserver,
    rng: Rng,
    kinds: Vec<Mutation>,
    best: Held,
    current: Held,
    started: Instant,
    previous_best: f64,
    no_improve: usize,
    patience: usize,
    accepts: usize,
    attempts: usize,
    trend_iteration: usize,
    generation: usize,
    cycle_start: usize,
    reheats: usize,
    iteration: usize,
}

/// How an iteration or a reheat leaves the run.
enum Flow {
    Continue,
    Reheat,
    End(StructuralEnd),
}

impl Chain<'_> {
    fn elapsed(&self) -> Duration {
        self.started.elapsed() + self.shared.settings.history.elapsed
    }

    fn check_stop(&self) -> Result<(), SynthError> {
        if self.shared.stop.requested() {
            Err(SynthError::Stopped)
        } else {
            Ok(())
        }
    }

    fn tell(&mut self, step: StructuralStep) {
        self.observer.step(&step);
    }

    fn shown(&self, held: &Held) -> Shown {
        Shown {
            front: held.front.clone(),
            back: held.back.clone(),
            merit: held.merit,
            optical_merit: held.optical_merit,
            layers: layer_count(active_layers(&self.shared, &held.front, &held.back)),
        }
    }

    fn row(
        &mut self,
        held: &Held,
        generation: usize,
        d_merit: Option<f64>,
        kind: &str,
        inserted: Option<String>,
    ) {
        let side = self.shared.side;
        let layers = active_layers(&self.shared, &held.front, &held.back).to_vec();
        let row = StructuralRow {
            generation,
            seed: self.shared.settings.seed,
            merit: held.merit,
            optical_merit: held.optical_merit,
            d_merit,
            side,
            kind: kind.to_string(),
            layer_count: layers.len(),
            total_nm: total_nm(&held.front) + total_nm(&held.back),
            elapsed: self.elapsed(),
            inserted,
            front: snapshot(&held.front),
            back: snapshot(&held.back),
            layers,
        };
        self.observer.row(&row);
    }

    /// The design's merits on every row, on the grid the run is now on.
    fn rescore(&self, held: &mut Held) -> Result<(), SynthError> {
        let (merit, optical) =
            self.shared
                .score(&held.front, &held.back, held.merit, held.optical_merit)?;
        held.merit = merit;
        held.optical_merit = optical;
        Ok(())
    }

    /// Moves the run onto a finer grid when the current design has outgrown the one it samples
    /// on, and scores the current and the best design on it again so every comparison is on one
    /// grid.
    fn regrid_if_grown(&mut self) -> Result<(), SynthError> {
        let design = self
            .shared
            .with_layers(&self.current.front, &self.current.back);
        let Some(rows) = regrid_for(&self.shared.refine_rows, &design) else {
            return Ok(());
        };
        self.shared.refine_rows = rows;
        if let Some(rows) = regrid_for(&self.shared.score_rows, &design) {
            self.shared.score_rows = rows;
        }
        let mut current = self.current.clone();
        let mut best = self.best.clone();
        self.rescore(&mut current)?;
        self.rescore(&mut best)?;
        self.current = current;
        self.best = best;
        self.previous_best = self.best.merit;
        Ok(())
    }

    /// Refines the starting design, smart-seeded or as it is, into the run's first best and
    /// current design. Err with the reason when it cannot be refined.
    fn establish_baseline(&mut self) -> Result<Result<(), String>, SynthError> {
        let settings = self.shared.settings;
        let current = Held {
            merit: f64::NAN,
            optical_merit: None,
            front: self.shared.start.front_layers.clone(),
            back: self.shared.start.back_layers.clone(),
        };
        let active = active_layers(&self.shared, &current.front, &current.back);
        let seeds: Vec<_> = settings
            .seeds
            .iter()
            .filter(|seed| {
                preserves_locked_layers(active, &seed.layers)
                    && (free_layer_count(&seed.layers) <= settings.max_layers
                        || seed.layers == active)
            })
            .collect();
        let mut baseline: Option<Refined> = None;
        if !seeds.is_empty() && !self.shared.pool.is_empty() {
            self.tell(StructuralStep::Activity(StructuralActivity::SmartSeeding {
                count: seeds.len(),
            }));
            let other = match self.shared.side {
                Side::Front => &current.back,
                Side::Back => &current.front,
            };
            let designs: Vec<Design> = seeds
                .iter()
                .map(|seed| self.shared.design_for(&seed.layers, other))
                .collect();
            let results = map_parallel(&designs, settings.threads, |design| {
                self.shared.refine(design, false)
            });
            for result in results {
                match result {
                    Err(SynthError::Stopped) => return Err(SynthError::Stopped),
                    Err(_) => {}
                    Ok(refined) => {
                        if baseline.as_ref().is_none_or(|b| refined.merit < b.merit) {
                            baseline = Some(refined);
                        }
                    }
                }
            }
        }
        self.check_stop()?;
        let baseline = match baseline {
            Some(baseline) => baseline,
            None => {
                let other = match self.shared.side {
                    Side::Front => &current.back,
                    Side::Back => &current.front,
                };
                let design = self.shared.design_for(active, other);
                match self.shared.refine(&design, false) {
                    Ok(refined) => refined,
                    Err(SynthError::Stopped) => return Err(SynthError::Stopped),
                    Err(error) => return Ok(Err(error.to_string())),
                }
            }
        };
        let held = baseline.scored;
        self.current = held.clone();
        self.best = held.clone();
        let shown = self.shown(&held);
        self.tell(StructuralStep::Started(shown));
        self.tell(StructuralStep::Trend {
            iteration: self.trend_iteration,
            current: held.merit,
            best: held.merit,
            redraw: true,
        });
        let history = &self.shared.settings.history;
        let generation = if history.has_rows {
            self.generation += 1;
            self.generation
        } else {
            0
        };
        let kind = if !seeds.is_empty() && !self.shared.pool.is_empty() {
            "seed"
        } else {
            "baseline"
        };
        self.row(&held, generation, None, kind, None);
        self.previous_best = self.best.merit;
        Ok(Ok(()))
    }

    /// The proposals of one iteration: needles first, then random mutations in the slots left.
    /// The reason is `layerCap` where no kind is left at the layer limit and `noMutation` where
    /// nothing could be proposed.
    fn generate_proposals(&mut self) -> Result<(Vec<Proposal>, Option<StructuralEnd>), SynthError> {
        let threads = self.shared.settings.threads;
        let current_layers =
            active_layers(&self.shared, &self.current.front, &self.current.back).to_vec();
        let room = self
            .shared
            .settings
            .max_layers
            .saturating_sub(free_layer_count(&current_layers));
        let enabled = fitting_mutations(&self.kinds, room);
        let mut proposals = Vec::new();
        if room > 0 && self.kinds.iter().any(|k| k.free_layers_added() > 0) {
            self.check_stop()?;
            proposals.extend(self.shared.needle_proposals(
                &self.current,
                threads.div_ceil(2),
                room,
            )?);
        }
        if enabled.is_empty() && proposals.is_empty() {
            return Ok((proposals, Some(StructuralEnd::LayerLimit)));
        }
        // The needles are the insertions that improve the merit to first order; the slots left
        // take random mutations of every enabled kind, so layers too thick for a needle still
        // get proposed.
        for _ in proposals.len()..threads {
            let context = self.shared.mutation_context(&enabled);
            if let Some(proposed) = propose_mutation(&current_layers, &context, &mut self.rng) {
                proposals.push(Proposal {
                    layers: proposed.layers,
                    kind: proposed.kind,
                    inserted: proposed.inserted,
                });
            }
        }
        let reason = proposals.is_empty().then_some(StructuralEnd::NoMutation);
        Ok((proposals, reason))
    }

    /// Refines the proposals side by side and splits what comes back.
    fn refine_proposals(&mut self, proposals: &[Proposal]) -> Result<Split, SynthError> {
        self.tell(StructuralStep::Activity(StructuralActivity::Refining {
            count: proposals.len(),
        }));
        let other = match self.shared.side {
            Side::Front => self.current.back.clone(),
            Side::Back => self.current.front.clone(),
        };
        let results = map_parallel(proposals, self.shared.settings.threads, |proposal| {
            let design = self.shared.design_for(&proposal.layers, &other);
            self.shared.refine(&design, true)
        });
        let current_active =
            active_layers(&self.shared, &self.current.front, &self.current.back).to_vec();
        let mut split = Split {
            moves: Vec::new(),
            proposals: Vec::new(),
            polish: None,
        };
        for (index, result) in results.into_iter().enumerate() {
            let refined = match result {
                Err(SynthError::Stopped) => return Err(SynthError::Stopped),
                Err(_) => continue,
                Ok(refined) => refined,
            };
            if !refined.merit.is_finite() {
                continue;
            }
            if self.shared.is_same_design(&refined, &current_active) {
                if split
                    .polish
                    .as_ref()
                    .is_none_or(|p| refined.merit < p.merit)
                {
                    split.polish = Some(refined);
                }
            } else {
                split.moves.push(refined);
                split.proposals.push(index);
            }
        }
        Ok(split)
    }

    /// A new best design: it is kept, reported and recorded as a row. True where it reaches the
    /// target merit.
    fn record_best(&mut self, candidate: &Held, kind: &str, inserted: Option<String>) -> bool {
        self.no_improve = 0;
        self.best = candidate.clone();
        let shown = self.shown(candidate);
        self.tell(StructuralStep::Best(shown));
        self.generation += 1;
        let d_merit =
            (self.previous_best != f64::INFINITY).then_some(candidate.merit - self.previous_best);
        self.previous_best = candidate.merit;
        let generation = self.generation;
        self.row(candidate, generation, d_merit, kind, inserted);
        self.best.merit < self.shared.settings.target_merit
    }

    /// The current design takes a result that came back lower. It is not a move: it counts no
    /// attempt, and when it is a new best the count of iterations without improvement keeps
    /// running, so refining one design alone cannot hold a run open.
    fn adopt_polish(&mut self, polish: &Refined) -> bool {
        let candidate = polish.scored.clone();
        if candidate.merit.is_nan() || candidate.merit >= self.current.merit - NEW_BEST_GAIN {
            return false;
        }
        self.current = candidate.clone();
        if candidate.merit.is_nan() || candidate.merit >= self.best.merit - NEW_BEST_GAIN {
            return false;
        }
        let stalled = self.no_improve;
        let reached = self.record_best(&candidate, "perturb", None);
        self.no_improve = stalled;
        reached
    }

    /// Takes a refined batch into the chain. The lowest move, when it is a new best, is recorded
    /// whether or not the chain took it. True where the target merit is reached.
    fn accept(&mut self, split: Split, proposals: &[Proposal], temperature: f64) -> bool {
        if let Some(polish) = &split.polish
            && self.adopt_polish(polish)
        {
            return true;
        }
        let moves: Vec<(usize, &Refined)> = split
            .moves
            .iter()
            .enumerate()
            .filter(|(_, m)| m.scored.merit.is_finite())
            .collect();
        if moves.is_empty() {
            self.no_improve += 1;
            return false;
        }
        self.attempts += 1;
        let lowest = *moves
            .iter()
            .reduce(|low, m| {
                if m.1.scored.merit < low.1.scored.merit {
                    m
                } else {
                    low
                }
            })
            .expect("a move");
        // The lowest move is taken when it beats the best design and is not that design refined a
        // little further: while the search is still descending most moves pass the test, and a
        // random pick would throw away the lower designs the batch found. Otherwise one of the
        // accepted moves is taken at random, so a downhill step back to a design already found
        // cannot win every batch over an uphill step that leads on.
        let best_active = active_layers(&self.shared, &self.best.front, &self.best.back).to_vec();
        let taken = if lowest.1.scored.merit < self.best.merit - NEW_BEST_GAIN
            && !self.shared.is_same_design(lowest.1, &best_active)
        {
            Some(lowest)
        } else {
            let merits: Vec<f64> = moves.iter().map(|m| m.1.scored.merit).collect();
            pick_accepted_move(self.current.merit, &merits, temperature, &mut self.rng)
                .map(|i| moves[i])
        };
        if let Some(taken) = taken {
            self.accepts += 1;
            self.current = taken.1.scored.clone();
        }
        if lowest.1.scored.merit < self.best.merit - NEW_BEST_GAIN {
            let proposal = &proposals[split.proposals[lowest.0]];
            let candidate = lowest.1.scored.clone();
            return self.record_best(&candidate, proposal.kind.name(), proposal.inserted.clone());
        }
        self.no_improve += 1;
        false
    }

    /// The chain falls back to the best design when it has wandered far above it, and the trend
    /// gains a point.
    fn update_iteration_state(&mut self, iteration: usize) {
        if self.current.merit > self.best.merit * 1.3 {
            self.current = self.best.clone();
        }
        self.trend_iteration += 1;
        let step = StructuralStep::Trend {
            iteration: self.trend_iteration,
            current: self.current.merit,
            best: self.best.merit,
            redraw: iteration.is_multiple_of(2) || self.no_improve == 0,
        };
        self.tell(step);
        let rate = (self.attempts > 0).then(|| self.accepts as f64 / self.attempts as f64);
        self.tell(StructuralStep::AcceptRate(rate));
    }

    /// Deep search, stalled: kicks the best design into another basin and refines it.
    fn reheat(&mut self, iteration: usize) -> Result<Flow, SynthError> {
        self.reheats += 1;
        let count = self.reheats;
        self.tell(StructuralStep::Reheats(count));
        self.tell(StructuralStep::Activity(StructuralActivity::Reheating {
            count,
        }));
        let best_active = active_layers(&self.shared, &self.best.front, &self.best.back).to_vec();
        let kicked = {
            let kinds = self.kinds.clone();
            let context = self.shared.mutation_context(&kinds);
            basin_kick_with_limit(
                &best_active,
                &context,
                &mut self.rng,
                self.shared.settings.max_layers,
            )
        };
        let other = match self.shared.side {
            Side::Front => self.current.back.clone(),
            Side::Back => self.current.front.clone(),
        };
        let design = self.shared.design_for(&kicked, &other);
        match self.shared.refine(&design, true) {
            Err(SynthError::Stopped) => return Err(SynthError::Stopped),
            Ok(refined) => {
                self.current = refined.scored.clone();
                if refined.scored.merit < self.best.merit - NEW_BEST_GAIN
                    && self.record_best(&refined.scored, "perturb", None)
                {
                    return Ok(Flow::End(StructuralEnd::Target(self.best.merit)));
                }
            }
            Err(_) => self.current = self.best.clone(),
        }
        self.cycle_start = iteration + 1;
        self.no_improve = 0;
        Ok(Flow::Continue)
    }

    fn iterate_once(&mut self, iteration: usize) -> Result<Flow, SynthError> {
        let settings = self.shared.settings;
        self.iteration = iteration;
        self.tell(StructuralStep::Iteration(iteration));
        self.regrid_if_grown()?;
        let end_temperature = settings.temperature * 0.005;
        let temperature = if settings.deep_search {
            let period = settings.max_iterations.max(40);
            deep_temperature(
                iteration - self.cycle_start,
                period,
                settings.temperature,
                end_temperature,
            )
        } else {
            temperature_at(
                iteration as f64 / settings.max_iterations as f64,
                settings.temperature,
                end_temperature,
            )
        };
        self.tell(StructuralStep::Temperature(temperature));
        if let Some(budget) = settings.deep_budget
            && self.elapsed() >= budget
        {
            return Ok(Flow::End(StructuralEnd::Budget));
        }
        let (proposals, reason) = self.generate_proposals()?;
        if let Some(end) = reason {
            return Ok(Flow::End(end));
        }
        let split = self.refine_proposals(&proposals)?;
        if self.accept(split, &proposals, temperature) {
            return Ok(Flow::End(StructuralEnd::Target(self.best.merit)));
        }
        self.update_iteration_state(iteration);
        if self.no_improve >= self.patience {
            return if settings.deep_search {
                Ok(Flow::Reheat)
            } else {
                Ok(Flow::End(StructuralEnd::Patience(self.patience)))
            };
        }
        Ok(Flow::Continue)
    }

    fn iterate(&mut self) -> Result<StructuralEnd, SynthError> {
        let settings = self.shared.settings;
        self.check_stop()?;
        if self.best.merit < settings.target_merit {
            return Ok(StructuralEnd::Target(self.best.merit));
        }
        let last = if settings.deep_search {
            ITERATION_LIMIT
        } else {
            settings.max_iterations
        };
        for iteration in 1..=last {
            self.check_stop()?;
            let flow = match self.iterate_once(iteration)? {
                Flow::Reheat => self.reheat(iteration)?,
                flow => flow,
            };
            if let Flow::End(end) = flow {
                return Ok(end);
            }
        }
        Ok(if settings.deep_search {
            StructuralEnd::IterationLimit
        } else {
            StructuralEnd::MaxIterations
        })
    }
}

/// Searches the structure of `design` against `rows`: every enabled row, the thickness limits
/// included, which the designs are scored on; the refinements fit the rows without the limits,
/// which `d_min_nm` and `d_max_nm` stand in for. The pool is the ids of the materials a
/// proposal may add. The run works on the coating the surface mode optimizes. A stop ends it in
/// [`SynthError::Stopped`].
pub fn run_structural_with(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &StructuralSettings,
    stop: Stop<'_>,
    observer: &mut dyn StructuralObserver,
) -> Result<StructuralOutcome, SynthError> {
    run_structural_on(design, rows, pool, settings, None, stop, observer)
}

/// Searches a recipe's structure using the merit of its enabled environments.
pub fn run_structural_in_environments(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &StructuralSettings,
    environments: NeedleEnvironments<'_>,
    stop: Stop<'_>,
    observer: &mut dyn StructuralObserver,
) -> Result<StructuralOutcome, SynthError> {
    run_structural_on(
        design,
        rows,
        pool,
        settings,
        Some(environments),
        stop,
        observer,
    )
}

fn run_structural_on(
    design: &Design,
    rows: &[Operand],
    pool: &[String],
    settings: &StructuralSettings,
    environments: Option<NeedleEnvironments<'_>>,
    stop: Stop<'_>,
    observer: &mut dyn StructuralObserver,
) -> Result<StructuralOutcome, SynthError> {
    settings.check()?;
    let enabled: Vec<Operand> = rows.iter().filter(|op| op.enabled).cloned().collect();
    let (enabled, environments) = match environments {
        Some(env) => match env.merit.base_rows(design, &enabled, stop)? {
            Some(base) => (base, None),
            None => (enabled, Some(env)),
        },
        None => (enabled, None),
    };
    let fitted: Vec<Operand> = enabled
        .iter()
        .filter(|op| !matches!(op.kind, Kind::Constraint { .. }))
        .cloned()
        .collect();
    if !fitted.iter().any(|op| op.enabled) {
        return Err(SynthError::NoRows);
    }
    if let Some(env) = environments {
        env.merit.groups(design, &fitted, stop)?;
    }
    let kinds: Vec<Mutation> = MUTATIONS
        .into_iter()
        .filter(|k| settings.kinds.contains(k))
        .collect();
    let needs_pool = kinds.iter().any(|k| k.free_layers_added() > 0);
    let without_pool = kinds.iter().any(|k| k.free_layers_added() == 0);
    if needs_pool && pool.is_empty() && !without_pool {
        return Err(SynthError::NoMaterials);
    }
    let refine_rows = densify_for_run(fitted, design);
    let by_id: HashMap<&str, &Operand> =
        refine_rows.iter().map(|op| (op.id.as_str(), op)).collect();
    let score_rows: Vec<Operand> = enabled
        .iter()
        .map(|op| {
            by_id
                .get(op.id.as_str())
                .map_or_else(|| op.clone(), |row| (*row).clone())
        })
        .collect();
    let side = match design.surface_mode() {
        "back_only" => Side::Back,
        _ => Side::Front,
    };
    let empty = Held {
        merit: f64::INFINITY,
        optical_merit: None,
        front: Vec::new(),
        back: Vec::new(),
    };
    let history = &settings.history;
    let mut chain = Chain {
        shared: Shared {
            settings,
            pool,
            start: design,
            refine_rows,
            score_rows,
            environments,
            side,
            symmetric: design.surface_mode() == "symmetric",
            stop,
        },
        observer,
        rng: Rng::new(settings.seed),
        kinds,
        best: empty.clone(),
        current: empty,
        started: Instant::now(),
        previous_best: f64::INFINITY,
        no_improve: 0,
        patience: 15.max((settings.max_iterations as f64 / 3.0).round() as usize),
        accepts: 0,
        attempts: 0,
        trend_iteration: history.trend_iteration,
        generation: history.generation,
        cycle_start: 1,
        reheats: 0,
        iteration: 0,
    };
    chain.tell(StructuralStep::Seed(settings.seed));
    chain.tell(StructuralStep::Activity(StructuralActivity::Baseline));
    if let Err(reason) = chain.establish_baseline()? {
        return Ok(StructuralOutcome {
            end: StructuralEnd::RefineFailed(reason),
            best: None,
            iterations: 0,
            reheats: 0,
            seed: settings.seed,
        });
    }
    let end = chain.iterate()?;
    let best = chain.shown(&chain.best.clone());
    Ok(StructuralOutcome {
        end,
        best: Some(best),
        iterations: chain.iteration,
        reheats: chain.reheats,
        seed: settings.seed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::AtomicBool;

    #[derive(Default)]
    struct Collector {
        steps: Vec<StructuralStep>,
        rows: Vec<StructuralRow>,
    }

    impl StructuralObserver for Collector {
        fn step(&mut self, step: &StructuralStep) {
            self.steps.push(step.clone());
        }
        fn row(&mut self, row: &StructuralRow) {
            self.rows.push(row.clone());
        }
    }

    fn antireflection() -> Design {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        design
    }

    fn pool() -> Vec<String> {
        vec!["builtin:MgF2".into(), "builtin:TiO2".into()]
    }

    fn settings() -> StructuralSettings {
        StructuralSettings {
            max_iterations: 6,
            target_merit: 1e-9,
            refine_iterations: 12,
            d_min_nm: 15.0,
            max_layers: 4,
            method: Method::ConjugateGradient,
            threads: 3,
            seed: 7,
            ..StructuralSettings::default()
        }
    }

    fn run(
        settings: &StructuralSettings,
        stop: Stop<'_>,
    ) -> (Result<StructuralOutcome, SynthError>, Collector) {
        let design = antireflection();
        let rows = Operand::rows_of(&design);
        let mut seen = Collector::default();
        let outcome = run_structural_with(&design, &rows, &pool(), settings, stop, &mut seen);
        (outcome, seen)
    }

    #[test]
    fn a_run_lowers_the_merit_and_tells_its_steps_and_rows() {
        let (outcome, seen) = run(&settings(), Stop::never());
        let outcome = outcome.unwrap();
        let best = outcome.best.expect("a best design");
        let baseline = seen.rows.first().expect("the starting design's row");
        assert_eq!(baseline.generation, 0);
        assert_eq!(baseline.kind, "baseline");
        assert!(best.merit <= baseline.merit);
        assert!(best.layers <= 4);
        assert_eq!(outcome.end, StructuralEnd::MaxIterations);
        assert_eq!(outcome.iterations, 6);
        assert!(matches!(seen.steps.first(), Some(StructuralStep::Seed(7))));
        assert!(
            seen.steps
                .iter()
                .any(|s| matches!(s, StructuralStep::Started(_)))
        );
        assert!(
            seen.steps
                .iter()
                .any(|s| matches!(s, StructuralStep::Trend { .. }))
        );
        let numbers: Vec<usize> = seen.rows.iter().map(|r| r.generation).collect();
        assert!(numbers.windows(2).all(|w| w[0] < w[1]), "{numbers:?}");
        assert!(seen.rows.iter().skip(1).all(|r| r.merit.is_finite()));
    }

    #[test]
    fn the_same_seed_and_threads_repeat_the_run() {
        let first = run(&settings(), Stop::never()).0.unwrap();
        let second = run(&settings(), Stop::never()).0.unwrap();
        let (a, b) = (first.best.unwrap(), second.best.unwrap());
        assert_eq!(a.merit, b.merit);
        assert_eq!(a.layers, b.layers);
    }

    #[test]
    fn a_stop_ends_the_run_and_a_settings_failure_is_named() {
        let flag = AtomicBool::new(true);
        assert!(matches!(
            run(&settings(), Stop::when(&flag)).0,
            Err(SynthError::Stopped)
        ));
        let bad = StructuralSettings {
            max_iterations: 0,
            ..settings()
        };
        assert!(matches!(
            run(&bad, Stop::never()).0,
            Err(SynthError::Settings(_))
        ));
    }

    #[test]
    fn a_run_without_rows_or_without_materials_to_add_is_refused() {
        let design = antireflection();
        let none = run_structural_with(
            &design,
            &[],
            &pool(),
            &settings(),
            Stop::never(),
            &mut Collector::default(),
        );
        assert!(matches!(none, Err(SynthError::NoRows)));
        let rows = Operand::rows_of(&design);
        let growth = StructuralSettings {
            kinds: vec![Mutation::Add, Mutation::Split],
            ..settings()
        };
        let empty = run_structural_with(
            &design,
            &rows,
            &[],
            &growth,
            Stop::never(),
            &mut Collector::default(),
        );
        assert!(matches!(empty, Err(SynthError::NoMaterials)));
    }

    #[test]
    fn deep_search_ends_on_its_time() {
        let deep = StructuralSettings {
            deep_search: true,
            deep_budget: Some(Duration::ZERO),
            ..settings()
        };
        let outcome = run(&deep, Stop::never()).0.unwrap();
        assert_eq!(outcome.end, StructuralEnd::Budget);
    }

    #[test]
    fn the_layer_limit_ends_a_run_that_can_only_grow() {
        let growth = StructuralSettings {
            kinds: vec![Mutation::Add, Mutation::Split],
            max_layers: 1,
            ..settings()
        };
        let outcome = run(&growth, Stop::never()).0.unwrap();
        assert_eq!(outcome.end, StructuralEnd::LayerLimit);
    }

    #[test]
    fn a_locked_host_cannot_be_split_by_a_needle() {
        let mut design = antireflection();
        design.front_layers[0].locked = Some(true);
        design.front_layers.push(Layer::new("builtin:SiO2", 80.0));
        let sites = [
            (Place::Gap(0), Some(1)),
            (
                Place::Inside {
                    layer: 0,
                    fraction: 0.5,
                },
                None,
            ),
            (
                Place::Inside {
                    layer: 1,
                    fraction: 0.5,
                },
                Some(2),
            ),
        ];
        for (site, expected) in sites {
            let needle = Candidate {
                side: Side::Front,
                site,
                material: "builtin:TiO2".into(),
                d_merit: -1.0,
                gradient: -1.0,
            };
            let added = needle
                .can_insert(&design.front_layers)
                .then(|| needle_free_layers(site));
            assert_eq!(added, expected);
            if let Some(added) = added {
                let after = needle.insert(&design, 20.0);
                assert_eq!(free_layer_count(&after.front_layers), 1 + added);
            }
        }
    }

    #[test]
    fn a_matching_target_stops_at_the_baseline_and_keeps_a_locked_layer() {
        let mut design = antireflection();
        design.front_layers[0] = Layer::new("builtin:TiO2", 50.0);
        design.front_layers[0].locked = Some(true);
        let mut rows = vec![Operand::from_value(&json!({
            "id": "r", "type": "R", "enabled": true, "lambdaStart": 550,
            "aoi": 0, "pol": "avg", "target": 0, "weight": 1
        }))];
        rows[0].target = tf_merit::evaluate(&design, &rows).unwrap().values[0].unwrap();
        let settings = StructuralSettings {
            max_iterations: 4,
            target_merit: 0.02,
            seeds: vec![StructuralSeed {
                name: "replacement".into(),
                layers: vec![Layer::new("builtin:MgF2", 100.0)],
            }],
            ..settings()
        };
        let mut seen = Collector::default();
        let result =
            run_structural_with(&design, &rows, &pool(), &settings, Stop::never(), &mut seen)
                .unwrap();
        assert_eq!(result.end, StructuralEnd::Target(0.0));
        assert_eq!(result.iterations, 0);
        assert_eq!(result.best.unwrap().front, design.front_layers);
        assert_eq!(seen.rows.len(), 1);
        assert_eq!(seen.rows[0].kind, "baseline");
    }

    #[test]
    fn each_move_in_a_basin_kick_respects_the_remaining_free_slots() {
        let pool = pool();
        let cx = MutationContext {
            pool: &pool,
            kinds: &[Mutation::Add, Mutation::Split],
            jitter: 0.1,
            d_min_nm: 1.0,
            d_max_nm: 500.0,
            add_max_nm: 100.0,
        };
        let mut layers = antireflection().front_layers;
        let mut locked = Layer::new("builtin:SiO2", 40.0);
        locked.locked = Some(true);
        layers.push(locked);
        for seed in 1..=32 {
            let kicked = basin_kick_with_limit(&layers, &cx, &mut Rng::new(seed), 2);
            assert_eq!(free_layer_count(&kicked), 2);
            assert_eq!(kicked.len(), 3);
            assert_eq!(
                basin_kick_with_limit(&kicked, &cx, &mut Rng::new(seed), 1),
                kicked
            );
        }
    }

    #[test]
    fn an_over_limit_input_can_continue_but_an_over_limit_seed_cannot_replace_it() {
        let mut design = antireflection();
        design.front_layers.push(Layer::new("builtin:TiO2", 40.0));
        let rows = Operand::rows_of(&design);
        let mut extra = design.front_layers.clone();
        extra.push(Layer::new("builtin:SiO2", 60.0));
        let settings = StructuralSettings {
            max_layers: 1,
            kinds: vec![Mutation::Add, Mutation::Split],
            refine_iterations: 0,
            seeds: vec![StructuralSeed {
                name: "extra".into(),
                layers: extra,
            }],
            ..settings()
        };
        let mut seen = Collector::default();
        let result =
            run_structural_with(&design, &rows, &pool(), &settings, Stop::never(), &mut seen)
                .unwrap();
        assert_eq!(result.end, StructuralEnd::LayerLimit);
        let best = result.best.unwrap();
        assert_eq!(best.layers, 2);
        assert_eq!(
            best.front
                .iter()
                .map(Layer::thickness_nm)
                .collect::<Vec<_>>(),
            [100.0, 40.0]
        );
        assert_eq!(seen.rows.len(), 1);
        assert_eq!(seen.rows[0].kind, "baseline");
    }
}
