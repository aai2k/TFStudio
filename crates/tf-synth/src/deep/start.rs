//! The search's start: the coupled-cavity comb when the target has pass bands between stop bands,
//! then gradual evolution from the comb's design or from nothing when the run starts from no
//! design, or the given design refined; then, above the layer cap, one layer deleted at a time.
//!
//! Gradual evolution keeps the best design within the cap, seeded with the comb's design, so its
//! keep-patience stop counts the steps that did not improve on the comb.

use super::comb::{comb_applies, run_comb};
use super::evolution::{GeOpts, GeStop, run_gradual_evolution};
use super::film::{Film, Held};
use super::prep::{Item, Prep};
use super::run::{DeepEvent, Phase, Run};
use super::trace::Keeper;
use crate::error::SynthError;
use std::sync::Arc;

/// How the start was made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StartKind {
    /// The given design, refined.
    Refined,
    /// Gradual evolution from the comb's design.
    CombGe,
    /// Gradual evolution from nothing.
    Ge,
}

impl StartKind {
    ///
    /// The name a window reads: refined, combGe or ge.
    pub fn name(self) -> &'static str {
        match self {
            StartKind::Refined => "refined",
            StartKind::CombGe => "combGe",
            StartKind::Ge => "ge",
        }
    }
}

/// What the start did.
#[derive(Clone, Debug)]
pub struct Started {
    /// The design the search starts from, within the cap unless the run was stopped.
    pub x: Held,
    /// The comb's design, rescored on the evaluator the start ended with.
    pub comb: Option<Held>,
    /// Evolution grew the comb's design.
    pub grow_comb: bool,
    /// Gradual evolution's steps and reason.
    pub ge: Option<(usize, GeStop)>,
    /// The layer count before the trim.
    pub trimmed_from: Option<usize>,
    /// Why the comb did not run.
    pub comb_why: Option<&'static str>,
    pub kind: StartKind,
}

/// `keep` as the run's keeper while `body` runs; the outer keeper is put back after. On the way
/// out, also when `body` fails, the keeper's design is offered to the run's best, so the designs
/// `body` recorded are not lost.
fn with_keeper<T>(
    run: &mut Run<'_>,
    keep: Keeper,
    body: impl FnOnce(&mut Run<'_>) -> Result<T, SynthError>,
) -> Result<T, SynthError> {
    let outer = run.log.keep.replace(keep);
    let result = body(run);
    let held = run.log.keep.as_ref().and_then(Keeper::held);
    run.offer_best(held);
    run.log.keep = outer;
    result
}

fn emit_phase(run: &mut Run<'_>, phase: Phase) {
    run.emit(DeepEvent::Phase(phase));
}

/// The comb's best design within the cap, from a keeper of its own, offered to the run's keeper.
fn comb_phase(run: &mut Run<'_>) -> Result<(Option<Held>, Option<&'static str>), SynthError> {
    let applies = comb_applies(run.ev.spec());
    if !applies.on {
        return Ok((None, applies.why));
    }
    emit_phase(run, Phase::Comb);
    let cap = run.ev.spec().max_layers;
    let combed = with_keeper(run, Keeper::new(cap), run_comb)?;
    let comb = combed.kept.filter(|k| k.mf.is_finite());
    if let (Some(comb), Some(keep)) = (&comb, run.log.keep.as_mut()) {
        keep.offer(comb.mf, &comb.layers);
    }
    Ok((comb, combed.why))
}

/// Gradual evolution from the comb's design, or from nothing, with its own keeper as the run's;
/// the design is the kept one, else the best, else the one it started from.
fn evolve_phase(
    run: &mut Run<'_>,
    comb: Option<&Held>,
    ge: GeOpts,
) -> Result<(Held, (usize, GeStop)), SynthError> {
    emit_phase(run, Phase::Ge);
    let from: Vec<Film> = comb.map(|c| c.layers.clone()).unwrap_or_default();
    let mut kept = Keeper::new(run.ev.spec().max_layers);
    if let Some(c) = comb {
        kept.offer(c.mf, &c.layers);
    }
    run.ge_offers = true;
    let result = with_keeper(run, kept, |run| {
        let evolved = run_gradual_evolution(run, &from, ge)?;
        let keep = run.log.keep.as_ref().and_then(Keeper::held);
        Ok((evolved, keep))
    });
    run.ge_offers = false;
    let (evolved, keep) = result?;
    let x = keep.or(evolved.best).unwrap_or_else(|| Held {
        mf: run.ev.mf(&from),
        layers: from.clone(),
    });
    Ok((x, (evolved.steps, evolved.reason)))
}

/// The given design refined; gradual evolution does not run.
fn refine_phase(run: &mut Run<'_>, start: &[Film]) -> Result<Held, SynthError> {
    emit_phase(run, Phase::Refine);
    let x = run.refine_on_runner(start)?;
    run.log.trace.push(x.mf, x.layers.len());
    Ok(x)
}

/// Every one-layer deletion refined (rung jobs), the best kept, ties to the upper layer, until the
/// design is within the cap. Pushes each. A Stop leaves the design where it stands.
fn trim(run: &mut Run<'_>, x: Held) -> Result<Held, SynthError> {
    let mut cur = x;
    loop {
        let spec = run.spec();
        if cur.layers.len() <= spec.max_layers || run.stopped() {
            return Ok(cur);
        }
        let items: Vec<Item> = (0..cur.layers.len())
            .map(|k| Item::new(cur.layers.clone(), Some(Prep::Delete(k))))
            .collect();
        let out = run.runner.rung(&spec, items, spec.refine.max_iter)?;
        let mut best = 0;
        for k in 1..out.len() {
            if out[k].part.mf < out[best].part.mf {
                best = k;
            }
        }
        cur = Held {
            layers: out[best].layers.clone(),
            mf: out[best].part.mf,
        };
        run.log.trace.push(cur.mf, cur.layers.len());
    }
}

/// The start from `layers` (none for no design): the comb, gradual evolution or the refinement,
/// then the trim to the layer cap. The phases go to the run's observer and the run's best follows
/// the best design within the cap.
pub fn run_start(
    run: &mut Run<'_>,
    layers: &[Film],
    use_comb: bool,
    ge: GeOpts,
) -> Result<Started, SynthError> {
    let mf0 = run.ev.mf(layers);
    run.log.trace.push(mf0, layers.len());
    let (comb, comb_why) = if use_comb {
        comb_phase(run)?
    } else {
        (None, None)
    };
    let spec_before: Arc<_> = run.spec();
    let grow_comb = layers.is_empty() && comb.is_some();
    let (x, ge_result, kind) = if layers.is_empty() {
        let (x, g) = evolve_phase(run, comb.as_ref(), ge)?;
        (
            x,
            Some(g),
            if grow_comb {
                StartKind::CombGe
            } else {
                StartKind::Ge
            },
        )
    } else {
        (refine_phase(run, layers)?, None, StartKind::Refined)
    };
    let n0 = x.layers.len();
    if n0 > run.ev.spec().max_layers && !run.stopped() {
        emit_phase(run, Phase::Trim);
    }
    let x = trim(run, x)?;
    run.offer_best(Some(x.clone()));
    let regridded = !Arc::ptr_eq(&spec_before, run.ev.spec());
    let comb = comb.map(|c| {
        if regridded {
            Held {
                mf: run.ev.mf(&c.layers),
                layers: c.layers,
            }
        } else {
            c
        }
    });
    let trimmed_from = (x.layers.len() < n0).then_some(n0);
    Ok(Started {
        x,
        comb,
        grow_comb,
        ge: ge_result,
        trimmed_from,
        comb_why,
        kind,
    })
}
