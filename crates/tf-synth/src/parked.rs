//! Layers a synthesis refinement leaves parked on the thickness floor, and the layer removals that
//! follow from them. See Sullivan
//! and Dobrowolski, Appl. Opt. 35, 5484 (1996), and Tikhonravov, Trubetskov and DeBell, Appl. Opt.
//! 46, 704 (2007).
//!
//! Needle synthesis inserts thin layers and relies on the refinement to shrink the ones the merit
//! does not want. Under a floor every refiner stops such a layer at the floor, where it sits with
//! the merit still asking for it to be thinner, so no thickness rule removes it. Taking it out
//! is a structural change, judged by reoptimizing and keeping the result only if the merit did
//! not get worse.

use crate::error::SynthError;
use crate::refine::{Refiner, Scored, merge_same_material};
use tf_design::{Design, Side, cleanup_layers};

fn layers_of(design: &Design, side: Side) -> &Vec<tf_design::Layer> {
    match side {
        Side::Front => &design.front_layers,
        Side::Back => &design.back_layers,
    }
}

/// The per-layer flags of the held variables laid onto the two coatings, in the order the
/// variables run: front only the front, back only the back, symmetric the front with the back its
/// reverse, both independent the front and then the back.
fn layer_flags(design: &Design, held: &[bool]) -> (Vec<bool>, Vec<bool>) {
    let (front, back) = (design.front_layers.len(), design.back_layers.len());
    match design.surface_mode() {
        "back_only" => (
            vec![false; front],
            held.iter().copied().take(back).collect(),
        ),
        "symmetric" => (
            held.iter().copied().take(front).collect(),
            held.iter().copied().take(front).rev().collect(),
        ),
        "both_independent" => (
            held.iter().copied().take(front).collect(),
            held.iter().copied().skip(front).collect(),
        ),
        _ => (
            held.iter().copied().take(front).collect(),
            vec![false; back],
        ),
    }
}

/// A design without the layers parked on its floor.
#[derive(Clone, Debug)]
pub(crate) struct WithoutParked {
    pub scored: Scored,
}

/// The design without the layers parked on its floor, refined with `max_iterations` iterations,
/// or none where no layer is parked or taking them out would leave `side` empty. The parked
/// layers are found with an engine at the design itself, refined for no iterations.
pub(crate) fn refine_without_parked(
    refiner: &Refiner<'_>,
    design: &Design,
    side: Side,
    max_iterations: usize,
) -> Result<Option<WithoutParked>, SynthError> {
    let at = refiner.engine(design, 0)?;
    let refined = at.design(design);
    let (front_flags, back_flags) = layer_flags(&refined, &at.held_on_floor()?);
    let mut removed = 0;
    let mut drop = |layers: &[tf_design::Layer], flags: &[bool]| -> Vec<tf_design::Layer> {
        let kept: Vec<tf_design::Layer> = layers
            .iter()
            .zip(flags)
            .filter(|&(_, &flag)| !flag)
            .map(|(layer, _)| layer.clone())
            .collect();
        removed += layers.len() - kept.len();
        kept
    };
    let mut without = refined.clone();
    without.front_layers = drop(&refined.front_layers, &front_flags);
    without.back_layers = drop(&refined.back_layers, &back_flags);
    let without = merge_same_material(&without);
    if removed == 0 || layers_of(&without, side).is_empty() {
        return Ok(None);
    }
    let engine = refiner.engine(&without, max_iterations)?;
    Ok(Some(WithoutParked {
        scored: Scored {
            design: merge_same_material(&engine.design(&without)),
            merit: engine.merit(),
            optical_merit: engine.optical_merit(),
        },
    }))
}

/// Whether the design without the parked layers, refined to merit `without`, replaces the refined
/// design that keeps them, at merit `with`: when its merit is no higher, so a tie goes to the
/// design with fewer layers.
pub(crate) fn without_wins(with: f64, without: f64) -> bool {
    without <= with
}

/// The indices of the layers a removal may take out: the unlocked ones.
fn removable(layers: &[tf_design::Layer]) -> Vec<usize> {
    (0..layers.len())
        .filter(|&i| layers[i].locked != Some(true))
        .collect()
}

/// The material sequence left when layer `i` is taken out of `layers` and same-material
/// neighbours merged: two removals that leave the same sequence lead the refinement to the same
/// stack.
pub(crate) fn structure_without(layers: &[tf_design::Layer], i: usize, d_min_nm: f64) -> String {
    let trimmed: Vec<tf_design::Layer> = layers
        .iter()
        .enumerate()
        .filter(|(j, _)| *j != i)
        .map(|(_, layer)| layer.clone())
        .collect();
    cleanup_layers(&trimmed, d_min_nm)
        .iter()
        .map(|l| l.material.clone().unwrap_or_default())
        .collect::<Vec<_>>()
        .join("|")
}

/// A refinement of a design with at most the given iterations, which the removals re-refine each
/// trial with.
pub(crate) type Refine<'a> = dyn Fn(&Design, usize) -> Result<Scored, SynthError> + 'a;

/// The refined design of the best trial deletion, its merit and the layer it took out.
struct Deletion {
    scored: Scored,
    index: usize,
}

/// Trial-deletes each layer of `indices` from `side` of `design` (merging neighbours of one
/// material), re-refines each remainder with `max_iterations` iterations and returns the
/// deletion whose merit is lowest, the first of equals.
fn best_deletion(
    refine: &Refine<'_>,
    design: &Design,
    side: Side,
    indices: &[usize],
    d_min_nm: f64,
    max_iterations: usize,
) -> Result<Option<Deletion>, SynthError> {
    let layers = layers_of(design, side);
    let mut best: Option<Deletion> = None;
    for &i in indices {
        let trimmed: Vec<tf_design::Layer> = layers
            .iter()
            .enumerate()
            .filter(|(j, _)| *j != i)
            .map(|(_, layer)| layer.clone())
            .collect();
        let mut candidate = design.clone();
        let cleaned = cleanup_layers(&trimmed, d_min_nm);
        match side {
            Side::Front => candidate.front_layers = cleaned,
            Side::Back => candidate.back_layers = cleaned,
        }
        let scored = refine(&candidate, max_iterations)?;
        if best.as_ref().is_none_or(|b| scored.merit < b.scored.merit) {
            best = Some(Deletion { scored, index: i });
        }
    }
    Ok(best)
}

/// A layer taken out, with the merit before and after.
#[derive(Clone, Debug)]
pub(crate) struct Removal {
    pub scored: Scored,
    /// The material sequence left.
    pub structure: String,
}

/// The one layer of `side` whose removal costs the merit least: each removable layer deleted, the
/// remainder re-refined, the best kept. A removal that leaves a structure listed in `skip` is not
/// tried, and of several leaving the same structure only the first is. None where no layer may be
/// taken out. Gradual evolution uses it to free a layer at its layer limit.
pub(crate) fn remove_weakest_layer(
    refiner: &Refiner<'_>,
    design: &Design,
    side: Side,
    max_iterations: usize,
    skip: &[String],
) -> Result<Option<Removal>, SynthError> {
    let d_min_nm = refiner.d_min_nm;
    let current = refiner.passes(design, max_iterations, 0)?;
    let layers = layers_of(&current.design, side).clone();
    if layers.len() <= 1 {
        return Ok(None);
    }
    let mut seen: Vec<String> = skip.to_vec();
    let indices: Vec<usize> = removable(&layers)
        .into_iter()
        .filter(|&i| {
            let structure = structure_without(&layers, i, d_min_nm);
            if seen.contains(&structure) {
                false
            } else {
                seen.push(structure);
                true
            }
        })
        .collect();
    if indices.is_empty() {
        return Ok(None);
    }
    let best = best_deletion(
        &|d: &Design, n: usize| refiner.passes(d, n, 0),
        &current.design,
        side,
        &indices,
        d_min_nm,
        max_iterations,
    )?;
    Ok(best.map(|b| Removal {
        structure: structure_without(&layers, b.index, d_min_nm),
        scored: b.scored,
    }))
}

/// What a consolidation did to one side of a design.
#[derive(Clone, Debug)]
pub(crate) struct Consolidated {
    pub scored: Scored,
    pub removed: usize,
}

/// Removes redundant layers from `side` greedily: each round deletes every unlocked layer in
/// turn, re-refines the remainder and keeps the deletion with the lowest merit, accepting it only
/// if that merit does not exceed the best seen by more than the relative `tolerance`. The bar
/// follows the best merit, not the last one, so a chain of individually neutral removals cannot
/// drift the merit upward without bound. Stops where no deletion is acceptable or `side` is down
/// to `min_layers`. The design is refined first, so its merit is the one removals are measured
/// against (Macleod, Thin-Film Optical Filters 5th ed., "Automatic Design"). `refine` refines a
/// design and each trial; `d_min_nm` is the floor under which a layer left thinner is dropped.
pub(crate) fn remove_redundant_layers(
    refine: &Refine<'_>,
    design: &Design,
    side: Side,
    d_min_nm: f64,
    tolerance: f64,
    min_layers: usize,
    max_iterations: usize,
) -> Result<Consolidated, SynthError> {
    let mut current = refine(design, max_iterations)?;
    let mut baseline = current.merit;
    let mut removed = 0;
    while layers_of(&current.design, side).len() > min_layers {
        let indices = removable(layers_of(&current.design, side));
        if indices.is_empty() {
            break;
        }
        let Some(best) = best_deletion(
            refine,
            &current.design,
            side,
            &indices,
            d_min_nm,
            max_iterations,
        )?
        else {
            break;
        };
        if best.scored.merit > baseline * (1.0 + tolerance) {
            break;
        }
        baseline = baseline.min(best.scored.merit);
        current = best.scored;
        removed += 1;
    }
    Ok(Consolidated {
        scored: current,
        removed,
    })
}
