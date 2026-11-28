//! Gradual evolution of the deep synthesis (Tikhonravov, Trubetskov and DeBell, SPIE 5250, 312
//! (2004), and Appl. Opt. 46, 704 (2007)): from no design, or from a given one, a forced step that
//! grows the total optical thickness, then the deep needle cycle, until one of the stops. As the
//! giga4 method runs it: deep search, outer steps, joint moves once the steps stall, raced
//! refinements, the cycle stop and the keep-patience stop.
//!
//! Each forced step is taken to its next minimum and refined (Trubetskov, Appl. Opt. 59, A75, 2020,
//! p. A76), the refinements raced; a step refined back to where it started is out. The best step
//! goes through the needle cycle; when the cycle takes the design back to the previous step's, the
//! next-best step is tried, up to `retries`.

use super::cycle::{CycleEnd, deep_needle_cycle};
use super::film::{Film, Held, same_design};
use super::prep::Prep;
use super::run::{DeepEvent, Run};
use super::steps::forced_steps;
use super::trace::Keeper;
use crate::error::SynthError;

/// The method's constants of gradual evolution.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeOpts {
    pub outer: bool,
    pub pairs: bool,
    pub cycle: bool,
    pub patience: usize,
    pub retries: usize,
    pub keep_patience: usize,
}

impl GeOpts {
    pub const DEFAULT: GeOpts = GeOpts {
        outer: true,
        pairs: true,
        cycle: true,
        patience: 20,
        retries: 5,
        keep_patience: 4,
    };
}

/// A new best merit is below the old one times (1 - this).
pub const BEST_TOL: f64 = 1e-9;

/// Why gradual evolution ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GeStop {
    Target,
    MaxLayers,
    NoStep,
    Undone,
    Stalled,
    Enough,
    Cycle,
    Kept,
    Stopped,
}

impl GeStop {
    /// The name a window reads: target, maxLayers, noStep, undone, stalled, enough, cycle, kept or
    /// stopped.
    pub fn name(self) -> &'static str {
        match self {
            GeStop::Target => "target",
            GeStop::MaxLayers => "maxLayers",
            GeStop::NoStep => "noStep",
            GeStop::Undone => "undone",
            GeStop::Stalled => "stalled",
            GeStop::Enough => "enough",
            GeStop::Cycle => "cycle",
            GeStop::Kept => "kept",
            GeStop::Stopped => "stopped",
        }
    }
}

/// What gradual evolution reports.
#[derive(Clone, Debug)]
pub struct Evolved {
    pub best: Option<Held>,
    pub reason: GeStop,
    pub steps: usize,
}

/// One forced step at its minimum and refined.
struct Candidate {
    idx: usize,
    layers: Vec<Film>,
    mf: f64,
}

/// Every forced step at its next minimum and refined, raced; a step whose refinement ends on the
/// design it started from is out of the race and of the list. The lowest refined merit first, ties
/// in listed order, the ones out (infinite merit) last.
fn forced_candidates(
    run: &Run<'_>,
    layers: &[Film],
    outer: bool,
) -> Result<Vec<Candidate>, SynthError> {
    let spec = run.spec();
    let steps = forced_steps(layers, &spec.pool, outer);
    let from = Held {
        layers: layers.to_vec(),
        mf: run.ev.mf(layers),
    };
    let n_ref = |m: &str| spec.n_ref(m);
    let back_to_d = |r: &[Film], mf: f64| {
        same_design(
            &n_ref,
            &Held {
                layers: r.to_vec(),
                mf,
            },
            &from,
        )
    };
    let preps = steps.iter().cloned().map(Prep::Step).collect();
    let raced = run.race_on_runner(preps, layers, Some(&back_to_d))?;
    let mut out: Vec<Candidate> = raced
        .into_iter()
        .enumerate()
        .map(|(idx, it)| {
            let back = it.mf.is_finite() && back_to_d(&it.layers, it.mf);
            Candidate {
                idx,
                mf: if back { f64::INFINITY } else { it.mf },
                layers: it.layers,
            }
        })
        .collect();
    out.sort_by(|a, b| {
        a.mf.partial_cmp(&b.mf)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.idx.cmp(&b.idx))
    });
    Ok(out)
}

struct Ge {
    opts: GeOpts,
    d: Vec<Film>,
    best: Option<Held>,
    prev: Option<Held>,
    seen: Vec<Held>,
    since_best: usize,
    since_kept: usize,
    kept_mf: f64,
    steps: usize,
}

enum Taken {
    Moved { design: Held, saw: bool },
    Ended(GeStop),
}

/// The needle cycle from the best steps, best first, until one does not come back to the previous
/// step's design.
fn try_candidates(g: &Ge, run: &mut Run<'_>, valid: &[Candidate]) -> Result<Taken, SynthError> {
    let pairs = g.opts.pairs && g.since_best > 0;
    for c in valid.iter().take(g.opts.retries) {
        let r = deep_needle_cycle(run, &c.layers, pairs)?;
        let saw = r.end == CycleEnd::Enough || run.log.trace.enough(run.ev.spec().target_mf);
        let design = Held {
            layers: r.layers,
            mf: r.mf,
        };
        let n_ref = |m: &str| run.ev.spec().n_ref(m);
        if !g
            .prev
            .as_ref()
            .is_some_and(|prev| same_design(&n_ref, &design, prev))
        {
            return Ok(Taken::Moved { design, saw });
        }
        if r.end == CycleEnd::Stopped || saw {
            return Ok(Taken::Ended(if r.end == CycleEnd::Stopped {
                GeStop::Stopped
            } else {
                GeStop::Enough
            }));
        }
    }
    Ok(Taken::Ended(GeStop::Undone))
}

/// The forced steps, then the needle cycle from the best of them.
fn take_step(g: &Ge, run: &mut Run<'_>) -> Result<Taken, SynthError> {
    let cands = forced_candidates(run, &g.d, g.opts.outer)?;
    if run.stopped() {
        return Ok(Taken::Ended(GeStop::Stopped));
    }
    let n = cands
        .iter()
        .position(|c| !c.mf.is_finite())
        .unwrap_or(cands.len());
    if n == 0 {
        return Ok(Taken::Ended(GeStop::NoStep));
    }
    try_candidates(g, run, &cands[..n])
}

/// A new best clears the cycle list; otherwise, with cycle, a design met since the last new best
/// ends the run, and so does patience.
fn best_or_stall(g: &mut Ge, run: &Run<'_>, d: &Held) -> Option<GeStop> {
    if d.mf < g.best.as_ref().map_or(f64::INFINITY, |b| b.mf) * (1.0 - BEST_TOL) {
        g.best = Some(d.clone());
        g.since_best = 0;
        g.seen.clear();
        return None;
    }
    if g.opts.cycle {
        let n_ref = |m: &str| run.ev.spec().n_ref(m);
        if g.seen.iter().any(|s| same_design(&n_ref, d, s)) {
            return Some(GeStop::Cycle);
        }
        g.seen.push(d.clone());
    }
    g.since_best += 1;
    (g.since_best >= g.opts.patience).then_some(GeStop::Stalled)
}

/// `keep_patience` steps without a better design in the run's keeper.
fn kept_stop(g: &mut Ge, run: &Run<'_>) -> Option<GeStop> {
    let keep = run.log.keep.as_ref()?;
    if g.opts.keep_patience == 0 {
        return None;
    }
    if keep.mf < g.kept_mf * (1.0 - BEST_TOL) {
        g.kept_mf = keep.mf;
        g.since_kept = 0;
        return None;
    }
    g.since_kept += 1;
    (g.since_kept >= g.opts.keep_patience).then_some(GeStop::Kept)
}

fn end_stop(run: &Run<'_>, d: &Held, saw: bool) -> Option<GeStop> {
    let spec = run.ev.spec();
    if saw {
        Some(GeStop::Enough)
    } else if d.mf <= spec.target_mf {
        Some(GeStop::Target)
    } else if d.layers.len() >= spec.max_layers {
        Some(GeStop::MaxLayers)
    } else {
        None
    }
}

/// The step taken, then the stops in their order.
fn after_move(g: &mut Ge, run: &mut Run<'_>, moved: Held, saw: bool) -> Option<GeStop> {
    g.steps += 1;
    g.d = moved.layers.clone();
    g.prev = Some(moved.clone());
    run.emit(DeepEvent::GeStep {
        step: g.steps,
        layers: moved.layers.clone(),
        mf: moved.mf,
    });
    best_or_stall(g, run, &moved)
        .or_else(|| kept_stop(g, run))
        .or_else(|| end_stop(run, &moved, saw))
}

/// A keeper holding the same design, its merit on the new evaluator's grid.
fn rescored_keeper(run: &Run<'_>, keep: &Keeper) -> Keeper {
    let mut out = Keeper::new(keep.cap);
    if let Some(layers) = &keep.layers {
        out.offer(run.ev.mf(layers), layers);
    }
    out
}

/// A synthesis run's band sample counts grow with the design, so the run may move to a denser grid
/// for the design about to be worked on. Everything compared against later is rescored on it, so
/// merits from two grids are never compared; trace points already recorded stay.
fn regrid(g: &mut Ge, run: &mut Run<'_>) {
    if !run.regrid(&g.d) {
        return;
    }
    let rescore = |run: &Run<'_>, d: &Held| Held {
        layers: d.layers.clone(),
        mf: run.ev.mf(&d.layers),
    };
    g.prev = g.prev.as_ref().map(|d| rescore(run, d));
    g.best = g.best.as_ref().map(|d| rescore(run, d));
    g.seen = g.seen.iter().map(|d| rescore(run, d)).collect();
    if let Some(keep) = run.log.keep.take() {
        run.log.keep = Some(rescored_keeper(run, &keep));
    }
    if g.kept_mf.is_finite() {
        g.kept_mf = run.log.keep.as_ref().map_or(f64::INFINITY, |k| k.mf);
    }
}

/// One pass of the loop: Stop, the regrid, the step and its stops. A reason ends the run.
fn next_step(g: &mut Ge, run: &mut Run<'_>) -> Result<Option<GeStop>, SynthError> {
    if run.stopped() {
        return Ok(Some(GeStop::Stopped));
    }
    regrid(g, run);
    match take_step(g, run)? {
        Taken::Moved { design, saw } => Ok(after_move(g, run, design, saw)),
        Taken::Ended(reason) => Ok(Some(reason)),
    }
}

/// Gradual evolution from `start` (the layers to grow, none for no design). The needle cycles record
/// to the run's log, and the keep-patience stop reads the run's keeper, which a regrid replaces by
/// a rescored keeper.
pub fn run_gradual_evolution(
    run: &mut Run<'_>,
    start: &[Film],
    opts: GeOpts,
) -> Result<Evolved, SynthError> {
    let mut g = Ge {
        opts,
        d: start.to_vec(),
        best: None,
        prev: None,
        seen: Vec::new(),
        since_best: 0,
        since_kept: 0,
        kept_mf: f64::INFINITY,
        steps: 0,
    };
    let reason = loop {
        if let Some(reason) = next_step(&mut g, run)? {
            break reason;
        }
    };
    Ok(Evolved {
        best: g.best,
        reason,
        steps: g.steps,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_defaults_are_the_methods_constants() {
        let o = GeOpts::DEFAULT;
        assert_eq!((o.patience, o.retries, o.keep_patience), (20, 5, 4));
        assert!(o.outer && o.pairs && o.cycle);
    }
}
