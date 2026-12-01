//! The Pulse Analysis window's run, as `computePulseAnalysis` of the JavaScript app
//! (`pulseAnalysis/pulseModel.js`) gives it: a pulse sent off or through a design's front,
//! back or whole part, and what the window draws and reports about it, in the units of the
//! window. Intensities in time are scaled so the Fourier-limited pulse peaks at 1; spectral
//! intensities so the input peaks at 1. A curve has at most 4000 points: past that each run of
//! samples is drawn by its lowest and highest in order, so a narrow peak keeps its height and
//! fast fringes their envelope, while the metrics are read from the full set.

use serde::Serialize;
use serde_json::Value;
#[cfg(test)]
use serde_json::json;
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::pulse::{
    Channel, DEFAULT_MAX_POINTS, Propagation, Pulse, ResponseOptions, ResponsePolarization, Shape,
    Table, coating_responses, propagate_pulse_until, spectrum_at, wavelength_from_omega,
};
use tf_optics::{Coefficient, PhaseEvaluator, PhaseSide};
use ts_rs::TS;

/// The spectrum view draws the band where the input carries at least this fraction of its peak
/// spectral intensity: below it nothing shows on a linear plot.
const DISPLAY_FLOOR: f64 = 1e-3;
/// The time view keeps the samples where a curve is above this fraction of the Fourier-limited
/// peak, which is below the plot's line width. It is also how far the input may stray from the
/// Fourier-limited pulse and still be drawn as the same curve.
const TIME_FLOOR: f64 = 1e-4;
/// Most samples one drawn curve carries.
const MAX_DRAWN_POINTS: usize = 4000;
/// Fewest frequencies the spectrum view is drawn on. A short pulse has a short time window and
/// so a coarse step in frequency, a few dozen samples across its band, which drawn with
/// straight lines between them look like a polygon. With fewer transform samples than this
/// across the drawn band, the view is evaluated afresh on the transform's step divided by a
/// whole number, so every transform sample is kept and nothing is drawn coarser than the
/// transform. Six hundred is about one per pixel of the plot.
const SPECTRUM_POINTS: usize = 600;

/// A number as JSON: null where it is not one, which the window reads as not available.
fn number(x: f64) -> Option<f64> {
    x.is_finite().then_some(x)
}

fn field(value: &Value, key: &str) -> f64 {
    value.get(key).and_then(Value::as_f64).unwrap_or(f64::NAN)
}

fn numbers(value: Option<&Value>) -> Vec<f64> {
    value
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .map(|x| x.as_f64().unwrap_or(f64::NAN))
                .collect()
        })
        .unwrap_or_default()
}

/// The pulse the window sends: `shape`, `centerWavelengthNm`, `durationFs`, `bandwidthNm`,
/// `order`, `table` (`wavelengthNm`, `intensity`, `phaseRad`), `gddFs2` and `todFs3`.
fn pulse_of(raw: &Value) -> Result<Pulse, String> {
    let name = raw.get("shape").and_then(Value::as_str).unwrap_or("");
    let shape = Shape::from_name(name).ok_or_else(|| format!("Unknown pulse shape: {name}"))?;
    let table = raw
        .get("table")
        .filter(|t| !t.is_null())
        .map(|table| Table {
            wavelength_nm: numbers(table.get("wavelengthNm")),
            intensity: numbers(table.get("intensity")),
            phase_rad: table
                .get("phaseRad")
                .filter(|p| !p.is_null())
                .map(|p| numbers(Some(p))),
        });
    Ok(Pulse {
        shape,
        center_wavelength_nm: field(raw, "centerWavelengthNm"),
        duration_fs: field(raw, "durationFs"),
        bandwidth_nm: field(raw, "bandwidthNm"),
        order: field(raw, "order"),
        table,
        gdd_fs2: field(raw, "gddFs2"),
        tod_fs3: field(raw, "todFs3"),
    })
}

/// A curve: `x` and `y` of the samples at `indices`, thinned for drawing.
#[derive(Serialize, TS)]
#[ts(rename = "PulseCurve")]
struct Curve {
    #[ts(type = "Array<number | null>")]
    x: Vec<f64>,
    #[ts(type = "Array<number | null>")]
    y: Vec<f64>,
}

impl Curve {
    fn empty() -> Curve {
        Curve {
            x: Vec::new(),
            y: Vec::new(),
        }
    }
}

/// The positions in `indices` to draw for `values`: all of them up to `MAX_DRAWN_POINTS`,
/// otherwise the lowest and highest of each run, in order.
fn thinned(indices: &[usize], values: &[f64]) -> Vec<usize> {
    if indices.len() <= MAX_DRAWN_POINTS {
        return indices.to_vec();
    }
    let run = (2 * indices.len()).div_ceil(MAX_DRAWN_POINTS);
    let mut kept = Vec::new();
    for start in (0..indices.len()).step_by(run) {
        let mut low = indices[start];
        let mut high = low;
        for &index in &indices[start + 1..(start + run).min(indices.len())] {
            if values[index] < values[low] {
                low = index;
            }
            if values[index] > values[high] {
                high = index;
            }
        }
        if low == high {
            kept.push(low);
        } else {
            kept.push(low.min(high));
            kept.push(low.max(high));
        }
    }
    kept
}

/// One curve against `x`: the samples at `indices`, thinned for drawing.
fn curve(x: &[f64], values: &[f64], indices: &[usize], shift_x: f64, scale_y: f64) -> Curve {
    let drawn = thinned(indices, values);
    Curve {
        x: drawn.iter().map(|&i| x[i] + shift_x).collect(),
        y: drawn.iter().map(|&i| values[i] * scale_y).collect(),
    }
}

/// One curve in time: the samples above the floor, thinned for drawing.
fn time_curve(time: &[f64], intensity: &[f64], scale: f64, offset: f64) -> Curve {
    let mut first = 0;
    let mut last = intensity.len() - 1;
    while first < last && intensity[first] * scale < TIME_FLOOR {
        first += 1;
    }
    while last > first && intensity[last] * scale < TIME_FLOOR {
        last -= 1;
    }
    let indices: Vec<usize> = (first..=last).collect();
    curve(time, intensity, &indices, offset, scale)
}

/// The mean of the finite values `read` gives over `count` channels, NaN if there are none.
fn mean_over_channels(count: usize, read: impl Fn(usize) -> f64) -> f64 {
    let values: Vec<f64> = (0..count).map(read).filter(|v| v.is_finite()).collect();
    if values.is_empty() {
        f64::NAN
    } else {
        values.iter().sum::<f64>() / values.len() as f64
    }
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "PulseSpectrumView")]
struct SpectrumView {
    input: Curve,
    output: Curve,
    #[serde(rename = "coatingGddFs2")]
    coating_gdd: Curve,
    #[serde(rename = "compensatingGddFs2")]
    compensating_gdd: Curve,
    #[ts(type = "[number | null, number | null] | null")]
    band_nm: Option<[f64; 2]>,
}

#[derive(Serialize, TS)]
struct PulseTimeView {
    flp: Curve,
    input: Curve,
    output: Curve,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
struct PulseMetrics {
    flp_fwhm_fs: Option<f64>,
    input_fwhm_fs: Option<f64>,
    output_fwhm_fs: Option<f64>,
    output_rms_fs: Option<f64>,
    peak_vs_flp: Option<f64>,
    transform_limited_ratio: Option<f64>,
    energy_ratio: Option<f64>,
    delay_fs: Option<f64>,
    residual_gdd_fs2: Option<f64>,
    residual_tod_fs3: Option<f64>,
    input_bandwidth_nm: Option<f64>,
    output_bandwidth_nm: Option<f64>,
    output_time_bandwidth: Option<f64>,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
struct PulseView {
    #[ts(type = "true")]
    valid: bool,
    converged: bool,
    chirped: bool,
    time: PulseTimeView,
    spectrum: SpectrumView,
    metrics: PulseMetrics,
    echo_delay_fs: Option<f64>,
}

#[derive(Serialize, TS)]
struct PulseFailure {
    #[ts(type = "false")]
    valid: bool,
    reason: String,
    detail: Option<String>,
}

#[derive(Serialize, TS)]
#[serde(untagged)]
#[ts(export)]
enum PulseAnalysisResult {
    Valid(PulseView),
    Failed(PulseFailure),
}

/// The spectrum view's curves evaluated at `intervals` + 1 frequencies even from `low_omega`
/// to `high_omega`, rad/fs, drawn against wavelength.
fn evaluated_curves(
    run: &Propagation,
    channels: &[&dyn Channel],
    passes: f64,
    (low_omega, high_omega): (f64, f64),
    intervals: usize,
    band_nm: [f64; 2],
) -> SpectrumView {
    let x: Vec<f64> = (0..=intervals)
        .map(|index| {
            wavelength_from_omega(
                low_omega + (high_omega - low_omega) * index as f64 / intervals as f64,
            )
        })
        .collect();
    let points: Vec<_> = x
        .iter()
        .map(|&wl| spectrum_at(&run.model, channels, passes, wl))
        .collect();
    let of = |read: &dyn Fn(&tf_optics::pulse::SpectrumPoint) -> f64| Curve {
        x: x.clone(),
        y: points.iter().map(read).collect(),
    };
    SpectrumView {
        input: of(&|p| p.input),
        output: of(&|p| p.output),
        coating_gdd: of(&|p| p.response_gdd_fs2),
        // The GDD that would undo the input's own chirp, to read against the response's: where
        // the two lie on each other across the spectrum, the net GDD is zero and the pulse
        // comes out compressed.
        compensating_gdd: of(&|p| -p.input_gdd_fs2),
        band_nm: Some(band_nm),
    }
}

/// The spectrum view's curves. The input spectrum is on its model's scale, which peaks at 1.
/// Where the transform has fewer samples across the drawn band than `SPECTRUM_POINTS`, the
/// curves are evaluated afresh on a finer step; otherwise the transform's own samples are
/// drawn, thinned.
fn spectrum_curves(run: &Propagation, channels: &[&dyn Channel], passes: f64) -> SpectrumView {
    let band = &run.band;
    let input_power: Vec<f64> = (0..band.input.re.len())
        .map(|i| band.input.power_at(i))
        .collect();
    let peak = input_power
        .iter()
        .copied()
        .fold(f64::NEG_INFINITY, f64::max);
    let indices: Vec<usize> = input_power
        .iter()
        .enumerate()
        .filter(|(_, power)| **power >= DISPLAY_FLOOR * peak)
        .map(|(i, _)| i)
        .collect();
    let (Some(&first), Some(&last)) = (indices.first(), indices.last()) else {
        return SpectrumView {
            input: Curve::empty(),
            output: Curve::empty(),
            coating_gdd: Curve::empty(),
            compensating_gdd: Curve::empty(),
            band_nm: None,
        };
    };
    // The band runs up in frequency, so down in wavelength.
    let band_nm = [band.wavelength_nm[last], band.wavelength_nm[first]];
    let steps = last - first;
    if steps > 0 && steps + 1 < SPECTRUM_POINTS {
        let intervals = (SPECTRUM_POINTS - 1).div_ceil(steps) * steps;
        return evaluated_curves(
            run,
            channels,
            passes,
            (band.omega[first], band.omega[last]),
            intervals,
            band_nm,
        );
    }
    let count = input_power.len();
    let output_power: Vec<f64> = (0..count)
        .map(|i| {
            mean_over_channels(band.outputs.len(), |c| {
                band.outputs[c].re[i].powi(2) + band.outputs[c].im[i].powi(2)
            })
        })
        .collect();
    let coating_gdd: Vec<f64> = (0..count)
        .map(|i| {
            mean_over_channels(band.responses.len(), |c| {
                let point = &band.responses[c][i];
                if point.valid {
                    passes * point.gdd_fs2
                } else {
                    f64::NAN
                }
            })
        })
        .collect();
    let compensating: Vec<f64> = band.input_gdd_fs2.iter().map(|v| -v).collect();
    SpectrumView {
        input: curve(&band.wavelength_nm, &input_power, &indices, 0.0, 1.0),
        output: curve(&band.wavelength_nm, &output_power, &indices, 0.0, 1.0),
        coating_gdd: curve(&band.wavelength_nm, &coating_gdd, &indices, 0.0, 1.0),
        compensating_gdd: curve(&band.wavelength_nm, &compensating, &indices, 0.0, 1.0),
        band_nm: Some(band_nm),
    }
}

/// Whether the input's own chirp changes its shape: whether, anywhere, it departs from the
/// Fourier-limited pulse by more than `TIME_FLOOR` of that pulse's peak. A phase that is
/// constant or linear in w only sets the pulse's phase and time origin and leaves it on the
/// Fourier-limited pulse.
fn is_chirped(run: &Propagation, scale: f64) -> bool {
    run.input_intensity
        .iter()
        .zip(&run.flp_intensity)
        .any(|(input, flp)| (input - flp).abs() * scale > TIME_FLOOR)
}

/// Time between the pulse and its first echo through the whole part: the substrate's group
/// delay there and back, at the carrier.
fn echo_delay_fs(design: &Design, theta_deg: f64, centre_nm: f64) -> f64 {
    PhaseEvaluator::new(
        design,
        PhaseSide::Whole,
        Coefficient::Transmission,
        theta_deg,
    )
    .ok()
    .and_then(|evaluator| evaluator.substrate_transit_gd_fs(centre_nm))
    .map_or(f64::NAN, |gd| 2.0 * gd)
}

fn plain_metrics(run: &Propagation) -> PulseMetrics {
    let m = &run.metrics;
    PulseMetrics {
        flp_fwhm_fs: number(m.flp.fwhm_fs),
        input_fwhm_fs: number(m.input.fwhm_fs),
        output_fwhm_fs: number(m.output.fwhm_fs),
        output_rms_fs: number(m.output.rms_fs),
        peak_vs_flp: number(m.peak_vs_flp),
        transform_limited_ratio: number(m.transform_limited_ratio),
        energy_ratio: number(m.energy_ratio),
        delay_fs: number(m.delay_fs),
        residual_gdd_fs2: number(m.residual_gdd_fs2),
        residual_tod_fs3: number(m.residual_tod_fs3),
        input_bandwidth_nm: number(m.input_bandwidth.fwhm_nm),
        output_bandwidth_nm: number(m.output_bandwidth.fwhm_nm),
        output_time_bandwidth: number(m.output_time_bandwidth),
    }
}

/// The pulse of `payload.request` sent through `payload.design`: `pulse`, `side` (`front`,
/// `back` or `whole`), `target` (`R` or `T`), `polarization` (`s`, `p` or `avg`), `thetaDeg`
/// and `passes`. A pulse that cannot be propagated answers `{ valid: false, reason, detail }`.
pub(super) fn analysis(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    evaluate(payload, catalogs, &|| false)
        .and_then(|result| serde_json::to_value(result).map_err(|error| error.to_string()))
}

pub(super) fn run(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let run = super::progress::Run::begin("pulseAnalysis", &payload)?;
    let result = evaluate(payload, catalogs, &|| run.is_stopped());
    if run.is_stopped() {
        return Ok(serde_json::json!({ "stopped": true }));
    }
    serde_json::to_value(result?).map_err(|error| error.to_string())
}

fn evaluate(
    payload: Value,
    catalogs: Option<Arc<Catalogs>>,
    stopped: &(impl Fn() -> bool + Sync),
) -> Result<PulseAnalysisResult, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let request = payload
        .get("request")
        .ok_or("The payload has no request.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let pulse = pulse_of(request.get("pulse").ok_or("The request has no pulse.")?)?;
    let text = |key: &str| request.get(key).and_then(Value::as_str);
    let side = PhaseSide::from_name(text("side").unwrap_or("front"))
        .ok_or("The side is none of front, back and whole.")?;
    let options = ResponseOptions {
        side,
        target: if text("target") == Some("T") {
            Coefficient::Transmission
        } else {
            Coefficient::Reflection
        },
        polarization: ResponsePolarization::from_name(text("polarization").unwrap_or("s"))
            .ok_or("The polarization is none of s, p and avg.")?,
        theta_deg: request
            .get("thetaDeg")
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
    };
    let passes = request.get("passes").and_then(Value::as_f64).unwrap_or(1.0);
    let responses = coating_responses(&design, options)?;
    let channels: Vec<&dyn Channel> = responses.iter().map(|r| r as &dyn Channel).collect();
    let run = match propagate_pulse_until(&pulse, &channels, passes, DEFAULT_MAX_POINTS, stopped) {
        Ok(run) => run,
        Err(failure) => {
            return Ok(PulseAnalysisResult::Failed(PulseFailure {
                valid: false,
                reason: failure.reason,
                detail: failure.detail,
            }));
        }
    };
    let scale = 1.0 / run.metrics.flp.peak;
    let spectrum = spectrum_curves(&run, &channels, passes);
    Ok(PulseAnalysisResult::Valid(PulseView {
        valid: true,
        converged: run.converged,
        chirped: is_chirped(&run, scale),
        time: PulseTimeView {
            flp: time_curve(&run.time, &run.flp_intensity, scale, 0.0),
            input: time_curve(&run.time, &run.input_intensity, scale, 0.0),
            // At its absolute delay; the window subtracts the delay to overlay it.
            output: time_curve(
                &run.time,
                &run.output_intensity,
                scale,
                run.reference_delay_fs,
            ),
        },
        spectrum,
        metrics: plain_metrics(&run),
        echo_delay_fs: if side == PhaseSide::Whole {
            number(echo_delay_fs(
                &design,
                options.theta_deg,
                pulse.center_wavelength_nm,
            ))
        } else {
            None
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pulse_wire_formats_keep_non_finite_values_and_missing_details_null() {
        let curve = Curve {
            x: vec![500.0, f64::INFINITY],
            y: vec![f64::NAN, 1.0],
        };
        assert_eq!(
            serde_json::to_value(curve).unwrap(),
            json!({ "x": [500.0, null], "y": [null, 1.0] })
        );
        let failure = PulseAnalysisResult::Failed(PulseFailure {
            valid: false,
            reason: "responseUnavailable".to_owned(),
            detail: None,
        });
        assert_eq!(
            serde_json::to_value(failure).unwrap(),
            json!({ "valid": false, "reason": "responseUnavailable", "detail": null })
        );
    }

    #[test]
    fn a_short_curve_is_drawn_whole() {
        let indices: Vec<usize> = (0..100).collect();
        let values: Vec<f64> = indices.iter().map(|&i| (i as f64).sin()).collect();
        assert_eq!(thinned(&indices, &values), indices);
    }

    #[test]
    fn a_long_curve_keeps_the_lowest_and_highest_of_each_run_in_order() {
        let n = 20_000;
        let indices: Vec<usize> = (0..n).collect();
        let mut values = vec![0.0; n];
        values[7_001] = 5.0;
        values[12_345] = -3.0;
        let drawn = thinned(&indices, &values);
        assert!(drawn.len() <= MAX_DRAWN_POINTS + 2);
        assert!(drawn.windows(2).all(|w| w[0] < w[1]), "in order");
        assert!(drawn.contains(&7_001) && drawn.contains(&12_345));
    }

    #[test]
    fn the_time_curve_drops_the_tails_below_the_floor_and_applies_scale_and_offset() {
        let time: Vec<f64> = (0..11).map(f64::from).collect();
        let mut intensity = vec![0.0; 11];
        intensity[4] = 0.5;
        intensity[5] = 2.0;
        intensity[6] = 0.5;
        let drawn = time_curve(&time, &intensity, 0.5, 100.0);
        assert_eq!(drawn.x, vec![104.0, 105.0, 106.0]);
        assert_eq!(drawn.y, vec![0.25, 1.0, 0.25]);
    }

    #[test]
    fn a_pulse_in_the_request_with_no_shape_is_refused() {
        assert!(pulse_of(&json!({ "shape": "triangle" })).is_err());
        let pulse = pulse_of(&json!({
            "shape": "gaussian", "centerWavelengthNm": 800, "durationFs": 30, "gddFs2": 0, "todFs3": 0,
        }))
        .unwrap();
        assert_eq!(pulse.shape, Shape::Gaussian);
        assert!(pulse.bandwidth_nm.is_nan());
    }
}
