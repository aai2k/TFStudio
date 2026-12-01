//! The band of frequencies a pulse is evaluated on, and the spectra built on it.
//!
//! A band is the run of indices j, frequencies `w0 + j dw`, where the input pulse carries
//! energy. Each spectrum on it is a [`Band`], `first` being the j of its first sample, and
//! each response is one [`ResponsePoint`] per sample.
//!
//! Units: angular frequency rad/fs, time fs.

use super::spectrum::{SpectrumModel, carrier_omega, wavelength_from_omega};
use std::thread;

/// One pass of a coating at one wavelength and polarization: the complex coefficient in the
/// transfer matrix's `exp(-iwt)` convention with its analytic group delay, GDD and TOD.
/// `valid` is false where the coating has no value, and `reason` says why where it is known.
#[derive(Clone, Debug, PartialEq)]
pub struct ResponsePoint {
    pub valid: bool,
    pub re: f64,
    pub im: f64,
    pub gd_fs: f64,
    pub gdd_fs2: f64,
    pub tod_fs3: f64,
    pub reason: Option<String>,
}

impl ResponsePoint {
    /// A point with no value, kept as zero so one bad sample cannot turn a whole transform
    /// into NaN.
    pub fn none(reason: Option<String>) -> ResponsePoint {
        ResponsePoint {
            valid: false,
            re: 0.0,
            im: 0.0,
            gd_fs: f64::NAN,
            gdd_fs2: f64::NAN,
            tod_fs3: f64::NAN,
            reason,
        }
    }

    /// The point as it is used: one with a coefficient that is not finite has no value.
    pub(crate) fn checked(self) -> ResponsePoint {
        if !self.valid {
            return ResponsePoint::none(self.reason);
        }
        if self.re.is_finite() && self.im.is_finite() {
            self
        } else {
            ResponsePoint::none(None)
        }
    }

    /// `|H|^(2 passes)`: the power the element passes after `passes` passes.
    pub(crate) fn transfer_power(&self, passes: f64) -> f64 {
        (self.re * self.re + self.im * self.im).powf(passes)
    }
}

/// One polarization channel of an element: its response at a vacuum wavelength in nm.
pub trait Channel: Sync {
    fn at(&self, wavelength_nm: f64) -> ResponsePoint;
}

impl<F: Fn(f64) -> ResponsePoint + Sync> Channel for F {
    fn at(&self, wavelength_nm: f64) -> ResponsePoint {
        self(wavelength_nm)
    }
}

/// A spectrum on the band: samples at the indices `first`, `first + 1`, ...
#[derive(Clone, Debug)]
pub struct Band {
    pub first: i64,
    pub re: Vec<f64>,
    pub im: Vec<f64>,
}

impl Band {
    /// `re^2 + im^2` of the sample at `index`.
    pub fn power_at(&self, index: usize) -> f64 {
        self.re[index] * self.re[index] + self.im[index] * self.im[index]
    }
}

/// Simpson intervals for each piece of the zero-frequency share. A piece is a few spectral
/// widths long, or one carrier frequency, so this puts dozens of intervals across the
/// spectrum's width, and the rule's error falls as the fourth power of the interval.
const SHARE_INTERVALS: usize = 4096;

fn complex_power(point: &ResponsePoint, power: f64) -> (f64, f64) {
    let magnitude = point.re.hypot(point.im).powf(power);
    let phase = point.im.atan2(point.re) * power;
    (magnitude * phase.cos(), magnitude * phase.sin())
}

/// Band indices j, frequencies `w0 + j dw`, from `first` to `last`: the pulse's own band,
/// except that the low edge stops short of zero frequency.
pub(crate) fn band_indices(model: &SpectrumModel, step: f64) -> (i64, i64) {
    let lowest_positive = (-model.omega0 / step).floor() as i64 + 1;
    let first = ((model.low / step).ceil() as i64).max(lowest_positive);
    (first, (model.high / step).floor() as i64)
}

fn simpson(f: impl Fn(f64) -> f64, from: f64, to: f64, intervals: usize) -> f64 {
    let h = (to - from) / intervals as f64;
    let mut sum = f(from) + f(to);
    for k in 1..intervals {
        sum += if k % 2 == 1 { 4.0 } else { 2.0 } * f(from + k as f64 * h);
    }
    sum * h / 3.0
}

/// Share of the input spectral energy at or below zero frequency, `dw <= -w0`. The part
/// above is split at the carrier, where a model spectrum peaks.
pub(crate) fn zero_frequency_share(model: &SpectrumModel) -> f64 {
    let zero = -model.omega0;
    if model.low.is_nan() || model.low >= zero {
        return 0.0;
    }
    let power = |delta_omega: f64| model.amplitude(delta_omega).powi(2);
    let below = simpson(power, model.low, zero, SHARE_INTERVALS);
    let above = simpson(power, zero, 0.0, SHARE_INTERVALS)
        + simpson(power, 0.0, model.high, SHARE_INTERVALS);
    below / (below + above)
}

/// The response at `w0 + j dw` for every channel. A previous evaluation at twice the step
/// supplies every even j, since `w0 + 2 j (dw / 2)` is the same floating-point number as
/// `w0 + j dw`. A point with no value is kept as zero; how much input energy such points
/// cover is measured afterwards.
pub(crate) fn sample_band(
    channels: &[&dyn Channel],
    (omega0, step): (f64, f64),
    (first, last): (i64, i64),
    previous: Option<(&[Vec<ResponsePoint>], i64)>,
    stopped: &(impl Fn() -> bool + Sync),
) -> Option<Vec<Vec<ResponsePoint>>> {
    channels
        .iter()
        .enumerate()
        .map(|(channel, response)| {
            let indices: Vec<i64> = (first..=last).collect();
            let sample = |&j: &i64| -> Option<ResponsePoint> {
                if j.rem_euclid(64) == 0 && stopped() {
                    return None;
                }
                if let Some((values, previous_first)) = previous
                    && j.rem_euclid(2) == 0
                    && let Some(reused) = usize::try_from(j / 2 - previous_first)
                        .ok()
                        .and_then(|at| values[channel].get(at))
                {
                    return Some(reused.clone());
                }
                Some(
                    response
                        .at(wavelength_from_omega(omega0 + j as f64 * step))
                        .checked(),
                )
            };
            parallel_map(&indices, sample).into_iter().collect()
        })
        .collect()
}

/// `f` over `items` in order, on as many threads as the machine has.
fn parallel_map<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let workers = thread::available_parallelism()
        .map_or(1, |n| n.get())
        .min(items.len().div_ceil(256).max(1));
    if workers <= 1 {
        return items.iter().map(f).collect();
    }
    let chunk = items.len().div_ceil(workers);
    thread::scope(|scope| {
        let handles: Vec<_> = items
            .chunks(chunk)
            .map(|part| scope.spawn(|| part.iter().map(&f).collect::<Vec<R>>()))
            .collect();
        handles
            .into_iter()
            .flat_map(|handle| handle.join().expect("a sampling thread panicked"))
            .collect()
    })
}

pub(crate) fn input_band(model: &SpectrumModel, step: f64, (first, last): (i64, i64)) -> Band {
    let count = (last - first + 1).max(0) as usize;
    let mut re = vec![0.0; count];
    let mut im = vec![0.0; count];
    for j in first..=last {
        let delta_omega = j as f64 * step;
        let magnitude = model.amplitude(delta_omega);
        let phase = model.phase(delta_omega);
        re[(j - first) as usize] = magnitude * phase.cos();
        im[(j - first) as usize] = magnitude * phase.sin();
    }
    Band { first, re, im }
}

/// How much of the input energy falls where some channel has no value, and the reason of
/// the first such point.
pub(crate) struct Missing {
    pub energy: f64,
    pub reason: Option<String>,
}

pub(crate) fn missing_response(input: &Band, values: &[Vec<ResponsePoint>]) -> Missing {
    let mut missing = 0.0;
    let mut total = 0.0;
    let mut reason: Option<String> = None;
    for index in 0..input.re.len() {
        let power = input.power_at(index);
        total += power;
        if let Some(absent) = values.iter().find(|channel| !channel[index].valid) {
            missing += power;
            if reason.is_none() {
                reason = absent[index].reason.clone();
            }
        }
    }
    Missing {
        energy: if total > 0.0 { missing / total } else { 0.0 },
        reason,
    }
}

/// Group delay of `H^passes` at the band's strongest output frequency, the channels weighted
/// by the power each carries there.
pub(crate) fn reference_delay(input: &Band, values: &[Vec<ResponsePoint>], passes: f64) -> f64 {
    let mut best = 0;
    let mut best_power = -1.0;
    for index in 0..input.re.len() {
        let power = input.power_at(index)
            * values
                .iter()
                .map(|channel| channel[index].transfer_power(passes))
                .sum::<f64>();
        if power > best_power {
            best_power = power;
            best = index;
        }
    }
    let mut delay = 0.0;
    let mut weight = 0.0;
    for channel in values {
        let Some(point) = channel.get(best) else {
            continue;
        };
        if !point.valid || !point.gd_fs.is_finite() {
            continue;
        }
        let power = point.transfer_power(passes);
        delay += power * passes * point.gd_fs;
        weight += power;
    }
    if weight > 0.0 { delay / weight } else { 0.0 }
}

/// Output spectrum of one channel on the band, the reference delay removed.
pub(crate) fn output_band(
    input: &Band,
    points: &[ResponsePoint],
    passes: f64,
    step: f64,
    delay: f64,
) -> Band {
    let mut re = vec![0.0; input.re.len()];
    let mut im = vec![0.0; input.re.len()];
    for index in 0..input.re.len() {
        let (hr, hi) = complex_power(&points[index], passes);
        let shift = -delay * (index as i64 + input.first) as f64 * step;
        let cr = hr * shift.cos() - hi * shift.sin();
        let ci = hr * shift.sin() + hi * shift.cos();
        re[index] = input.re[index] * cr - input.im[index] * ci;
        im[index] = input.re[index] * ci + input.im[index] * cr;
    }
    Band {
        first: input.first,
        re,
        im,
    }
}

/// The transform-limited spectrum: the input's amplitude with no phase.
pub(crate) fn flat_phase(input: &Band) -> Band {
    Band {
        first: input.first,
        re: input
            .re
            .iter()
            .zip(&input.im)
            .map(|(&re, &im)| re.hypot(im))
            .collect(),
        im: vec![0.0; input.re.len()],
    }
}

/// The carrier frequency of a wavelength, for the spectra at an arbitrary wavelength.
pub(crate) fn delta_omega_at(model: &SpectrumModel, wavelength_nm: f64) -> f64 {
    carrier_omega(wavelength_nm) - model.omega0
}
