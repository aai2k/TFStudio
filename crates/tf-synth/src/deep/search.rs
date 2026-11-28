//! The search over the layer structure (the lab's `run_alns`, one chain): rounds of children drawn
//! from the incumbent, each a destroy and a repair ([`super::moves`]), accepted by record-to-record
//! travel against the chain's record with a deviation that falls over the run, and operator weights
//! adapted to the scores the children earn (Ropke and Pisinger, Transp. Sci. 40, 455 (2006); Dueck,
//! J. Comput. Phys. 104, 86 (1993)).
//!
//! On top of that: a chain whose round of children from an incumbent worse than its record accepts
//! nothing goes back to the record, and a design it went back from is no move afterwards; after
//! `stale` rounds from one incumbent with nothing accepted, the chain accepts by the starting
//! deviation; a child whose destroyed design, repair and window were already run is not run again
//! (the memo).
//!
//! Moves are drawn and destroyed on the calling thread, the children run on the runner, and every
//! decision is made on the calling thread in child order once the round is back, so the result is
//! the same for any thread count.

use super::accept::{Chain, PerOperator, Result1, judge_round, reweigh};
use super::children::{
    MemoEntry, destroy_round, keep_results, resolve_repeats, run_children, trace_children,
};
use super::film::Held;
use super::moves::{DESTROYS, DrawContext, REPAIRS, draw_move, drop_layers};
use super::needle::floor_held;
use super::points::{Point, points_of};
use super::run::{DeepEvent, Run};
use crate::error::SynthError;

/// The search's constants.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SearchOpts {
    pub rounds: usize,
    pub children: usize,
    /// The starting deviation, relative to the record's merit.
    pub rrt: f64,
    /// Rounds between weight updates.
    pub segment: usize,
    /// Rounds without a new best before the stop.
    pub stall: usize,
    /// No stall stop when the search starts from the comb or grew from it.
    pub comb_stall: usize,
    /// Rounds from one incumbent, none accepted, before rrt applies again.
    pub stale: usize,
    pub score_best: f64,
    pub score_better: f64,
    pub score_accepted: f64,
    pub react: f64,
}

impl SearchOpts {
    pub const DEFAULT: SearchOpts = SearchOpts {
        rounds: 60,
        children: 10,
        rrt: 0.1,
        segment: 5,
        stall: 8,
        comb_stall: 0,
        stale: 2,
        score_best: 33.0,
        score_better: 9.0,
        score_accepted: 13.0,
        react: 0.1,
    };
}

/// What the search reports: rounds, children per round, the chain's moves and the operators'
/// new bests and weights.
#[derive(Clone, Debug, PartialEq)]
pub struct SearchStats {
    pub rounds: usize,
    pub children: usize,
    pub accepted: usize,
    pub restarted: usize,
    pub returned: usize,
    pub repeats: usize,
    pub stalled: bool,
    pub since: usize,
    /// New bests by operator, destroys then repairs, by name.
    pub new_bests: Vec<(&'static str, f64)>,
    pub destroy_weights: Vec<f64>,
    pub repair_weights: Vec<f64>,
}

struct Search {
    chain: Chain,
    points: Vec<Point>,
    pass: Vec<usize>,
    memo: Vec<MemoEntry>,
    stall: usize,
    repeats: usize,
    stalled: bool,
}

/// The start the search goes on from: the design within the cap, the comb's design and whether
/// evolution grew from the comb.
pub struct SearchStart {
    pub x: Held,
    pub comb: Option<Held>,
    pub grow_comb: bool,
}

fn search_state(run: &Run<'_>, start: &SearchStart, o: SearchOpts) -> Search {
    let (points, pass) = points_of(&run.ev);
    let from_comb = start.comb.as_ref().is_some_and(|c| c.mf < start.x.mf);
    let inc = if from_comb {
        start.comb.clone().expect("the comb")
    } else {
        start.x.clone()
    };
    Search {
        chain: Chain {
            o,
            round: 0,
            inc: inc.clone(),
            rec: inc.clone(),
            best: inc,
            at_rec: true,
            rrec: 0,
            stay: 0,
            gone: Vec::new(),
            weights: PerOperator::filled(1.0),
            score: PerOperator::filled(0.0),
            uses: PerOperator::filled(0.0),
            new_bests: PerOperator::filled(0.0),
            since: 0,
            rb: 0,
            accepted: 0,
            restarted: 0,
            returned: 0,
        },
        points,
        pass,
        memo: Vec::new(),
        stall: if from_comb || start.grow_comb {
            o.comb_stall
        } else {
            o.stall
        },
        repeats: 0,
        stalled: false,
    }
}

/// `target`, `stopped`, `stalled` or none.
fn stop_reason(s: &Search, run: &Run<'_>) -> Option<&'static str> {
    if s.chain.best.mf <= run.ev.spec().target_mf {
        return Some("target");
    }
    if run.stopped() {
        return Some("stopped");
    }
    let c = &s.chain;
    (s.stall > 0 && c.since >= s.stall && 2 * c.since >= c.rb).then_some("stalled")
}

/// The run may hand an evaluator on a denser grid for the incumbent; everything the search compares
/// against is rescored on it and the memo emptied, since its merits came from the old grid.
fn regrid(s: &mut Search, run: &mut Run<'_>) {
    if !run.regrid(&s.chain.inc.layers) {
        return;
    }
    let rescore = |run: &Run<'_>, d: &Held| Held {
        layers: d.layers.clone(),
        mf: run.ev.mf(&d.layers),
    };
    let (points, pass) = points_of(&run.ev);
    s.points = points;
    s.pass = pass;
    s.memo.clear();
    s.chain.gone = s.chain.gone.iter().map(|d| rescore(run, d)).collect();
    s.chain.inc = rescore(run, &s.chain.inc);
    s.chain.rec = rescore(run, &s.chain.rec);
    s.chain.best = rescore(run, &s.chain.best);
    run.best = Some(s.chain.best.clone());
}

/// The layers held at the floor and those that can drop a half wave, then `children` moves; the
/// draws with no destroy allowed give none.
fn draw_round(s: &Search, run: &mut Run<'_>) -> (Vec<super::moves::Move>, Vec<usize>) {
    let spec = run.spec();
    let layers = &s.chain.inc.layers;
    let bound = floor_held(&run.ev, layers);
    let thick = drop_layers(&spec, layers, &s.points, &s.pass);
    let ctx = DrawContext {
        spec: &spec,
        layers,
        bound: &bound,
        thick: &thick,
        points: &s.points,
        pass: &s.pass,
        destroy_weights: &s.chain.weights.destroy,
        repair_weights: &s.chain.weights.repair,
        ok_repair: [true, spec.floor > 0.0, true],
    };
    let mut moves = Vec::new();
    for _ in 0..s.chain.o.children {
        if let Some(m) = draw_move(&mut run.rng, &ctx) {
            moves.push(m);
        }
    }
    (moves, bound)
}

fn emit_round(s: &Search, run: &mut Run<'_>) {
    let c = &s.chain;
    run.emit(DeepEvent::Round {
        round: c.round + 1,
        incumbent: c.inc.clone(),
        record: c.rec.clone(),
        best: c.best.clone(),
        accepted: c.accepted,
        destroy_weights: c.weights.destroy.clone(),
        repair_weights: c.weights.repair.clone(),
    });
}

/// One round; false when no move could be drawn.
fn search_round(s: &mut Search, run: &mut Run<'_>) -> Result<bool, SynthError> {
    regrid(s, run);
    let (moves, bound) = draw_round(s, run);
    if moves.is_empty() {
        return Ok(false);
    }
    let mut kids = destroy_round(run, &s.memo, &s.chain.inc.layers, &moves, &bound, &s.points);
    run_children(run, &mut kids)?;
    s.repeats += resolve_repeats(&s.memo, &mut kids);
    keep_results(&mut s.memo, &kids);
    trace_children(run, &kids);
    let results: Vec<Result1> = kids
        .iter()
        .map(|k| {
            let out = k.out.as_ref().expect("every child has a result");
            Result1 {
                mv: k.mv.clone(),
                layers: out.layers.clone(),
                mf: out.mf,
            }
        })
        .collect();
    let spec = run.spec();
    let n_ref = |m: &str| spec.n_ref(m);
    let (best, new_best) = judge_round(&mut s.chain, &results, &n_ref);
    if new_best {
        run.best = Some(s.chain.best.clone());
        if let Some(i) = best {
            let mv = &results[i].mv;
            run.emit(DeepEvent::Best {
                round: s.chain.round + 1,
                layers: s.chain.best.layers.clone(),
                mf: s.chain.best.mf,
                destroy: DESTROYS[mv.destroy],
                repair: REPAIRS[mv.repair],
            });
        }
    }
    reweigh(&mut s.chain);
    emit_round(s, run);
    Ok(true)
}

fn stats_of(s: &Search) -> SearchStats {
    let c = &s.chain;
    let mut new_bests: Vec<(&'static str, f64)> = DESTROYS
        .iter()
        .copied()
        .zip(c.new_bests.destroy.iter().copied())
        .collect();
    new_bests.extend(
        REPAIRS
            .iter()
            .copied()
            .zip(c.new_bests.repair.iter().copied()),
    );
    SearchStats {
        rounds: c.round,
        children: c.o.children,
        accepted: c.accepted,
        restarted: c.restarted,
        returned: c.returned,
        repeats: s.repeats,
        stalled: s.stalled,
        since: c.since,
        new_bests,
        destroy_weights: c.weights.destroy.clone(),
        repair_weights: c.weights.repair.clone(),
    }
}

/// The search from `start`, whose design is within the layer cap. The run's best follows the best
/// design so far. Returns the best design within the cap and the statistics.
pub fn run_search(
    run: &mut Run<'_>,
    start: &SearchStart,
    opts: SearchOpts,
) -> Result<(Held, SearchStats), SynthError> {
    let mut s = search_state(run, start, opts);
    run.best = Some(s.chain.best.clone());
    while s.chain.round < opts.rounds {
        let stop = stop_reason(&s, run);
        s.stalled = stop == Some("stalled");
        if stop.is_some() || !search_round(&mut s, run)? {
            break;
        }
        s.chain.round += 1;
    }
    let stats = stats_of(&s);
    Ok((s.chain.best, stats))
}
