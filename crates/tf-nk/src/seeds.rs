//! Where the pointwise extraction starts from. A fringed spectrum has one solution per
//! interference order and the residual cannot tell them apart, so the starting index decides
//! which order the extraction lands on: the fringe envelope's where there are fringes, a search
//! over flat films where there are not. A seed only has to tell one fringe count from another,
//! so it is scored on a fraction of the measured points.

use crate::envelope::Envelope;
use crate::pointwise::Seed;
use crate::sample::{SampleEvaluator, SolveChannel, channel_difference, constant_film};
use std::sync::atomic::AtomicBool;
use tf_materials::{Interpolation, Interpolator};

/// The span the flat seed is searched over: magnesium fluoride near 1.38 to silicon and
/// germanium above 3.4, and below one for a metal. It brackets the search, not the answer.
const SEED_INDEX_MIN: f64 = 1.15;
const SEED_INDEX_MAX: f64 = 4.6;
const METAL_SEED_INDEX_MIN: f64 = 0.05;
/// One step stays inside a fringe: n moved by `lambda / 4 d` moves the film a whole order,
/// 0.33 for a half-micron film in the visible.
const SEED_INDEX_STEP: f64 = 0.05;
/// Absorption spans decades between a clean oxide and a metal, sampled more closely where it is
/// strong.
const SEED_EXTINCTION_LADDER: [f64; 14] = [
    0.0, 3e-4, 1e-3, 3e-3, 0.01, 0.03, 0.1, 0.3, 1.0, 2.0, 3.0, 4.0, 6.0, 9.0,
];
/// Points the flat seed is scored on.
const SEED_POINTS: usize = 80;

fn pchip(points: Vec<(f64, f64)>) -> Option<Interpolator> {
    Interpolator::new(&points, Interpolation::Pchip)
}

/// A flat start for a film with no fringes to read an index off.
pub(crate) fn seed_flat(points: usize, index: f64, extinction: f64) -> Seed {
    Seed {
        n: vec![index; points],
        k: vec![extinction; points],
    }
}

/// The envelope's index and extinction interpolated onto the grid, or none with fewer than two
/// envelope points.
pub(crate) fn seed_from_envelope(lambdas: &[f64], envelope: Option<&Envelope>) -> Option<Seed> {
    let usable: Vec<_> = envelope
        .and_then(|e| e.points.as_ref())
        .map(|points| points.iter().filter(|p| p.index.is_finite()).collect())
        .unwrap_or_default();
    if usable.len() < 2 {
        return None;
    }
    let index_at = pchip(usable.iter().map(|p| (p.lambda, p.index)).collect())?;
    let absorbing: Vec<(f64, f64)> = usable
        .iter()
        .filter_map(|p| p.extinction.map(|k| (p.lambda, k)))
        .collect();
    let extinction_at = if absorbing.len() >= 2 {
        pchip(absorbing)
    } else {
        None
    };
    Some(Seed {
        n: lambdas.iter().map(|&l| index_at.value(l)).collect(),
        k: lambdas
            .iter()
            .map(|&l| crate::numeric::max(0.0, extinction_at.as_ref().map_or(0.0, |e| e.value(l))))
            .collect(),
    })
}

/// The best flat film found at one wavelength alone, for a metal's second seed.
#[derive(Clone, Copy, Debug)]
struct AbsorbingPoint {
    index: f64,
    extinction: f64,
    cost: f64,
}

pub(crate) struct FlatSeed {
    pub index: f64,
    pub extinction: f64,
    absorbing: Option<Vec<AbsorbingPoint>>,
    lambdas: Vec<f64>,
}

/// The constant n and k that best reproduce the measurement at a trial thickness, scanned over
/// the index span and, with two channels measured, the extinction ladder; one channel cannot
/// separate an index from an absorption, so k stays 0 then. For a metal the best absorbing
/// film at each wavelength on its own is kept too.
pub(crate) fn flat_seed_scan(
    channels: &[SolveChannel],
    thickness_nm: f64,
    metallic: bool,
    stop: Option<&AtomicBool>,
) -> FlatSeed {
    let lowest = if metallic {
        METAL_SEED_INDEX_MIN
    } else {
        SEED_INDEX_MIN
    };
    let sample = SampleEvaluator::new(channels, stop);
    let points = channels[0].values.len();
    let extinctions: &[f64] = if channels.len() == 2 {
        &SEED_EXTINCTION_LADDER
    } else {
        &[0.0]
    };
    let mut absorbing = metallic.then(|| {
        vec![
            AbsorbingPoint {
                index: f64::NAN,
                extinction: f64::NAN,
                cost: f64::INFINITY,
            };
            points
        ]
    });
    let (mut best_index, mut best_extinction, mut best_cost) = (lowest, 0.0, f64::INFINITY);
    let mut index = lowest;
    while index <= SEED_INDEX_MAX {
        for &extinction in extinctions {
            let calculated =
                sample.evaluate(&constant_film(points, index, extinction), thickness_nm);
            let mut per_point = vec![0.0; points];
            let mut total = 0.0;
            for (position, channel) in channels.iter().enumerate() {
                for point in 0..channel.values.len() {
                    let error = channel_difference(
                        channel.quantity,
                        calculated[position][point],
                        channel.values[point],
                    );
                    total += error * error;
                    per_point[point] += error * error;
                }
            }
            if total < best_cost {
                (best_index, best_extinction, best_cost) = (index, extinction, total);
            }
            let Some(absorbing) = absorbing.as_mut() else {
                continue;
            };
            if extinction <= index {
                continue;
            }
            for (point, value) in per_point.iter().enumerate() {
                if *value < absorbing[point].cost {
                    absorbing[point] = AbsorbingPoint {
                        index,
                        extinction,
                        cost: *value,
                    };
                }
            }
        }
        index += SEED_INDEX_STEP;
    }
    FlatSeed {
        index: best_index,
        extinction: best_extinction,
        absorbing,
        lambdas: channels[0].conditions.lambdas.clone(),
    }
}

/// Evenly spaced positions through a grid of `count`, both ends included; none when the grid
/// has no more than `limit` points.
pub(crate) fn stride(count: usize, limit: usize) -> Option<Vec<usize>> {
    if count <= limit {
        return None;
    }
    let step = count.div_ceil(limit);
    let mut kept: Vec<usize> = (0..count).step_by(step).collect();
    if kept.last() != Some(&(count - 1)) {
        kept.push(count - 1);
    }
    Some(kept)
}

/// The same solve on a subset of its wavelengths.
pub(crate) fn on_subset(
    solve_channels: &[SolveChannel],
    seed: &Seed,
    positions: &[usize],
) -> (Vec<SolveChannel>, Seed) {
    let pick = |values: &[f64]| positions.iter().map(|&p| values[p]).collect::<Vec<f64>>();
    let channels = solve_channels
        .iter()
        .map(|channel| SolveChannel {
            quantity: channel.quantity,
            values: pick(&channel.values),
            conditions: channel.conditions.subset(positions),
        })
        .collect();
    (
        channels,
        Seed {
            n: pick(&seed.n),
            k: pick(&seed.k),
        },
    )
}

/// The starting points the pointwise extraction is tried from: the envelope's index curve, or
/// the flat film that best reproduces the measurement. A thin metal measured in R and T gets a
/// second, built from the best absorbing film at each wavelength: such a measurement has a
/// high-index weakly absorbing root and a strongly absorbing one, both are carried through the
/// model refinement, and the measured residual decides.
pub(crate) fn starting_seeds(
    lambdas: &[f64],
    solve_channels: &[SolveChannel],
    candidates: &[f64],
    metallic: bool,
    envelope_seed: Option<Seed>,
    has_transmittance: bool,
    stop: Option<&AtomicBool>,
) -> Vec<Seed> {
    if let Some(seed) = envelope_seed {
        return vec![seed];
    }
    let flat = match stride(lambdas.len(), SEED_POINTS) {
        Some(coarse) => {
            let (channels, _) =
                on_subset(solve_channels, &seed_flat(lambdas.len(), 1.0, 0.0), &coarse);
            flat_seed_scan(&channels, candidates[candidates.len() / 2], metallic, stop)
        }
        None => flat_seed_scan(
            solve_channels,
            candidates[candidates.len() / 2],
            metallic,
            stop,
        ),
    };
    let mut seeds = vec![seed_flat(lambdas.len(), flat.index, flat.extinction)];
    if has_transmittance
        && let Some(absorbing) = &flat.absorbing
        && absorbing.iter().all(|point| point.cost.is_finite())
    {
        let curve = |pick: fn(&AbsorbingPoint) -> f64| {
            pchip(
                flat.lambdas
                    .iter()
                    .zip(absorbing)
                    .map(|(l, point)| (*l, pick(point)))
                    .collect(),
            )
        };
        if let (Some(index_at), Some(extinction_at)) = (curve(|p| p.index), curve(|p| p.extinction))
        {
            seeds.push(Seed {
                n: lambdas.iter().map(|&l| index_at.value(l)).collect(),
                k: lambdas.iter().map(|&l| extinction_at.value(l)).collect(),
            });
        }
    }
    seeds
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stride_keeps_both_ends() {
        assert_eq!(stride(10, 20), None);
        assert_eq!(stride(10, 4), Some(vec![0, 3, 6, 9]));
        assert_eq!(stride(11, 4), Some(vec![0, 3, 6, 9, 10]));
    }
}
