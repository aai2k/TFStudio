//! A candidate needle put in and the stack refined: the job that decides which needle a
//! generation keeps.

use crate::error::SynthError;
use crate::refine::{Refiner, Scored};
use crate::scan::{Candidate, optimal_needle_thickness, optimal_needle_thickness_by};
use tf_design::{Design, Side, cleanup_layers};

/// A candidate refined: the design it came to, the thickness its needle went in at and whether
/// the needle stayed a layer of its own.
#[derive(Clone, Debug)]
pub(crate) struct Tried {
    pub scored: Scored,
    /// The thickness the needle went in at, nm. Only the reference tests read it.
    #[cfg(test)]
    pub needle_nm: f64,
    /// Whether the refined stack has more layers than the one the needle went into, counted with
    /// same-material neighbours merged as the refinement merges them. A needle of a neighbour's
    /// material merges into it, and the candidate is then a change of the existing thicknesses
    /// and not a new layer (Sullivan and Dobrowolski, Appl. Opt. 35, 5484 (1996), p. 5485).
    pub kept: bool,
    /// The layers the needle's side holds.
    pub layers: usize,
    pub side: Side,
}

fn layers_on(design: &Design, side: Side) -> &[tf_design::Layer] {
    match side {
        Side::Front => &design.front_layers,
        Side::Back => &design.back_layers,
    }
}

/// The candidate's needle put into `design` at its best thickness (at least `d_min_nm`) and the
/// stack refined for `iterations` iterations, then for `extra_iterations` more where that is
/// above zero.
pub(crate) fn try_candidate(
    refiner: &Refiner<'_>,
    design: &Design,
    candidate: &Candidate,
    iterations: usize,
    extra_iterations: usize,
) -> Result<Tried, SynthError> {
    let d_min = refiner.d_min_nm;
    let mut thickness = match refiner.candidate_merit {
        Some(merit) => {
            let mut failure = None;
            let thickness = optimal_needle_thickness_by(d_min, 500.0, |d| {
                if failure.is_some() {
                    return f64::INFINITY;
                }
                match merit.score(&candidate.insert(design, d), refiner.rows, refiner.stop) {
                    Ok((_, optical)) => optical,
                    Err(error) => {
                        failure = Some(error);
                        f64::INFINITY
                    }
                }
            });
            if let Some(error) = failure {
                return Err(error);
            }
            thickness
        }
        None => optimal_needle_thickness(refiner.rows, design, candidate, d_min),
    };
    if thickness.is_nan() || thickness < d_min {
        thickness = d_min;
    }
    let inserted = candidate.insert(design, thickness);
    let scored = refiner.passes(&inserted, iterations, extra_iterations)?;
    let side = candidate.side;
    let layers = layers_on(&scored.design, side).len();
    let before = cleanup_layers(layers_on(design, side), 0.0).len();
    Ok(Tried {
        kept: layers > before,
        layers,
        #[cfg(test)]
        needle_nm: thickness,
        scored,
        side,
    })
}
