//! The acceptance rule of the search: record-to-record travel over a round's results in child order,
//! with a deviation that falls over the run (the starting one for a stale chain); a chain away from
//! its record that accepts nothing goes back to it; and every `segment` rounds the operator weights
//! move toward the scores the children earned. Dueck, J. Comput. Phys. 104, 86 (1993); Ropke and
//! Pisinger, Transp. Sci. 40, 455 (2006).

use super::film::{Held, same_design};
use super::moves::{DESTROYS, Move, REPAIRS};
use super::needle::GAIN_TOL;
use super::search::SearchOpts;

/// One value per destroy and per repair operator.
#[derive(Clone, Debug, PartialEq)]
pub struct PerOperator {
    pub destroy: Vec<f64>,
    pub repair: Vec<f64>,
}

impl PerOperator {
    pub fn filled(value: f64) -> PerOperator {
        PerOperator {
            destroy: vec![value; DESTROYS.len()],
            repair: vec![value; REPAIRS.len()],
        }
    }

    fn count(&mut self, m: &Move, value: f64) {
        self.destroy[m.destroy] += value;
        self.repair[m.repair] += value;
    }
}

/// What a round's judging reads and changes.
pub struct Chain {
    pub o: SearchOpts,
    pub round: usize,
    pub inc: Held,
    pub rec: Held,
    pub best: Held,
    pub at_rec: bool,
    pub rrec: usize,
    pub stay: usize,
    pub gone: Vec<Held>,
    pub weights: PerOperator,
    pub score: PerOperator,
    pub uses: PerOperator,
    pub new_bests: PerOperator,
    pub since: usize,
    pub rb: usize,
    pub accepted: usize,
    pub restarted: usize,
    pub returned: usize,
}

/// A child's result.
#[derive(Clone, Debug)]
pub struct Result1 {
    pub mv: Move,
    pub layers: Vec<super::film::Film>,
    pub mf: f64,
}

struct Levels {
    accept: f64,
    falling: f64,
}

/// The deviation falls from rrt to 0 over the rounds; a stale chain accepts by rrt.
fn levels(s: &Chain) -> Levels {
    let SearchOpts {
        rrt, rounds, stale, ..
    } = s.o;
    let t = rrt
        * if rounds > 1 {
            1.0 - s.round as f64 / (rounds - 1) as f64
        } else {
            0.0
        };
    let tc = if s.stay >= stale { rrt } else { t };
    Levels {
        accept: s.rec.mf * (1.0 + tc),
        falling: s.rec.mf * (1.0 + t),
    }
}

/// A child that comes back to the incumbent, or to a design the chain went back to its record from,
/// is no move.
fn is_move(s: &Chain, c: &Result1, n_ref: &dyn Fn(&str) -> f64) -> bool {
    if !c.mf.is_finite() {
        return false;
    }
    let held = Held {
        layers: c.layers.clone(),
        mf: c.mf,
    };
    if same_design(n_ref, &held, &s.inc) {
        return false;
    }
    !s.gone.iter().any(|g| same_design(n_ref, g, &held))
}

/// Below the record, below the incumbent, within the level.
fn child_score(s: &Chain, c: &Result1, accept: f64) -> f64 {
    let o = &s.o;
    if c.mf < s.rec.mf * (1.0 - GAIN_TOL) {
        o.score_best
    } else if c.mf < s.inc.mf * (1.0 - GAIN_TOL) {
        o.score_better
    } else if c.mf <= accept {
        o.score_accepted
    } else {
        0.0
    }
}

/// Every child counts a use of its operators; the moves score and the lowest merit among them is
/// the round's best, ties to the earlier.
fn score_children(
    s: &mut Chain,
    results: &[Result1],
    accept: f64,
    n_ref: &dyn Fn(&str) -> f64,
) -> Option<usize> {
    let mut best: Option<usize> = None;
    for (i, c) in results.iter().enumerate() {
        s.uses.count(&c.mv, 1.0);
        if !is_move(s, c, n_ref) {
            continue;
        }
        if best.is_none_or(|b| c.mf < results[b].mf) {
            best = Some(i);
        }
        let score = child_score(s, c, accept);
        s.score.count(&c.mv, score);
    }
    best
}

/// The chain moves to the child.
fn accept_child(s: &mut Chain, c: &Held, falling: f64, n_ref: &dyn Fn(&str) -> f64) {
    if c.mf > falling {
        s.restarted += 1;
    }
    s.inc = c.clone();
    s.stay = 0;
    s.accepted += 1;
    s.at_rec = same_design(n_ref, &s.inc, &s.rec);
    if s.at_rec {
        s.stay = s.rrec;
    }
}

/// Back to the record; the incumbent left is no move from now on.
fn return_to_record(s: &mut Chain) {
    s.gone.push(s.inc.clone());
    s.inc = s.rec.clone();
    s.stay = s.rrec;
    s.at_rec = true;
    s.returned += 1;
}

/// The round's best child below the record becomes the record; within the accept level it becomes
/// the incumbent; otherwise a chain away from its record goes back to it.
fn move_chain(s: &mut Chain, c: Option<&Held>, lv: &Levels, n_ref: &dyn Fn(&str) -> f64) {
    s.stay += 1;
    if s.at_rec {
        s.rrec += 1;
    }
    if let Some(c) = c.filter(|c| c.mf < s.rec.mf * (1.0 - GAIN_TOL)) {
        s.rec = c.clone();
        s.rrec = 0;
    }
    match c {
        Some(c) if c.mf <= lv.accept => accept_child(s, c, lv.falling, n_ref),
        _ if !s.at_rec => return_to_record(s),
        _ => {}
    }
}

/// One round of results ({ move, layers, mf } in child order): scores, a new best below
/// `best.mf * (1 - GAIN_TOL)`, then the chain's move. Returns the round's best child (none when no
/// child is a move) and whether it is a new best.
pub fn judge_round(
    s: &mut Chain,
    results: &[Result1],
    n_ref: &dyn Fn(&str) -> f64,
) -> (Option<usize>, bool) {
    let lv = levels(s);
    let best = score_children(s, results, lv.accept, n_ref);
    let c = best.map(|i| Held {
        layers: results[i].layers.clone(),
        mf: results[i].mf,
    });
    s.since += 1;
    let new_best = c
        .as_ref()
        .is_some_and(|c| c.mf < s.best.mf * (1.0 - GAIN_TOL));
    if new_best {
        let (c, i) = (
            c.clone().expect("a new best has a child"),
            best.expect("a new best has a child"),
        );
        s.best = c;
        s.since = 0;
        s.rb = s.round;
        let mv = results[i].mv.clone();
        s.new_bests.count(&mv, 1.0);
    }
    move_chain(s, c.as_ref(), &lv, n_ref);
    (best, new_best)
}

/// Every `segment` rounds each operator used moves its weight toward its mean score; scores and
/// uses start again.
pub fn reweigh(s: &mut Chain) {
    let (segment, react) = (s.o.segment, s.o.react);
    if !(s.round + 1).is_multiple_of(segment.max(1)) {
        return;
    }
    let blend = |weights: &[f64], uses: &[f64], score: &[f64]| -> Vec<f64> {
        (0..weights.len())
            .map(|i| {
                if uses[i] != 0.0 {
                    (1.0 - react) * weights[i] + react * score[i] / uses[i]
                } else {
                    weights[i]
                }
            })
            .collect()
    };
    s.weights = PerOperator {
        destroy: blend(&s.weights.destroy, &s.uses.destroy, &s.score.destroy),
        repair: blend(&s.weights.repair, &s.uses.repair, &s.score.repair),
    };
    s.score = PerOperator::filled(0.0);
    s.uses = PerOperator::filled(0.0);
}
