//! Successive halving of candidate refinements (the lab's `race_refine`; Jamieson and Talwalkar,
//! AISTATS 2016, Algorithm 1). Every candidate is refined for `first` iterations; the best 1/eta,
//! at least `keep`, go on to eta times the iterations in all and the rest are dropped; after
//! `rungs` cuts the survivors are refined to the end. A candidate whose refinement ended early
//! keeps its place with its final merit and costs nothing more. When no survivor stands (every one
//! rejected), the dropped are refined to the end one at a time, the latest cut's best first, until
//! one stands.
//!
//! A rung is one call of `run_rung(items, upto)` with the candidates still running, each an
//! independent refinement job; the answers come back in item order. Cuts are made afterwards on the
//! calling thread, in index order, so the result is the same for any thread count.
//!
//! The verdict is the top-level `mf` of each returned item: finite for a design refined to the end
//! and standing, infinite for one dropped, rejected, void (its preparation failed) or cut short by
//! a stop. `part.mf` stays the refinement's own merit where it stands.

use super::film::Film;
use super::prep::Item;
use crate::error::SynthError;

/// First rung iterations, cut ratio, cuts and least kept.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RaceOpts {
    pub first: usize,
    pub eta: usize,
    pub rungs: usize,
    pub keep: usize,
}

impl RaceOpts {
    pub const DEFAULT: RaceOpts = RaceOpts {
        first: 27,
        eta: 3,
        rungs: 2,
        keep: 1,
    };

    /// The lab's lower bounds on each setting.
    fn bounded(self) -> RaceOpts {
        RaceOpts {
            first: self.first.max(1),
            eta: self.eta.max(2),
            rungs: self.rungs,
            keep: self.keep.max(1),
        }
    }
}

/// An item with its verdict.
#[derive(Clone, Debug)]
pub struct Raced {
    pub layers: Vec<Film>,
    pub mf: f64,
}

/// Turns down a design whose refinement has ended: its layers and its merit.
pub type Reject<'a> = &'a dyn Fn(&[Film], f64) -> bool;

/// What a race is run with.
pub struct RaceJob<'a> {
    pub opts: RaceOpts,
    pub max_iter: usize,
    /// Turns down a design whose refinement has ended.
    pub reject: Option<Reject<'a>>,
    pub stopped: &'a dyn Fn() -> bool,
}

type RunRung<'a> = &'a mut dyn FnMut(Vec<Item>, usize) -> Result<Vec<Item>, SynthError>;

struct State {
    items: Vec<Item>,
    mf: Vec<f64>,
    alive: Vec<usize>,
    spares: Vec<usize>,
}

fn by_merit(mf: &[f64]) -> impl Fn(&usize, &usize) -> std::cmp::Ordering + '_ {
    move |&a, &b| {
        mf[a]
            .partial_cmp(&mf[b])
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.cmp(&b))
    }
}

fn drop_rejected(st: &mut State, reject: Option<Reject<'_>>) {
    let Some(reject) = reject else {
        return;
    };
    let State {
        items, mf, alive, ..
    } = st;
    alive.retain(|&i| {
        let item = &items[i];
        if item.part.done && reject(&item.layers, item.part.mf) {
            mf[i] = f64::INFINITY;
            false
        } else {
            true
        }
    });
}

/// A void item's preparation failed, so in the lab it never entered the race: it leaves without
/// becoming a spare.
fn rung(
    st: &mut State,
    job: &RaceJob<'_>,
    run_rung: RunRung<'_>,
    upto: usize,
) -> Result<(), SynthError> {
    let running: Vec<usize> = st
        .alive
        .iter()
        .copied()
        .filter(|&i| !st.items[i].part.done)
        .collect();
    if !running.is_empty() {
        let batch: Vec<Item> = running.iter().map(|&i| st.items[i].clone()).collect();
        let out = run_rung(batch, upto)?;
        if out.len() != running.len() {
            return Err(SynthError::Settings(format!(
                "a rung returned {} items for {}",
                out.len(),
                running.len()
            )));
        }
        for (k, item) in out.into_iter().enumerate() {
            st.items[running[k]] = item;
        }
    }
    let items = &st.items;
    st.alive.retain(|&i| !items[i].part.void);
    for &i in &st.alive {
        st.mf[i] = st.items[i].part.mf;
    }
    drop_rejected(st, job.reject);
    Ok(())
}

/// The dropped go to the front of the spares, best first, so the latest cut's best is the first one
/// revived.
fn cut(st: &mut State, o: RaceOpts) {
    let mut ranked = st.alive.clone();
    ranked.sort_by(by_merit(&st.mf));
    let keep = ranked.len().div_ceil(o.eta).max(o.keep).min(ranked.len());
    let dropped = ranked.split_off(keep);
    for &i in &dropped {
        st.mf[i] = f64::INFINITY;
    }
    let mut spares = dropped;
    spares.append(&mut st.spares);
    st.spares = spares;
    ranked.sort_unstable();
    st.alive = ranked;
}

/// Returns true when stopped.
fn run_rungs(
    st: &mut State,
    job: &RaceJob<'_>,
    o: RaceOpts,
    run_rung: RunRung<'_>,
) -> Result<bool, SynthError> {
    let mut budget = o.first;
    let mut g = 0;
    while g <= o.rungs && !st.alive.is_empty() {
        if (job.stopped)() {
            return Ok(true);
        }
        let last = g == o.rungs;
        let upto = if last || budget > job.max_iter {
            job.max_iter
        } else {
            budget
        };
        rung(st, job, run_rung, upto)?;
        if last {
            break;
        }
        cut(st, o);
        budget *= o.eta;
        g += 1;
    }
    Ok(false)
}

/// A spare whose refinement had ended is not run again: refining it returns its merit as it stands.
fn revive(st: &mut State, job: &RaceJob<'_>, run_rung: RunRung<'_>) -> Result<(), SynthError> {
    let mut s = 0;
    while s < st.spares.len() && st.alive.is_empty() {
        if (job.stopped)() {
            return Ok(());
        }
        st.alive = vec![st.spares[s]];
        rung(st, job, run_rung, job.max_iter)?;
        s += 1;
    }
    Ok(())
}

/// Only a design refined to the end can stand; after a stop that leaves the survivors whose
/// refinement had already ended.
fn verdict(st: State) -> Vec<Raced> {
    st.items
        .into_iter()
        .enumerate()
        .map(|(i, item)| Raced {
            mf: if item.part.done {
                st.mf[i]
            } else {
                f64::INFINITY
            },
            layers: item.layers,
        })
        .collect()
}

/// Races `items`, every one a candidate. Returns them in input order, each with its verdict.
pub fn race_refine(
    items: Vec<Item>,
    job: &RaceJob<'_>,
    run_rung_fn: RunRung<'_>,
) -> Result<Vec<Raced>, SynthError> {
    let o = job.opts.bounded();
    let n = items.len();
    let mut st = State {
        items,
        mf: vec![f64::INFINITY; n],
        alive: (0..n).collect(),
        spares: Vec::new(),
    };
    if !run_rungs(&mut st, job, o, run_rung_fn)? {
        revive(&mut st, job, run_rung_fn)?;
    }
    Ok(verdict(st))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::deep::prep::Part;

    /// A refinement that ends at once with the merit its layer count says: item `i` has merit
    /// `i + 1` and needs `i + 1` iterations.
    fn fake_rung(items: Vec<Item>, upto: usize) -> Result<Vec<Item>, SynthError> {
        Ok(items
            .into_iter()
            .map(|mut item| {
                let id = item.layers.len();
                let need = id * 10;
                let iters = need.min(upto);
                item.part = Part {
                    iters,
                    radius: None,
                    done: iters >= need,
                    mf: id as f64,
                    void: false,
                };
                item
            })
            .collect())
    }

    fn items(n: usize) -> Vec<Item> {
        (1..=n)
            .map(|k| Item::new(vec![Film::new("A", 1.0); k], None))
            .collect()
    }

    #[test]
    fn the_best_of_a_race_stands_and_the_rest_are_dropped() {
        let never = || false;
        let job = RaceJob {
            opts: RaceOpts::DEFAULT,
            max_iter: 60,
            reject: None,
            stopped: &never,
        };
        let out = race_refine(items(9), &job, &mut fake_rung).unwrap();
        // Nine candidates, cut to three after the first rung and to one after the second.
        let standing: Vec<usize> = out
            .iter()
            .enumerate()
            .filter(|(_, r)| r.mf.is_finite())
            .map(|(i, _)| i)
            .collect();
        assert_eq!(standing, vec![0]);
    }

    #[test]
    fn when_every_survivor_is_rejected_a_dropped_one_is_revived() {
        let never = || false;
        let reject = |layers: &[Film], _mf: f64| layers.len() <= 5;
        let job = RaceJob {
            opts: RaceOpts::DEFAULT,
            max_iter: 60,
            reject: Some(&reject),
            stopped: &never,
        };
        let out = race_refine(items(9), &job, &mut fake_rung).unwrap();
        let standing: Vec<usize> = out
            .iter()
            .enumerate()
            .filter(|(_, r)| r.mf.is_finite())
            .map(|(i, _)| i)
            .collect();
        // Everything the cuts leave is rejected; the best dropped candidate, the sixth, is revived.
        assert_eq!(standing, vec![5]);
    }

    #[test]
    fn a_stop_before_the_first_rung_leaves_no_survivor() {
        let always = || true;
        let job = RaceJob {
            opts: RaceOpts::DEFAULT,
            max_iter: 60,
            reject: None,
            stopped: &always,
        };
        let out = race_refine(items(4), &job, &mut fake_rung).unwrap();
        assert!(out.iter().all(|r| r.mf.is_infinite()));
    }
}
