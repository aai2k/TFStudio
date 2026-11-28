//! Numbers that describe a pulse before and after the element.
//!
//! Durations and peaks are read off the band-limited interpolant of the sampled envelope,
//! `A(t) = sum_j A_j exp(-i j dw t)`, which is exact for the spectrum the transform was
//! given, rather than off straight lines between samples. A spectral width is read off the
//! spectral intensity itself, evaluated at any frequency the search asks for. So a reported
//! width does not depend on how finely the curve is drawn.
//!
//! Definitions:
//!
//! - FWHM: distance between the outermost half-maximum crossings of the intensity, so a
//!   satellite above half the peak counts.
//! - RMS width: square root of the second central moment of the intensity; it weights the far
//!   wings by t^2, so it holds only as well as the time window holds the whole pulse.
//! - delay: shift of the intensity centroid from input to output.
//! - peak ratio: output peak intensity over input peak intensity, losses included.
//! - TL ratio: output peak over the peak the same output spectrum would reach with a flat
//!   phase, each polarization channel flattened on its own; 1 when the phase is flat. With s
//!   and p averaged, a delay between them lowers it too.
//! - TBP: intensity FWHM in time times intensity FWHM in frequency (Hz).
//! - residual GDD and TOD: the output's GDD and TOD averaged over its spectrum, weighted by
//!   spectral intensity.
//!
//! Delay, GDD and TOD come from analytic phase derivatives, never from differences between
//! neighbouring samples or a fit to an unwrapped phase.

use super::band::{Band, ResponsePoint};
use super::propagate::{Level, SpectrumPoint};
use super::spectrum::{SpectrumModel, wavelength_from_omega};
use std::f64::consts::PI;

const SEARCH_ITERATIONS: usize = 60;

fn golden() -> f64 {
    (5.0_f64.sqrt() - 1.0) / 2.0
}

/// `|A(t)|^2` of one band spectrum at an arbitrary time, by direct summation.
fn band_intensity_at(band: &Band, step: f64, time: f64) -> f64 {
    let cosine = (step * time).cos();
    let sine = -(step * time).sin();
    // exp(-i j dw t), stepped by rotation from the band's first index.
    let start = band.first as f64 * step * time;
    let mut wr = start.cos();
    let mut wi = -start.sin();
    let mut sum_re = 0.0;
    let mut sum_im = 0.0;
    for index in 0..band.re.len() {
        sum_re += band.re[index] * wr - band.im[index] * wi;
        sum_im += band.re[index] * wi + band.im[index] * wr;
        let next = wr * cosine - wi * sine;
        wi = wr * sine + wi * cosine;
        wr = next;
    }
    sum_re * sum_re + sum_im * sum_im
}

/// The mean over the channels of `|A(t)|^2` at `time`.
fn signal_intensity_at(bands: &[&Band], step: f64, time: f64) -> f64 {
    let sum: f64 = bands
        .iter()
        .map(|band| band_intensity_at(band, step, time))
        .sum();
    sum / bands.len() as f64
}

fn golden_maximum(evaluate: &dyn Fn(f64) -> f64, low: f64, high: f64) -> (f64, f64) {
    let (mut a, mut b) = (low, high);
    let ratio = golden();
    for _ in 0..SEARCH_ITERATIONS {
        let left = b - ratio * (b - a);
        let right = a + ratio * (b - a);
        if evaluate(left) < evaluate(right) {
            a = left;
        } else {
            b = right;
        }
    }
    let at = (a + b) / 2.0;
    (at, evaluate(at))
}

/// Where `evaluate` falls through `level` between `inside` (above) and `outside`.
fn bisect_crossing(evaluate: &dyn Fn(f64) -> f64, level: f64, inside: f64, outside: f64) -> f64 {
    let (mut a, mut b) = (inside, outside);
    for _ in 0..SEARCH_ITERATIONS {
        let middle = (a + b) / 2.0;
        if evaluate(middle) >= level {
            a = middle;
        } else {
            b = middle;
        }
    }
    (a + b) / 2.0
}

fn maximum_index(values: &[f64]) -> usize {
    let mut best = 0;
    for (index, &value) in values.iter().enumerate().skip(1) {
        if value > values[best] {
            best = index;
        }
    }
    best
}

struct Shape {
    peak: f64,
    peak_at: f64,
    /// NaN when a crossing falls outside the samples.
    width: f64,
    from: f64,
    to: f64,
}

/// Peak and half-maximum width of a sampled curve whose exact value anywhere is
/// `evaluate(x)`.
fn peak_and_width(axis: &[f64], samples: &[f64], evaluate: &dyn Fn(f64) -> f64) -> Shape {
    let top = maximum_index(samples);
    let (peak_at, peak) = golden_maximum(
        evaluate,
        axis[top.saturating_sub(1)],
        axis[(top + 1).min(axis.len() - 1)],
    );
    let half = peak / 2.0;
    let mut first = 0;
    while first < samples.len() && samples[first] < half {
        first += 1;
    }
    let mut last = samples.len() as isize - 1;
    while last >= 0 && samples[last as usize] < half {
        last -= 1;
    }
    if first == 0 || last == samples.len() as isize - 1 || first >= samples.len() || last < 0 {
        return Shape {
            peak,
            peak_at,
            width: f64::NAN,
            from: f64::NAN,
            to: f64::NAN,
        };
    }
    let last = last as usize;
    let from = bisect_crossing(evaluate, half, axis[first], axis[first - 1]);
    let to = bisect_crossing(evaluate, half, axis[last], axis[last + 1]);
    Shape {
        peak,
        peak_at,
        width: to - from,
        from,
        to,
    }
}

/// Duration, peak and moments of an intensity in time.
#[derive(Clone, Debug)]
pub struct Temporal {
    pub fwhm_fs: f64,
    pub rms_fs: f64,
    pub peak: f64,
    pub peak_at_fs: f64,
    pub centroid_fs: f64,
    pub energy: f64,
}

fn temporal_metrics(bands: &[&Band], step: f64, intensity: &[f64], time: &[f64]) -> Temporal {
    let evaluate = |at: f64| signal_intensity_at(bands, step, at);
    let shape = peak_and_width(time, intensity, &evaluate);
    let (mut energy, mut first, mut second) = (0.0, 0.0, 0.0);
    for index in 0..time.len() {
        energy += intensity[index];
        first += intensity[index] * time[index];
        second += intensity[index] * time[index] * time[index];
    }
    let centroid = first / energy;
    Temporal {
        fwhm_fs: shape.width,
        rms_fs: (second / energy - centroid * centroid).max(0.0).sqrt(),
        peak: shape.peak,
        peak_at_fs: shape.peak_at,
        centroid_fs: centroid,
        energy,
    }
}

/// The width of a spectral intensity, in frequency and in wavelength, and where it peaks.
#[derive(Clone, Debug)]
pub struct Bandwidth {
    pub fwhm_rad_per_fs: f64,
    pub fwhm_nm: f64,
    pub peak_nm: f64,
}

fn spectral_width(
    omega: &[f64],
    carrier: f64,
    samples: &[f64],
    evaluate: &dyn Fn(f64) -> f64,
) -> Bandwidth {
    let deltas: Vec<f64> = omega.iter().map(|value| value - carrier).collect();
    let shape = peak_and_width(&deltas, samples, evaluate);
    if !shape.width.is_finite() {
        return Bandwidth {
            fwhm_rad_per_fs: f64::NAN,
            fwhm_nm: f64::NAN,
            peak_nm: f64::NAN,
        };
    }
    Bandwidth {
        fwhm_rad_per_fs: shape.width,
        fwhm_nm: wavelength_from_omega(carrier + shape.from)
            - wavelength_from_omega(carrier + shape.to),
        peak_nm: wavelength_from_omega(carrier + shape.peak_at),
    }
}

struct PhaseMeans {
    input_delay_fs: f64,
    output_delay_fs: f64,
    gdd_fs2: f64,
    tod_fs3: f64,
}

/// Delay and mean GDD and TOD of the output, from the analytic derivatives of its total
/// spectral phase: the input's own phase plus N times the response's GD, GDD and TOD. Each is
/// a mean over the spectrum weighted by its intensity, summed over the band's samples. For
/// the delay this is exact rather than a convention: `t A(t)` and `-i dA/dw` are a Fourier
/// pair, so by Parseval's theorem the intensity centroid is `integral |A|^2 (d phi / dw) dw /
/// integral |A|^2 dw` for any spectrum. Channels are pooled by the energy each carries, as
/// their intensities are.
fn phase_means(model: &SpectrumModel, passes: f64, level: &Level) -> PhaseMeans {
    let (mut weight, mut gd, mut gdd, mut tod) = (0.0, 0.0, 0.0, 0.0);
    let mut input_weight = 0.0;
    let mut input_delay = 0.0;
    for index in 0..level.input.re.len() {
        let own = model.phase_derivatives((index as i64 + level.first) as f64 * level.step);
        let power = level.input.re[index].powi(2) + level.input.im[index].powi(2);
        input_weight += power;
        input_delay += power * own.gd_fs;
        for (channel, band) in level.outputs.iter().enumerate() {
            let point: &ResponsePoint = &level.values[channel][index];
            let w = band.re[index].powi(2) + band.im[index].powi(2);
            if w.is_nan() || w <= 0.0 || !point.valid {
                continue;
            }
            weight += w;
            gd += w * (own.gd_fs + passes * point.gd_fs);
            gdd += w * (own.gdd_fs2 + passes * point.gdd_fs2);
            tod += w * (own.tod_fs3 + passes * point.tod_fs3);
        }
    }
    PhaseMeans {
        input_delay_fs: input_delay / input_weight,
        output_delay_fs: gd / weight,
        gdd_fs2: gdd / weight,
        tod_fs3: tod / weight,
    }
}

/// The delay `phase_means` gives: output centroid less input centroid, fs.
pub(crate) fn analytic_delay(model: &SpectrumModel, passes: f64, level: &Level) -> f64 {
    let phase = phase_means(model, passes, level);
    phase.output_delay_fs - phase.input_delay_fs
}

/// Peak intensity the bands would reach with a flat phase, on the same scale.
fn transform_limited_peak(bands: &[Band]) -> f64 {
    let sum: f64 = bands
        .iter()
        .map(|band| {
            let amplitude: f64 = band
                .re
                .iter()
                .zip(&band.im)
                .map(|(&re, &im)| re.hypot(im))
                .sum();
            amplitude * amplitude
        })
        .sum();
    sum / bands.len() as f64
}

/// The mean over the bands of the power at each sample.
fn band_power(bands: &[&Band]) -> Vec<f64> {
    (0..bands[0].re.len())
        .map(|index| {
            bands
                .iter()
                .map(|band| band.re[index].powi(2) + band.im[index].powi(2))
                .sum::<f64>()
                / bands.len() as f64
        })
        .collect()
}

/// What describes the pulse before and after the element.
#[derive(Clone, Debug)]
pub struct Metrics {
    /// The Fourier-limited pulse of the input's spectrum.
    pub flp: Temporal,
    pub input: Temporal,
    pub output: Temporal,
    pub input_bandwidth: Bandwidth,
    pub output_bandwidth: Bandwidth,
    /// Intensity FWHM in time times intensity FWHM in frequency (Hz).
    pub input_time_bandwidth: f64,
    pub output_time_bandwidth: f64,
    pub residual_gdd_fs2: f64,
    pub residual_tod_fs3: f64,
    pub transform_limited_ratio: f64,
    pub broadening: f64,
    pub peak_ratio: f64,
    pub peak_vs_flp: f64,
    pub energy_ratio: f64,
    pub delay_fs: f64,
}

pub(crate) struct MetricsInput<'a> {
    pub model: &'a SpectrumModel,
    pub passes: f64,
    pub level: &'a Level,
    pub flp_band: &'a Band,
    pub flp_intensity: &'a [f64],
    pub time: &'a [f64],
    pub omega: &'a [f64],
    pub spectral_at: &'a dyn Fn(f64) -> SpectrumPoint,
}

pub(crate) fn pulse_metrics(args: MetricsInput) -> Metrics {
    let MetricsInput {
        model,
        passes,
        level,
        flp_band,
        flp_intensity,
        time,
        omega,
        spectral_at,
    } = args;
    let step = level.step;
    let carrier = model.omega0;
    let input_bands = [&level.input];
    let output_bands: Vec<&Band> = level.outputs.iter().collect();
    let flp = temporal_metrics(&[flp_band], step, flp_intensity, time);
    let input = temporal_metrics(&input_bands, step, &level.input_intensity, time);
    let output = temporal_metrics(&output_bands, step, &level.output_intensity, time);
    let input_bandwidth = spectral_width(omega, carrier, &band_power(&input_bands), &|delta| {
        spectral_at(delta).input
    });
    let output_bandwidth = spectral_width(omega, carrier, &band_power(&output_bands), &|delta| {
        spectral_at(delta).output
    });
    let time_bandwidth = |t: &Temporal, b: &Bandwidth| t.fwhm_fs * b.fwhm_rad_per_fs / (2.0 * PI);
    let phase = phase_means(model, passes, level);
    Metrics {
        input_time_bandwidth: time_bandwidth(&input, &input_bandwidth),
        output_time_bandwidth: time_bandwidth(&output, &output_bandwidth),
        residual_gdd_fs2: phase.gdd_fs2,
        residual_tod_fs3: phase.tod_fs3,
        transform_limited_ratio: output.peak / transform_limited_peak(&level.outputs),
        broadening: output.fwhm_fs / input.fwhm_fs,
        peak_ratio: output.peak / input.peak,
        peak_vs_flp: output.peak / flp.peak,
        energy_ratio: output.energy / input.energy,
        delay_fs: phase.output_delay_fs - phase.input_delay_fs,
        flp,
        input,
        output,
        input_bandwidth,
        output_bandwidth,
    }
}
