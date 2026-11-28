//! Preparation of a raced item and the rung job that runs it. An item's prep is the move that
//! makes its design: a forced step at its next minimum, a deep-needle candidate at its best
//! thickness, a floor-thick pair or a layer deletion. It runs in the item's first rung job, right
//! before the refinement.

use super::evaluator::Evaluator;
use super::film::{Stack, without_layer};
use super::needle::{Needle, apply_pair, insert_optimal};
use super::steps::{Step, next_minimum, place_step, step_start};
use tf_design::Side;

/// What a refinement in parts carries from one part to the next.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Part {
    /// Engine steps so far.
    pub iters: usize,
    /// The trust radius to go on from, nm.
    pub radius: Option<f64>,
    /// The refinement has ended.
    pub done: bool,
    /// Its merit.
    pub mf: f64,
    /// The item's preparation failed, so it never entered the race.
    pub void: bool,
}

impl Part {
    pub fn new() -> Part {
        Part {
            iters: 0,
            radius: None,
            done: false,
            mf: f64::NAN,
            void: false,
        }
    }
}

impl Default for Part {
    fn default() -> Part {
        Part::new()
    }
}

/// The move that makes an item's design.
#[derive(Clone, Debug, PartialEq)]
pub enum Prep {
    Step(Step),
    Needle { cand: Needle, mf0: f64 },
    Pair { cand: Needle, spacer_nm: f64 },
    Delete(usize),
}

/// A design in a race: its layers, the move still to make on it, and its refinement.
#[derive(Clone, Debug)]
pub struct Item {
    pub layers: Stack,
    pub prep: Option<Prep>,
    pub part: Part,
}

impl Item {
    pub fn new(layers: Stack, prep: Option<Prep>) -> Item {
        Item {
            layers,
            prep,
            part: Part::new(),
        }
    }
}

/// The step at its next minimum; None when there is none, or when it lies at zero thickness.
fn prepare_step(ev: &Evaluator, layers: &Stack, step: &Step) -> Option<Stack> {
    let min = next_minimum(ev, layers, step, step_start(ev, layers, step))?;
    (min.t > 0.0).then(|| place_step(layers, step, min.t))
}

/// A pair that would pass the layer cap is not tried.
fn prepare_pair(ev: &Evaluator, layers: &Stack, cand: &Needle, spacer_nm: f64) -> Option<Stack> {
    let spec = ev.spec();
    let out = apply_pair(layers, cand, spacer_nm, spec.floor, spec.side == Side::Back)?;
    (out.len() <= spec.max_layers).then_some(out)
}

/// The design an item starts its refinement from, or None when its preparation fails. A deletion
/// is never void: a joint deletion runs below the cap (the needle cycle stops at the cap first)
/// and a trim deletion must run above it.
pub fn prepare(ev: &Evaluator, layers: &Stack, prep: &Prep) -> Option<Stack> {
    match prep {
        Prep::Step(step) => prepare_step(ev, layers, step),
        Prep::Needle { cand, mf0 } => insert_optimal(ev, layers, cand, *mf0),
        Prep::Pair { cand, spacer_nm } => prepare_pair(ev, layers, cand, *spacer_nm),
        Prep::Delete(k) => Some(without_layer(layers, *k)),
    }
}

/// The body of a race-rung job: the item's preparation on its first rung, then its refinement up
/// to `upto` iterations in all. An item whose preparation fails comes back void and done with an
/// infinite merit.
pub fn run_rung_item(ev: &Evaluator, item: Item, upto: usize) -> Item {
    let Some(prep) = item.prep.clone().filter(|_| item.part.iters == 0) else {
        return ev.refine_part(item, upto);
    };
    match prepare(ev, &item.layers, &prep) {
        None => Item {
            prep: None,
            part: Part {
                void: true,
                done: true,
                mf: f64::INFINITY,
                ..item.part
            },
            ..item
        },
        Some(layers) => ev.refine_part(
            Item {
                layers,
                prep: None,
                part: item.part,
            },
            upto,
        ),
    }
}
