//! A pulse sent through a linear optical element given by its complex transfer function, by
//! Fourier transform.
//!
//! The output spectrum is the input spectrum times `H(w)^N` for N passes, with H the full
//! complex coefficient at every frequency. Nothing is expanded in powers of `dw`, so the
//! ripple and the higher-order terms a GDD curve hides reach the output pulse.
//!
//! Grid. The envelope is sampled uniformly in `dw = w - w0`. The step in time is set by the
//! pulse and fixes the span in frequency, `2 pi / dt`, which is at least twice the band the
//! pulse occupies. H is evaluated only inside that band, where the input spectral intensity
//! is above [`SPECTRAL_FLOOR`] of its peak, and the rest is zero. The time window is
//! `2 pi / d(dw)`. A transform is periodic, so a pulse longer than the window wraps onto
//! itself and still looks like a pulse. The window is therefore doubled until the energy in
//! its outer edges is negligible and the window twice as long draws the same curves; a
//! result that never gets there is returned marked unconverged rather than drawn as if it
//! were right.
//!
//! Zero frequency. A pulse of a few optical cycles has a spectrum whose far tail reaches
//! `w = 0`. The band stops there. A pulse with more than a negligible share of its spectral
//! energy at or below zero frequency is refused: its envelope no longer describes a field.
//!
//! Reference delay. The output is computed with the group delay at the band's strongest
//! frequency removed, so a mirror stack that delays the pulse by picoseconds does not need a
//! window picoseconds long. That delay is the response's own analytic group delay there and
//! is returned as `reference_delay_fs`. The output's times on the returned grid, and in its
//! metrics, are measured from it; the reported delay, `metrics.delay_fs`, is absolute.
//!
//! Polarization. Each channel is one polarization, s or p. An unpolarized pulse is an equal
//! mix of the two; their fields do not interfere in the intensity, so the output intensity is
//! the mean of the channel intensities.
//!
//! Units: time fs, angular frequency rad/fs, wavelength nm.

use super::band::{
    Band, Channel, Missing, ResponsePoint, band_indices, delta_omega_at, flat_phase, input_band,
    missing_response, output_band, reference_delay, sample_band, zero_frequency_share,
};
use super::fft::fft_in_place;
use super::metrics::{Metrics, MetricsInput, analytic_delay, pulse_metrics};
use super::spectrum::{Pulse, SpectrumModel, pulse_problem, wavelength_from_omega};
use std::f64::consts::PI;
use std::sync::Arc;

/// The band outside which the input spectral intensity is below this fraction of its peak is
/// left unevaluated. Cutting the spectrum there moves a reported duration by a few parts in
/// 1e7 for a Gaussian and in 1e6 for sech2, far below what a plot or a four-digit readout can
/// show.
pub const SPECTRAL_FLOOR: f64 = 1e-12;
/// Samples per transform-limited intensity FWHM. The shortest feature the band above can
/// carry, `2 pi` over its width, is a third of that FWHM for a Gaussian and a fifth for sech2,
/// so it spans nine samples or more and the drawn curve needs no interpolation.
const SAMPLES_PER_DURATION: f64 = 48.0;
/// The most of the transform's span in frequency the band may take. Past the whole span, band
/// samples would land on slots already taken and add to them, folding the spectrum onto
/// itself; the half left empty keeps two samples or more across the shortest feature the band
/// can carry. A measured spectrum with a baseline across a wide range carries light far from
/// its line, and this is what sizes the step for it.
const BAND_SHARE: f64 = 0.5;
/// The outer eighth of the window on each side is the guard band: energy there is energy
/// about to wrap round from the other end.
const GUARD_FRACTION: f64 = 0.125;
/// Most energy the guard band may hold, of the input or of any output channel. A share
/// `eps` that wraps round lands on the pulse coherently and could move its intensity by up to
/// `2 sqrt(eps)` of the peak, 2e-4 here; what of it does reach the curves also changes them
/// from one window to the next, which [`INTENSITY_AGREEMENT`] bounds.
const GUARD_ENERGY: f64 = 1e-8;
/// Most of the input's spectral energy that may be cut off: at or below zero frequency, or
/// where the response has no value. Cutting a share `eps` moves the transform-limited
/// duration by about `sqrt(eps)`, 3e-5 here, below the last of the four digits it is read to.
const CUT_ENERGY: f64 = 1e-9;
/// A pulse folded back into the window by a whole number of windows can leave the guard band
/// empty, but a fold that carries much energy moves the transformed pulse's centroid away
/// from the delay the analytic group delay gives. Unfolded, the two agree to about 1e-6 of the
/// pulse duration, and to under 1e-3 where a material table ends inside the band.
const DELAY_AGREEMENT: f64 = 1e-3;
/// Most the input or output intensity may change, as a share of its peak, from a window to
/// the one twice as long. Content wrapped an odd number of times lands elsewhere in the
/// longer window, so a faint fold shows here.
const INTENSITY_AGREEMENT: f64 = 1e-5;
/// Largest transform: about 22 000 transform-limited durations.
pub const DEFAULT_MAX_POINTS: usize = 1 << 20;

/// A pulse that was refused or could not be propagated: `reason` is the key the window words
/// it by, `detail` what the response said where it is known.
#[derive(Clone, Debug, PartialEq)]
pub struct Failure {
    pub reason: String,
    pub detail: Option<String>,
}

impl Failure {
    fn of(reason: &str) -> Failure {
        Failure {
            reason: reason.to_string(),
            detail: None,
        }
    }
}

/// The spectra at one wavelength, on the band's scale.
#[derive(Clone, Copy, Debug)]
pub struct SpectrumPoint {
    /// Input spectral intensity.
    pub input: f64,
    /// Output spectral intensity, averaged over the channels as the intensities are.
    pub output: f64,
    /// The response's GDD over all passes, averaged over the channels that have a value.
    pub response_gdd_fs2: f64,
    /// The input's own GDD.
    pub input_gdd_fs2: f64,
}

/// The samples of the band the result is read from.
pub struct BandView {
    pub omega: Vec<f64>,
    pub wavelength_nm: Vec<f64>,
    pub input: Band,
    pub input_gdd_fs2: Vec<f64>,
    pub outputs: Vec<Band>,
    pub responses: Vec<Vec<ResponsePoint>>,
}

/// A propagated pulse.
pub struct Propagation {
    /// Whether the time window holds the whole pulse and a window twice as long draws the same
    /// curves.
    pub converged: bool,
    pub points: usize,
    pub time_step_fs: f64,
    pub carrier_omega: f64,
    pub reference_delay_fs: f64,
    pub time: Vec<f64>,
    /// The Fourier-limited pulse, the input and the output, on one scale.
    pub flp_intensity: Vec<f64>,
    pub input_intensity: Vec<f64>,
    pub output_intensity: Vec<f64>,
    pub band: BandView,
    pub metrics: Metrics,
    /// The input's spectrum model, for [`spectrum_at`].
    pub model: Arc<SpectrumModel>,
}

struct Context<'a> {
    model: &'a SpectrumModel,
    channels: &'a [&'a dyn Channel],
    passes: f64,
    dt: f64,
}

/// One evaluation of every signal on a grid of `points` samples.
pub(crate) struct Level {
    pub points: usize,
    pub step: f64,
    pub first: i64,
    pub values: Vec<Vec<ResponsePoint>>,
    pub input: Band,
    pub outputs: Vec<Band>,
    pub delay: f64,
    pub input_intensity: Vec<f64>,
    pub output_intensity: Vec<f64>,
    guard: f64,
    missing: Missing,
    output_energy: f64,
    delay_mismatch_fs: f64,
}

fn next_power_of_two(value: f64) -> usize {
    2f64.powf(value.max(2.0).log2().ceil()) as usize
}

/// `|A(t)|^2` on the time grid, ascending from `-n/2 dt`, for a band spectrum. The overall
/// scale `(d(dw) / 2 pi)^2` is left off; every signal shares it.
fn band_to_intensity(band: &Band, points: usize) -> Vec<f64> {
    let mut re = vec![0.0; points];
    let mut im = vec![0.0; points];
    for index in 0..band.re.len() {
        let slot = (index as i64 + band.first).rem_euclid(points as i64) as usize;
        re[slot] += band.re[index];
        im[slot] += band.im[index];
    }
    // A(t_m) = sum_j A_j exp(-2 pi i j m / n): the exp(-iwt) convention.
    fft_in_place(&mut re, &mut im, -1.0);
    let half = points / 2;
    let mut intensity = vec![0.0; points];
    for m in 0..points {
        intensity[(m + half) % points] = re[m] * re[m] + im[m] * im[m];
    }
    intensity
}

fn guard_energy(intensity: &[f64]) -> f64 {
    let guard = (intensity.len() as f64 * GUARD_FRACTION).floor() as usize;
    let (mut edge, mut total) = (0.0, 0.0);
    for (index, &value) in intensity.iter().enumerate() {
        total += value;
        if index < guard || index >= intensity.len() - guard {
            edge += value;
        }
    }
    if total > 0.0 { edge / total } else { 0.0 }
}

fn average_intensity(intensities: &[Vec<f64>]) -> Vec<f64> {
    let count = intensities.len() as f64;
    let mut result = vec![0.0; intensities[0].len()];
    for intensity in intensities {
        for (slot, value) in result.iter_mut().zip(intensity) {
            *slot += value / count;
        }
    }
    result
}

/// Total of a sampled intensity and its centroid in samples from the window's middle.
fn centroid_in_samples(intensity: &[f64]) -> (f64, f64) {
    let (mut total, mut moment) = (0.0, 0.0);
    let middle = intensity.len() as f64 / 2.0;
    for (index, &value) in intensity.iter().enumerate() {
        total += value;
        moment += value * (index as f64 - middle);
    }
    (total, moment / total)
}

/// Largest change in the input and output intensity from a level to the next, at the same
/// times, as a share of each curve's peak. The next level has twice the samples in the same
/// band and the same t = 0, so with nothing folded its sums are twice as large and its
/// intensities four times.
fn intensity_change(coarse: &Level, fine: &Level) -> f64 {
    let offset = coarse.points / 2;
    let mut change: f64 = 0.0;
    for (before, after) in [
        (&coarse.input_intensity, &fine.input_intensity),
        (&coarse.output_intensity, &fine.output_intensity),
    ] {
        let (mut peak, mut largest): (f64, f64) = (0.0, 0.0);
        for m in 0..coarse.points {
            peak = peak.max(after[m + offset]);
            largest = largest.max((4.0 * before[m] - after[m + offset]).abs());
        }
        change = change.max(largest / peak);
    }
    change
}

/// Whether a level holds the whole pulse: nothing at its edges, nothing folded in.
fn fits(model: &SpectrumModel, level: &Level) -> bool {
    level.guard <= GUARD_ENERGY
        && level.delay_mismatch_fs.abs() <= DELAY_AGREEMENT * model.resolution_fs
}

fn check_stop(stopped: &impl Fn() -> bool) -> Result<(), Failure> {
    if stopped() {
        Err(Failure::of("stopped"))
    } else {
        Ok(())
    }
}

fn evaluate_level(
    context: &Context,
    points: usize,
    previous: Option<&Level>,
    stopped: &(impl Fn() -> bool + Sync),
) -> Result<Level, Failure> {
    check_stop(stopped)?;
    let Context {
        model,
        channels,
        passes,
        dt,
    } = *context;
    let step = 2.0 * PI / (points as f64 * dt);
    let indices = band_indices(model, step);
    let values = sample_band(
        channels,
        (model.omega0, step),
        indices,
        previous.map(|p| (p.values.as_slice(), p.first)),
        stopped,
    )
    .ok_or_else(|| Failure::of("stopped"))?;
    check_stop(stopped)?;
    let input = input_band(model, step, indices);
    // Every level keeps the first level's reference delay, so their samples fall at the same
    // times and can be compared one for one.
    let delay = previous.map_or_else(|| reference_delay(&input, &values, passes), |p| p.delay);
    let outputs: Vec<Band> = values
        .iter()
        .map(|channel| output_band(&input, channel, passes, step, delay))
        .collect();
    let input_intensity = band_to_intensity(&input, points);
    let channel_intensities: Vec<Vec<f64>> = outputs
        .iter()
        .map(|band| band_to_intensity(band, points))
        .collect();
    let output_intensity = average_intensity(&channel_intensities);
    let guard = channel_intensities
        .iter()
        .map(|intensity| guard_energy(intensity))
        .fold(guard_energy(&input_intensity), f64::max);
    let missing = missing_response(&input, &values);
    let (_, before) = centroid_in_samples(&input_intensity);
    let (output_energy, after) = centroid_in_samples(&output_intensity);
    let mut level = Level {
        points,
        step,
        first: indices.0,
        values,
        input,
        outputs,
        delay,
        input_intensity,
        output_intensity,
        guard,
        missing,
        output_energy,
        delay_mismatch_fs: 0.0,
    };
    level.delay_mismatch_fs =
        analytic_delay(model, passes, &level) - (delay + (after - before) * dt);
    Ok(level)
}

/// The spectra at any vacuum wavelength, evaluated there rather than read off the band's
/// samples, on the band's scale.
pub fn spectrum_at(
    model: &SpectrumModel,
    channels: &[&dyn Channel],
    passes: f64,
    wavelength_nm: f64,
) -> SpectrumPoint {
    let delta_omega = delta_omega_at(model, wavelength_nm);
    let input = model.amplitude(delta_omega).powi(2);
    let points: Vec<ResponsePoint> = channels
        .iter()
        .map(|channel| channel.at(wavelength_nm).checked())
        .collect();
    let transfer = points
        .iter()
        .map(|point| point.transfer_power(passes))
        .sum::<f64>()
        / points.len() as f64;
    let valid: Vec<&ResponsePoint> = points
        .iter()
        .filter(|p| p.valid && p.gdd_fs2.is_finite())
        .collect();
    SpectrumPoint {
        input,
        output: input * transfer,
        response_gdd_fs2: if valid.is_empty() {
            f64::NAN
        } else {
            passes * valid.iter().map(|p| p.gdd_fs2).sum::<f64>() / valid.len() as f64
        },
        input_gdd_fs2: model.phase_derivatives(delta_omega).gdd_fs2,
    }
}

/// The first evaluation, or why the pulse is refused before or at it.
fn start_level(
    context: &Context,
    max_points: usize,
    stopped: &(impl Fn() -> bool + Sync),
) -> Result<Level, Failure> {
    let share = zero_frequency_share(context.model);
    if share > CUT_ENERGY {
        return Err(Failure::of("spectrumReachesZeroFrequency"));
    }
    // Sized to hold the input's own spread of arrival times clear of the guard band; the
    // response's spread is found by growing it.
    let points = max_points.min(next_power_of_two(
        context.model.input_time_extent() / (1.0 - 2.0 * GUARD_FRACTION) / context.dt,
    ));
    let level = evaluate_level(context, points, None, stopped)?;
    if level.missing.energy > CUT_ENERGY {
        return Err(Failure {
            reason: "responseUnavailable".to_string(),
            detail: level.missing.reason.clone(),
        });
    }
    // Nothing comes out at all, as behind total internal reflection: there is no pulse to
    // describe, and every number would be noise.
    if level.output_energy > 0.0 {
        Ok(level)
    } else {
        Err(Failure::of("noOutput"))
    }
}

/// Sends `pulse` through the element whose polarization channels are `channels`, `passes`
/// times, on a transform of at most `max_points` samples. The pulse is refused, with the
/// reason, if it cannot be modelled, reaches zero frequency, or the element has no value
/// where the pulse has light or passes none of it.
pub fn propagate_pulse(
    pulse: &Pulse,
    channels: &[&dyn Channel],
    passes: f64,
    max_points: usize,
) -> Result<Propagation, Failure> {
    propagate_pulse_until(pulse, channels, passes, max_points, &|| false)
}

/// Propagates a pulse and returns the `stopped` failure when cancellation is requested.
pub fn propagate_pulse_until(
    pulse: &Pulse,
    channels: &[&dyn Channel],
    passes: f64,
    max_points: usize,
    stopped: &(impl Fn() -> bool + Sync),
) -> Result<Propagation, Failure> {
    check_stop(stopped)?;
    if let Some(problem) = pulse_problem(pulse) {
        return Err(Failure::of(problem));
    }
    let model =
        Arc::new(SpectrumModel::new(pulse, SPECTRAL_FLOOR).map_err(|_| Failure::of("table"))?);
    let dt = (model.resolution_fs / SAMPLES_PER_DURATION)
        .min(2.0 * PI * BAND_SHARE / (model.high - model.low));
    let context = Context {
        model: &model,
        channels,
        passes,
        dt,
    };
    let mut level = start_level(&context, max_points, stopped)?;
    // A level counts only when the next one, twice as long, fits as well and draws the same
    // curves; that one, the finer in frequency, is the result.
    let mut confirmed = false;
    while !confirmed && level.points * 2 <= max_points {
        let next = evaluate_level(&context, level.points * 2, Some(&level), stopped)?;
        confirmed = fits(&model, &level)
            && fits(&model, &next)
            && intensity_change(&level, &next) <= INTENSITY_AGREEMENT;
        level = next;
    }
    check_stop(stopped)?;
    Ok(assemble(&context, level, confirmed, Arc::clone(&model)))
}

fn assemble(
    context: &Context,
    level: Level,
    converged: bool,
    shared_model: Arc<SpectrumModel>,
) -> Propagation {
    let Context {
        model,
        channels,
        passes,
        dt,
    } = *context;
    let points = level.points;
    let time: Vec<f64> = (0..points)
        .map(|index| (index as f64 - points as f64 / 2.0) * dt)
        .collect();
    let omega: Vec<f64> = (0..level.input.re.len())
        .map(|index| model.omega0 + (index as i64 + level.first) as f64 * level.step)
        .collect();
    let wavelength_nm: Vec<f64> = omega.iter().map(|&w| wavelength_from_omega(w)).collect();
    let input_gdd_fs2: Vec<f64> = omega
        .iter()
        .map(|&w| model.phase_derivatives(w - model.omega0).gdd_fs2)
        .collect();
    let flp_band = flat_phase(&level.input);
    let flp_intensity = band_to_intensity(&flp_band, points);
    let spectral_at = |delta: f64| {
        spectrum_at(
            model,
            channels,
            passes,
            wavelength_from_omega(model.omega0 + delta),
        )
    };
    let metrics = pulse_metrics(MetricsInput {
        model,
        passes,
        level: &level,
        flp_band: &flp_band,
        flp_intensity: &flp_intensity,
        time: &time,
        omega: &omega,
        spectral_at: &spectral_at,
    });
    let Level {
        input,
        outputs,
        values,
        delay,
        input_intensity,
        output_intensity,
        ..
    } = level;
    Propagation {
        converged,
        points,
        time_step_fs: dt,
        carrier_omega: model.omega0,
        reference_delay_fs: delay,
        time,
        flp_intensity,
        input_intensity,
        output_intensity,
        band: BandView {
            omega,
            wavelength_nm,
            input,
            input_gdd_fs2,
            outputs,
            responses: values,
        },
        metrics,
        model: shared_model,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pulse::spectrum::{Shape, carrier_omega};
    use std::f64::consts::LN_2;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn gaussian(duration_fs: f64, center_nm: f64) -> Pulse {
        Pulse {
            shape: Shape::Gaussian,
            center_wavelength_nm: center_nm,
            duration_fs,
            bandwidth_nm: f64::NAN,
            order: f64::NAN,
            table: None,
            gdd_fs2: 0.0,
            tod_fs3: 0.0,
        }
    }

    #[test]
    fn stops_after_starting_coating_sampling() {
        let samples = AtomicUsize::new(0);
        let channel = |_: f64| {
            samples.fetch_add(1, Ordering::Relaxed);
            ResponsePoint::none(None)
        };
        let stopped = || samples.load(Ordering::Relaxed) != 0;
        let result = propagate_pulse_until(
            &gaussian(30.0, 800.0),
            &[&channel],
            1.0,
            DEFAULT_MAX_POINTS,
            &stopped,
        );
        assert_eq!(result.err().unwrap().reason, "stopped");
        assert!(samples.load(Ordering::Relaxed) > 0);
    }

    /// An element that only delays by `gd_fs` and adds `gdd_fs2`: `H = exp(i psi)` with
    /// `psi = gd dw + gdd dw^2 / 2` about the carrier of `center_nm`.
    fn delay_and_chirp(
        center_nm: f64,
        gd_fs: f64,
        gdd_fs2: f64,
    ) -> impl Fn(f64) -> ResponsePoint + Sync {
        let omega0 = carrier_omega(center_nm);
        move |wavelength_nm| {
            let dw = carrier_omega(wavelength_nm) - omega0;
            let psi = gd_fs * dw + 0.5 * gdd_fs2 * dw * dw;
            ResponsePoint {
                valid: true,
                re: psi.cos(),
                im: psi.sin(),
                gd_fs: gd_fs + gdd_fs2 * dw,
                gdd_fs2,
                tod_fs3: 0.0,
                reason: None,
            }
        }
    }

    #[test]
    fn a_gaussian_through_a_pure_gdd_broadens_as_macleod_eq_11_14() {
        // tau_new = tau sqrt(1 + (4 ln 2 GDD / tau^2)^2) for the intensity FWHM tau.
        let (tau, gdd) = (20.0, 300.0);
        let element = delay_and_chirp(800.0, 0.0, gdd);
        let channels: [&dyn Channel; 1] = [&element];
        let got =
            propagate_pulse(&gaussian(tau, 800.0), &channels, 1.0, DEFAULT_MAX_POINTS).unwrap();
        let expected = tau * (1.0 + (4.0 * LN_2 * gdd / (tau * tau)).powi(2)).sqrt();
        assert!(got.converged);
        assert!(
            (got.metrics.output.fwhm_fs / expected - 1.0).abs() < 1e-5,
            "{}",
            got.metrics.output.fwhm_fs
        );
        assert!((got.metrics.flp.fwhm_fs / tau - 1.0).abs() < 1e-5);
        assert!((got.metrics.residual_gdd_fs2 - gdd).abs() < 1e-6);
        assert!((got.metrics.energy_ratio - 1.0).abs() < 1e-9);
    }

    #[test]
    fn a_pure_delay_moves_the_pulse_and_changes_nothing_else() {
        let element = delay_and_chirp(800.0, 750.0, 0.0);
        let channels: [&dyn Channel; 1] = [&element];
        let got =
            propagate_pulse(&gaussian(25.0, 800.0), &channels, 2.0, DEFAULT_MAX_POINTS).unwrap();
        assert!(
            (got.metrics.delay_fs - 1500.0).abs() < 1e-6,
            "{}",
            got.metrics.delay_fs
        );
        assert!((got.reference_delay_fs - 1500.0).abs() < 1e-6);
        assert!((got.metrics.output.fwhm_fs / 25.0 - 1.0).abs() < 1e-5);
        assert!((got.metrics.peak_vs_flp - 1.0).abs() < 1e-9);
    }

    #[test]
    fn a_pulse_that_reaches_zero_frequency_is_refused() {
        let element = delay_and_chirp(800.0, 0.0, 0.0);
        let channels: [&dyn Channel; 1] = [&element];
        let refused = propagate_pulse(&gaussian(1.5, 800.0), &channels, 1.0, DEFAULT_MAX_POINTS)
            .err()
            .unwrap();
        assert_eq!(refused.reason, "spectrumReachesZeroFrequency");
    }

    #[test]
    fn an_element_with_no_value_where_the_pulse_has_light_is_refused_with_its_reason() {
        let nothing = |_: f64| ResponsePoint::none(Some("no coefficient".to_string()));
        let channels: [&dyn Channel; 1] = [&nothing];
        let refused = propagate_pulse(&gaussian(30.0, 800.0), &channels, 1.0, DEFAULT_MAX_POINTS)
            .err()
            .unwrap();
        assert_eq!(refused.reason, "responseUnavailable");
        assert_eq!(refused.detail.as_deref(), Some("no coefficient"));
    }

    #[test]
    fn a_pulse_missing_a_setting_is_refused_by_name() {
        let element = delay_and_chirp(800.0, 0.0, 0.0);
        let channels: [&dyn Channel; 1] = [&element];
        let refused = propagate_pulse(&gaussian(0.0, 800.0), &channels, 1.0, DEFAULT_MAX_POINTS)
            .err()
            .unwrap();
        assert_eq!(refused.reason, "duration");
    }
}
