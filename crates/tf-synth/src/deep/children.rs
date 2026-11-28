//! The children of a search round: each drawn move destroyed on the calling thread and looked up in
//! the memo of children already run and among the round's earlier children; the rest run on the
//! runner, repeats take the kept result, and what ran goes into the memo and onto the run's trace,
//! all in child order.

use super::film::{Film, Held, Stack, same_bits};
use super::moves::{ChildItem, Move, R_PAIR, R_REFINE, destroy};
use super::run::Run;
use crate::error::SynthError;

/// What a child's outcome depends on beyond its destroyed design: the repair, its window (not for
/// refine) and the spacer (pair only).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MemoKey {
    pub repair: usize,
    pub k0: usize,
    pub k1: usize,
    pub spacer: f64,
}

pub const REFINE_KEY: MemoKey = MemoKey {
    repair: R_REFINE,
    k0: 0,
    k1: 0,
    spacer: 0.0,
};

pub fn memo_key(mv: &Move, k0: usize, k1: usize) -> MemoKey {
    let refine = mv.repair == R_REFINE;
    MemoKey {
        repair: mv.repair,
        k0: if refine { 0 } else { k0 },
        k1: if refine { 0 } else { k1 },
        spacer: if mv.repair == R_PAIR { mv.spacer } else { 0.0 },
    }
}

/// A child run and kept.
#[derive(Clone, Debug)]
pub struct MemoEntry {
    pub dst: Stack,
    pub key: MemoKey,
    pub out: Held,
}

/// The entry of a destroyed design (bit for bit) under a key.
pub fn memo_find(memo: &[MemoEntry], dst: &[Film], key: &MemoKey) -> Option<usize> {
    memo.iter()
        .position(|e| e.key == *key && same_bits(&e.dst, dst))
}

/// One child of a round.
#[derive(Clone, Debug)]
pub struct Kid {
    pub mv: Move,
    pub dst: Stack,
    pub k0: usize,
    pub k1: usize,
    pub key: MemoKey,
    /// The memo entry the child repeats.
    pub src: Option<usize>,
    /// The earlier child of the round it repeats.
    pub dup: Option<usize>,
    /// The destroyed design's kept refinement, which a carve or pair child starts from.
    pub pre: Option<Held>,
    pub out: Option<Held>,
    /// The refinement of the destroyed design, where this child made it.
    pub refined: Option<Held>,
}

impl Kid {
    fn runs_now(&self) -> bool {
        self.src.is_none() && self.dup.is_none()
    }
}

/// The first earlier child of this round with the same key and destroyed design, among those that
/// run.
fn earlier_twin(kids: &[Kid], kid: &Kid) -> Option<usize> {
    kids.iter()
        .position(|j| j.runs_now() && j.key == kid.key && same_bits(&j.dst, &kid.dst))
}

/// A carve or pair child starts from its destroyed design's kept refinement when that has a finite
/// merit.
fn kept_refinement(memo: &[MemoEntry], kid: &Kid) -> Option<Held> {
    if kid.mv.repair == R_REFINE {
        return None;
    }
    let e = memo_find(memo, &kid.dst, &REFINE_KEY)?;
    memo[e].out.mf.is_finite().then(|| memo[e].out.clone())
}

/// Each move destroyed on this thread, with its source in the memo, its twin and its kept
/// refinement.
pub fn destroy_round(
    run: &Run<'_>,
    memo: &[MemoEntry],
    inc: &[Film],
    moves: &[Move],
    bound: &[usize],
    points: &[super::points::Point],
) -> Vec<Kid> {
    let spec = run.ev.spec();
    let mut kids: Vec<Kid> = Vec::with_capacity(moves.len());
    for mv in moves {
        let d = destroy(spec, inc, mv, bound, points);
        let key = memo_key(mv, d.k0, d.k1);
        let mut kid = Kid {
            mv: mv.clone(),
            src: memo_find(memo, &d.layers, &key),
            dst: d.layers,
            k0: d.k0,
            k1: d.k1,
            key,
            dup: None,
            pre: None,
            out: None,
            refined: None,
        };
        if kid.src.is_none() {
            kid.dup = earlier_twin(&kids, &kid);
        }
        if kid.runs_now() {
            kid.pre = kept_refinement(memo, &kid);
        }
        kids.push(kid);
    }
    kids
}

/// The children that run, on the runner, in child order.
pub fn run_children(run: &Run<'_>, kids: &mut [Kid]) -> Result<(), SynthError> {
    let todo: Vec<usize> = (0..kids.len()).filter(|&i| kids[i].runs_now()).collect();
    if todo.is_empty() {
        return Ok(());
    }
    let items: Vec<ChildItem> = todo
        .iter()
        .map(|&i| {
            let k = &kids[i];
            ChildItem {
                repair: k.mv.repair,
                dst: k.dst.clone(),
                k0: k.k0,
                k1: k.k1,
                spacer: k.mv.spacer,
                pre: k.pre.clone(),
                fit: true,
            }
        })
        .collect();
    let spec = run.spec();
    let results = run.runner.children(&spec, items)?;
    for (&i, r) in todo.iter().zip(results) {
        kids[i].out = Some(Held {
            layers: r.layers,
            mf: r.mf,
        });
        kids[i].refined = r.refined;
    }
    Ok(())
}

/// Repeats take the kept result. Returns how many there were.
pub fn resolve_repeats(memo: &[MemoEntry], kids: &mut [Kid]) -> usize {
    let mut repeats = 0;
    for i in 0..kids.len() {
        if kids[i].runs_now() {
            continue;
        }
        let out = match (kids[i].src, kids[i].dup) {
            (Some(s), _) => memo[s].out.clone(),
            (None, Some(d)) => kids[d].out.clone().expect("an earlier child ran"),
            (None, None) => continue,
        };
        kids[i].out = Some(out);
        repeats += 1;
    }
    repeats
}

/// What ran is kept in child order, and a carve or pair child's refinement of its destroyed design
/// as a refine child's result.
pub fn keep_results(memo: &mut Vec<MemoEntry>, kids: &[Kid]) {
    for k in kids.iter().filter(|k| k.runs_now()) {
        let Some(out) = &k.out else {
            continue;
        };
        memo.push(MemoEntry {
            dst: k.dst.clone(),
            key: k.key,
            out: out.clone(),
        });
        let Some(refined) = &k.refined else {
            continue;
        };
        if k.mv.repair == R_REFINE || memo_find(memo, &k.dst, &REFINE_KEY).is_some() {
            continue;
        }
        memo.push(MemoEntry {
            dst: k.dst.clone(),
            key: REFINE_KEY,
            out: refined.clone(),
        });
    }
}

/// Every child with a finite merit on the run's trace.
pub fn trace_children(run: &mut Run<'_>, kids: &[Kid]) {
    for k in kids {
        if let Some(out) = &k.out
            && out.mf.is_finite()
        {
            run.log.trace.push(out.mf, out.layers.len());
        }
    }
}
