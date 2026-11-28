//! The deep needle cycle (the lab's `needle_run` with deep = 1, insert = optimal, race on) and its
//! joint moves. Trubetskov, Appl. Opt. 59, A75 (2020), pp. A76-A77: a needle at every local minimum
//! of P along the depth, for every material, each design refined, and the lowest refined merit
//! taken. The refinements of a step are raced by successive halving. Under a floor, when no needle
//! gains, the joint moves are tried: a pair (two floor-thick layers around a spacer) at the best
//! candidates of each material, and the deletion of each layer held at the floor.
//!
//! Preparations and refinements run as rung jobs on the runner; the needle scan and every decision
//! run on the calling thread, in index order.

use super::film::{Film, Held};
use super::needle::{GAIN_TOL, HELD_TOL, MAX_CANDIDATES, Needle, SPACERS, Window, scan_window};
use super::prep::Prep;
use super::race::Raced;
use super::run::Run;
use crate::error::SynthError;
use std::collections::HashMap;

/// The deepest scan a step takes, and the candidates per material a pair is tried at.
pub const MAX_DEEP: usize = 64;
pub const PAIR_M: usize = 8;

/// Why a cycle ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CycleEnd {
    MaxLayers,
    Stopped,
    Enough,
    Optimal,
    NoGain,
}

/// A cycle's result.
#[derive(Clone, Debug)]
pub struct Cycled {
    pub layers: Vec<Film>,
    pub mf: f64,
    pub end: CycleEnd,
}

/// The lowest standing merit, ties to the lower index; None when it does not lower `mf` by more
/// than the gain tolerance.
fn best_gain(raced: Vec<Raced>, mf: f64) -> Option<Held> {
    let mut best: Option<Raced> = None;
    for it in raced {
        if it.mf < best.as_ref().map_or(f64::INFINITY, |b| b.mf) {
            best = Some(it);
        }
    }
    best.filter(|b| b.mf < mf * (1.0 - GAIN_TOL)).map(|b| Held {
        layers: b.layers,
        mf: b.mf,
    })
}

/// A pair per spacer at the first [`PAIR_M`] candidates of each material, spacers in floors.
fn pair_preps(floor: f64, cands: &[Needle]) -> Vec<Prep> {
    let mut seen: HashMap<&str, usize> = HashMap::new();
    let mut out = Vec::new();
    for cand in cands {
        let count = seen.entry(cand.material.as_str()).or_insert(0);
        *count += 1;
        if *count <= PAIR_M {
            out.extend(SPACERS.iter().map(|s| Prep::Pair {
                cand: cand.clone(),
                spacer_nm: s * floor,
            }));
        }
    }
    out
}

/// The pairs (none on an empty design, which has no spacer material), then a deletion of every layer
/// held at the floor.
fn joint_preps(floor: f64, layers: &[Film], cands: &[Needle]) -> Vec<Prep> {
    let limit = floor * (1.0 + HELD_TOL);
    let mut preps = if layers.is_empty() {
        Vec::new()
    } else {
        pair_preps(floor, cands)
    };
    preps.extend(
        layers
            .iter()
            .enumerate()
            .filter(|(_, l)| l.thickness <= limit)
            .map(|(k, _)| Prep::Delete(k)),
    );
    preps
}

/// The joint moves from `cur` raced; the best refined design when it lowers `cur.mf`.
pub fn joint_step(run: &Run<'_>, cur: &Held, cands: &[Needle]) -> Result<Option<Held>, SynthError> {
    let preps = joint_preps(run.ev.spec().floor, &cur.layers, cands);
    if preps.is_empty() {
        return Ok(None);
    }
    Ok(best_gain(
        run.race_on_runner(preps, &cur.layers, None)?,
        cur.mf,
    ))
}

/// Every candidate at its best thickness, raced; the best when it gains.
fn deep_step(run: &Run<'_>, cur: &Held, cands: &[Needle]) -> Result<Option<Held>, SynthError> {
    let preps = cands
        .iter()
        .map(|cand| Prep::Needle {
            cand: cand.clone(),
            mf0: cur.mf,
        })
        .collect();
    Ok(best_gain(
        run.race_on_runner(preps, &cur.layers, None)?,
        cur.mf,
    ))
}

fn cycle_stop(run: &Run<'_>, layers: &[Film]) -> Option<CycleEnd> {
    let spec = run.ev.spec();
    if layers.len() >= spec.max_layers {
        Some(CycleEnd::MaxLayers)
    } else if run.stopped() {
        Some(CycleEnd::Stopped)
    } else if run.log.trace.enough(spec.target_mf) {
        Some(CycleEnd::Enough)
    } else {
        None
    }
}

/// The next design of the cycle, or a reason to end it. With pairs and a floor, the joint moves when
/// no needle gains or none exists.
fn next_design(
    run: &Run<'_>,
    cur: &Held,
    pairs: bool,
) -> Result<Result<Held, CycleEnd>, SynthError> {
    let cands = scan_window(
        &run.ev,
        &cur.layers,
        Window {
            minima: true,
            ..Window::whole(&cur.layers, MAX_DEEP.min(MAX_CANDIDATES))
        },
    );
    let moved = if cands.is_empty() {
        None
    } else {
        deep_step(run, cur, &cands)?
    };
    let next = match moved {
        Some(next) => Some(next),
        None if pairs && run.ev.spec().floor > 0.0 => joint_step(run, cur, &cands)?,
        None => None,
    };
    if let Some(next) = next {
        return Ok(Ok(next));
    }
    if run.stopped() {
        return Ok(Err(CycleEnd::Stopped));
    }
    Ok(Err(if cands.is_empty() {
        CycleEnd::Optimal
    } else {
        CycleEnd::NoGain
    }))
}

/// Refine, then deep steps until one of the stops. Records every design it holds to the run's log.
pub fn deep_needle_cycle(
    run: &mut Run<'_>,
    layers: &[Film],
    pairs: bool,
) -> Result<Cycled, SynthError> {
    let mut cur = run.refine_on_runner(layers)?;
    run.log.record(cur.mf, &cur.layers);
    loop {
        if let Some(end) = cycle_stop(run, &cur.layers) {
            return Ok(Cycled {
                layers: cur.layers,
                mf: cur.mf,
                end,
            });
        }
        match next_design(run, &cur, pairs)? {
            Ok(next) => {
                cur = next;
                run.log.record(cur.mf, &cur.layers);
            }
            Err(end) => {
                return Ok(Cycled {
                    layers: cur.layers,
                    mf: cur.mf,
                    end,
                });
            }
        }
    }
}
