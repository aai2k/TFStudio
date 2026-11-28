//! A film's n and k solved at each measured wavelength with its thickness held.
//!
//! At one wavelength a transmittance and a reflectance are two equations in the two unknowns n
//! and k, solved outright rather than fitted: the classic R and T pair extraction, model-free
//! n and k that every dispersion model here is seeded from. Macleod, Thin-Film Optical Filters,
//! 5th ed., "Measurement of the Optical Properties", is explicit that n, k and d are needed and
//! the thickness has to come from elsewhere; here this solve is run over trial thicknesses to
//! find the one that makes the constants behave.

use crate::newton::{
    EXTINCTION_MAX, Evaluate, INDEX_MAX, INDEX_MIN, RESIDUAL_TOLERANCE, newton_sweeps, residuals_of,
};
use crate::numeric::{max, max_of};
use crate::resolution::resolvable_extinction;
use crate::sample::{SampleEvaluator, SolveChannel, channel_difference, gridded_film};
use std::sync::atomic::AtomicBool;

/// n and k at each wavelength of a grid.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Seed {
    pub n: Vec<f64>,
    pub k: Vec<f64>,
}

/// The constants solved at each wavelength, which of them reproduce the measurement, and
/// whether k was solved or held.
#[derive(Clone, Debug)]
pub(crate) struct Extraction {
    pub n: Vec<f64>,
    pub k: Vec<f64>,
    pub resolved: Vec<bool>,
    pub resolved_count: usize,
    pub solved_extinction: bool,
}

/// Re-solves each point from the mean of its neighbours. A point's own T and R can have more
/// than one (n, k) that reproduces them and Newton returns the root it started nearest; a
/// film's constants do not jump between neighbouring wavelengths, so the root that continues
/// the curve is the physical one. The restart is kept wherever it reaches tolerance.
fn continue_from_neighbours(
    evaluate: Evaluate,
    channels: &[SolveChannel],
    n: &mut [f64],
    k: &mut [f64],
    solved_extinction: bool,
) {
    let last = n.len() - 1;
    let mean = |values: &[f64], point: usize| {
        if point > 0 && point < last {
            (values[point - 1] + values[point + 1]) / 2.0
        } else {
            values[point]
        }
    };
    let mut start_index: Vec<f64> = (0..n.len()).map(|p| mean(n, p)).collect();
    let mut start_extinction: Vec<f64> = (0..k.len()).map(|p| mean(k, p)).collect();
    newton_sweeps(
        evaluate,
        channels,
        &mut start_index,
        &mut start_extinction,
        solved_extinction,
    );
    let after = residuals_of(channels, &evaluate(&start_index, &start_extinction)).worst;
    for point in 0..n.len() {
        if after[point] > RESIDUAL_TOLERANCE {
            continue;
        }
        n[point] = start_index[point];
        k[point] = start_extinction[point];
    }
}

/// n and k at every wavelength for one trial thickness. With two channels n and k are solved
/// together; with one only n is, k staying at its seed, since one measurement at a point cannot
/// separate them.
///
/// `held_floor_thickness_nm` holds k at its seed even with two channels and solves n in least
/// squares against them; a held point is then judged against the movement an extinction at the
/// resolvable floor of a film that thick would make in each channel, rather than the exact
/// tolerance an n-only solve cannot meet.
pub(crate) fn invert_pointwise(
    channels: &[SolveChannel],
    thickness_nm: f64,
    seed: &Seed,
    held_floor_thickness_nm: Option<f64>,
    stop: Option<&AtomicBool>,
) -> Extraction {
    let lambdas = &channels[0].conditions.lambdas;
    let solved_extinction = channels.len() >= 2 && held_floor_thickness_nm.is_none();
    let mut n = seed.n.clone();
    let mut k = seed.k.clone();
    let sample = SampleEvaluator::new(channels, stop);
    let evaluate = |indices: &[f64], extinctions: &[f64]| {
        sample.evaluate(&gridded_film(indices, extinctions), thickness_nm)
    };

    newton_sweeps(&evaluate, channels, &mut n, &mut k, solved_extinction);
    // With k held the restart's acceptance cannot pass, and the seed is a refined model whose
    // points start on one branch already.
    if n.len() > 2 && held_floor_thickness_nm.is_none() {
        continue_from_neighbours(&evaluate, channels, &mut n, &mut k, solved_extinction);
    }

    let base = evaluate(&n, &k);
    let worst = residuals_of(channels, &base).worst;
    let mut allowance = vec![RESIDUAL_TOLERANCE; worst.len()];
    if let Some(floor_thickness) = held_floor_thickness_nm {
        let raised: Vec<f64> = k
            .iter()
            .zip(lambdas)
            .map(|(value, &lambda)| value + resolvable_extinction(lambda, floor_thickness))
            .collect();
        let at_floor = evaluate(&n, &raised);
        for (point, minimum) in allowance.iter_mut().enumerate() {
            let moved = max_of(channels.iter().enumerate().map(|(index, channel)| {
                channel_difference(channel.quantity, at_floor[index][point], base[index][point])
                    .abs()
            }));
            *minimum = max(*minimum, moved);
        }
    }
    let resolved: Vec<bool> = (0..worst.len())
        .map(|point| {
            // A point on the edge of the bracket ran out of room rather than being solved.
            worst[point] <= allowance[point]
                && n[point] > INDEX_MIN
                && n[point] < INDEX_MAX
                && k[point] < EXTINCTION_MAX
        })
        .collect();
    Extraction {
        resolved_count: resolved.iter().filter(|r| **r).count(),
        n,
        k,
        resolved,
        solved_extinction,
    }
}

/// How much the extracted index wanders: the mean squared second difference over runs of three
/// resolved points. Extracted at the wrong thickness, n picks up an oscillation at the fringe
/// period (Macleod's Figure 14.10), and the thickness that minimises this is the one to start
/// from. Infinity where no run of three is resolved.
pub(crate) fn index_roughness(indices: &[f64], resolved: &[bool]) -> f64 {
    let (mut total, mut count) = (0.0, 0);
    for point in 1..indices.len().saturating_sub(1) {
        if !resolved[point - 1] || !resolved[point] || !resolved[point + 1] {
            continue;
        }
        let second = indices[point + 1] - 2.0 * indices[point] + indices[point - 1];
        total += second * second;
        count += 1;
    }
    if count > 0 {
        total / count as f64
    } else {
        f64::INFINITY
    }
}
