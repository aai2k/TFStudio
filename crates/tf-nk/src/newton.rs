//! Damped Newton on n and k at every measured wavelength at once.
//!
//! Each wavelength is independent of every other: the film's constants at one wavelength change
//! nothing at another. So one Newton step for the whole curve costs three spectrum evaluations,
//! perturbing n (and k) at every wavelength together, and each wavelength decides for itself
//! when it is finished.

use crate::numeric::{max_of, not_below};
use crate::sample::{SolveChannel, channel_difference};

/// Numerical guardrails for the steps, not a range of indices: metals such as gold have n well
/// below 0.5 in the visible.
pub(crate) const INDEX_MIN: f64 = 0.0;
pub(crate) const INDEX_MAX: f64 = 8.0;
pub(crate) const EXTINCTION_MAX: f64 = 10.0;

/// The largest change either constant takes in one step, a trust region: an undamped step near
/// a turning point of T(n) overshoots into the next fringe and lands on the wrong branch.
const STEP_LIMIT: f64 = 0.25;

const INDEX_DELTA: f64 = 1e-5;
const EXTINCTION_DELTA: f64 = 1e-6;
pub(crate) const RESIDUAL_TOLERANCE: f64 = 1e-7;
const MAX_ITERATIONS: usize = 40;

/// Every channel's values for n and k given at each wavelength.
pub(crate) type Evaluate<'a> = &'a dyn Fn(&[f64], &[f64]) -> Vec<Vec<f64>>;

fn clamp(value: f64, low: f64, high: f64) -> f64 {
    if value < low {
        low
    } else if value > high {
        high
    } else {
        value
    }
}

fn limited_step(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    clamp(value, -STEP_LIMIT, STEP_LIMIT)
}

fn solve_2x2([[a11, a12], [a21, a22]]: [[f64; 2]; 2], [b1, b2]: [f64; 2]) -> Option<[f64; 2]> {
    let determinant = a11 * a22 - a12 * a21;
    if !determinant.is_finite() || determinant.abs() < 1e-14 {
        return None;
    }
    Some([
        (b1 * a22 - b2 * a12) / determinant,
        (a11 * b2 - a21 * b1) / determinant,
    ])
}

/// The residual of every channel at every point, by point, and the worst at each point.
pub(crate) struct Residuals {
    pub rows: Vec<Vec<f64>>,
    pub worst: Vec<f64>,
}

pub(crate) fn residuals_of(channels: &[SolveChannel], calculated: &[Vec<f64>]) -> Residuals {
    let points = calculated.first().map_or(0, Vec::len);
    let rows: Vec<Vec<f64>> = (0..points)
        .map(|point| {
            channels
                .iter()
                .enumerate()
                .map(|(index, channel)| {
                    channel_difference(
                        channel.quantity,
                        calculated[index][point],
                        channel.values[point],
                    )
                })
                .collect()
        })
        .collect();
    let worst = rows
        .iter()
        .map(|row| max_of(row.iter().map(|value| value.abs())))
        .collect();
    Residuals { rows, worst }
}

/// The Newton step in n and k at one wavelength, square with two channels and least squares
/// with more; none where it is singular.
fn solved_step(d_index: &[f64], d_extinction: &[f64], residuals: &[f64]) -> Option<[f64; 2]> {
    if d_index.len() == 2 {
        return solve_2x2(
            [[d_index[0], d_extinction[0]], [d_index[1], d_extinction[1]]],
            [-residuals[0], -residuals[1]],
        );
    }
    let (mut nn, mut nk, mut kk, mut nr, mut kr) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for channel in 0..d_index.len() {
        nn += d_index[channel] * d_index[channel];
        nk += d_index[channel] * d_extinction[channel];
        kk += d_extinction[channel] * d_extinction[channel];
        nr -= d_index[channel] * residuals[channel];
        kr -= d_extinction[channel] * residuals[channel];
    }
    solve_2x2([[nn, nk], [nk, kk]], [nr, kr])
}

/// The step in n alone with k held: Newton's against one channel, least squares against two.
fn index_only_step(d_index: &[f64], residuals: &[f64]) -> Option<[f64; 2]> {
    let (mut curvature, mut gradient) = (0.0, 0.0);
    for channel in 0..d_index.len() {
        curvature += d_index[channel] * d_index[channel];
        gradient -= d_index[channel] * residuals[channel];
    }
    (curvature > 1e-24).then(|| [gradient / curvature, 0.0])
}

fn derivatives_at(
    channels: &[SolveChannel],
    base: &[Vec<f64>],
    shifted: &[Vec<f64>],
    point: usize,
    delta: f64,
) -> Vec<f64> {
    channels
        .iter()
        .enumerate()
        .map(|(index, channel)| {
            channel_difference(channel.quantity, shifted[index][point], base[index][point]) / delta
        })
        .collect()
}

/// The best n and k each wavelength has reached, and whether it is still going.
struct Best {
    active: Vec<bool>,
    index: Vec<f64>,
    extinction: Vec<f64>,
    worst: Vec<f64>,
}

impl Best {
    fn settle(&mut self, n: &mut [f64], k: &mut [f64], point: usize) {
        self.active[point] = false;
        n[point] = self.index[point];
        k[point] = self.extinction[point];
    }

    /// Takes in one pass's residuals: keeps each active point's answer if it improved, stops the
    /// points that reached tolerance or stopped improving. Whether any point is still worth
    /// stepping.
    fn record(&mut self, n: &mut [f64], k: &mut [f64], worst: &[f64]) -> bool {
        let mut stepping = false;
        for point in 0..n.len() {
            if !self.active[point] {
                continue;
            }
            if not_below(worst[point], self.worst[point]) {
                self.settle(n, k, point);
                continue;
            }
            self.worst[point] = worst[point];
            self.index[point] = n[point];
            self.extinction[point] = k[point];
            if worst[point] <= RESIDUAL_TOLERANCE {
                self.active[point] = false;
                continue;
            }
            stepping = true;
        }
        stepping
    }
}

/// Damped Newton on every wavelength at once. A point stops when it reaches tolerance and also
/// when a step fails to improve it, keeping the best answer it reached: at a fringe turning
/// point the system is singular and a few points never converge, which must not hold the rest
/// in the loop.
pub(crate) fn newton_sweeps(
    evaluate: Evaluate,
    channels: &[SolveChannel],
    n: &mut [f64],
    k: &mut [f64],
    solved_extinction: bool,
) {
    let mut best = Best {
        active: vec![true; n.len()],
        index: n.to_vec(),
        extinction: k.to_vec(),
        worst: vec![f64::INFINITY; n.len()],
    };
    for _ in 0..MAX_ITERATIONS {
        let base = evaluate(n, k);
        let Residuals { rows, worst } = residuals_of(channels, &base);
        if !best.record(n, k, &worst) {
            break;
        }
        let shifted_index = evaluate(&n.iter().map(|v| v + INDEX_DELTA).collect::<Vec<_>>(), k);
        let shifted_extinction = solved_extinction.then(|| {
            evaluate(
                n,
                &k.iter().map(|v| v + EXTINCTION_DELTA).collect::<Vec<_>>(),
            )
        });
        let mut stalled = Vec::new();
        for point in 0..n.len() {
            if !best.active[point] {
                continue;
            }
            let d_index = derivatives_at(channels, &base, &shifted_index, point, INDEX_DELTA);
            let step = match &shifted_extinction {
                Some(shifted) => solved_step(
                    &d_index,
                    &derivatives_at(channels, &base, shifted, point, EXTINCTION_DELTA),
                    &rows[point],
                ),
                None => index_only_step(&d_index, &rows[point]),
            };
            let Some(step) = step else {
                stalled.push(point);
                continue;
            };
            n[point] = clamp(n[point] + limited_step(step[0]), INDEX_MIN, INDEX_MAX);
            k[point] = clamp(k[point] + limited_step(step[1]), 0.0, EXTINCTION_MAX);
        }
        for point in stalled {
            best.settle(n, k, point);
        }
    }
    for point in 0..n.len() {
        if best.active[point] {
            best.settle(n, k, point);
        }
    }
}
