//! The pulse code against what the JavaScript app computes, `tools/reference/pulse.mjs`: a
//! pulse of every shape sent off or through designs of the corpus (front, back and the whole
//! part, s, p and natural light, oblique incidence, several passes), the grid it settles on,
//! the intensities, the band spectra, the coating's response at the band's samples, the
//! metrics and the spectra at any wavelength. A pulse that is refused is refused for the
//! same reason.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_optics::pulse::{
    Channel, DEFAULT_MAX_POINTS, Propagation, Pulse, ResponseOptions, ResponsePolarization, Shape,
    Table, coating_responses, propagate_pulse, spectrum_at,
};
use tf_optics::{Coefficient, PhaseSide};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    fixture: String,
    shape: String,
    pulse: Value,
    request: Request,
    result: Recorded,
}

#[derive(Deserialize)]
struct Request {
    side: String,
    target: String,
    polarization: String,
    #[serde(rename = "thetaDeg")]
    theta_deg: f64,
    passes: f64,
}

#[derive(Deserialize)]
struct Recorded {
    valid: bool,
    reason: Option<String>,
    detail: Option<String>,
    converged: Option<bool>,
    points: Option<usize>,
    time_step_fs: Option<f64>,
    carrier_omega: Option<f64>,
    reference_delay_fs: Option<f64>,
    #[serde(default)]
    time_at: Vec<usize>,
    #[serde(default)]
    time: Vec<Option<f64>>,
    #[serde(default)]
    flp_intensity: Vec<Option<f64>>,
    #[serde(default)]
    input_intensity: Vec<Option<f64>>,
    #[serde(default)]
    output_intensity: Vec<Option<f64>>,
    band_length: Option<usize>,
    band_first: Option<i64>,
    #[serde(default)]
    band_at: Vec<usize>,
    #[serde(default)]
    band_omega: Vec<Option<f64>>,
    #[serde(default)]
    band_wavelength_nm: Vec<Option<f64>>,
    #[serde(default)]
    band_input_re: Vec<Option<f64>>,
    #[serde(default)]
    band_input_im: Vec<Option<f64>>,
    #[serde(default)]
    band_input_gdd_fs2: Vec<Option<f64>>,
    #[serde(default)]
    band_outputs: Vec<RecordedBand>,
    #[serde(default)]
    band_responses: Vec<Vec<RecordedResponse>>,
    metrics: Option<Value>,
    #[serde(default)]
    spectrum_at: Vec<RecordedSpectrum>,
}

#[derive(Deserialize)]
struct RecordedBand {
    re: Vec<Option<f64>>,
    im: Vec<Option<f64>>,
}

#[derive(Deserialize)]
struct RecordedResponse {
    valid: bool,
    re: Option<f64>,
    im: Option<f64>,
    gd_fs: Option<f64>,
    gdd_fs2: Option<f64>,
    tod_fs3: Option<f64>,
}

#[derive(Deserialize)]
struct RecordedSpectrum {
    wavelength_nm: f64,
    input: Option<f64>,
    output: Option<f64>,
    response_gdd_fs2: Option<f64>,
    input_gdd_fs2: Option<f64>,
}

fn number(value: &Value, key: &str) -> f64 {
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

fn pulse_of(shape: &str, pulse: &Value) -> Pulse {
    let table = pulse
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
    Pulse {
        shape: Shape::from_name(pulse["shape"].as_str().unwrap_or(shape)).unwrap(),
        center_wavelength_nm: number(pulse, "centerWavelengthNm"),
        duration_fs: number(pulse, "durationFs"),
        bandwidth_nm: number(pulse, "bandwidthNm"),
        order: number(pulse, "order"),
        table,
        gdd_fs2: number(pulse, "gddFs2"),
        tod_fs3: number(pulse, "todFs3"),
    }
}

/// `|got - want|` as a fraction of `absolute + relative |want|`; two values that are not
/// numbers agree.
fn fraction(got: f64, want: Option<f64>, absolute: f64, relative: f64) -> f64 {
    match want {
        None if !got.is_finite() => 0.0,
        None => f64::INFINITY,
        Some(want) if got == want => 0.0,
        Some(want) => (got - want).abs() / (absolute + relative * want.abs()),
    }
}

fn peak_of(values: &[Option<f64>]) -> f64 {
    values
        .iter()
        .flatten()
        .fold(0.0_f64, |peak, v| peak.max(v.abs()))
}

struct Worsts {
    scalar: Worst,
    intensity: Worst,
    band: Worst,
    response: Worst,
    metric: Worst,
    spectrum: Worst,
}

fn check_array(
    worst: &mut Worst,
    label: &str,
    got: impl Fn(usize) -> f64,
    at: &[usize],
    want: &[Option<f64>],
    scale: f64,
    relative: f64,
) {
    assert_eq!(at.len(), want.len(), "{label}: recorded lengths");
    for (position, &i) in at.iter().enumerate() {
        worst.check(fraction(got(i), want[position], scale, relative), || {
            format!("{label} [{i}]")
        });
    }
}

const METRIC_KEYS: [(&str, &[&str]); 3] = [
    (
        "flp",
        &[
            "fwhm_fs",
            "rms_fs",
            "peak",
            "peak_at_fs",
            "centroid_fs",
            "energy",
        ],
    ),
    (
        "input",
        &[
            "fwhm_fs",
            "rms_fs",
            "peak",
            "peak_at_fs",
            "centroid_fs",
            "energy",
        ],
    ),
    (
        "output",
        &[
            "fwhm_fs",
            "rms_fs",
            "peak",
            "peak_at_fs",
            "centroid_fs",
            "energy",
        ],
    ),
];

fn check_metrics(worst: &mut Worst, label: &str, got: &Propagation, want: &Value) {
    let m = &got.metrics;
    let temporal = |name: &str| match name {
        "flp" => &m.flp,
        "input" => &m.input,
        _ => &m.output,
    };
    for (name, keys) in METRIC_KEYS {
        let t = temporal(name);
        for &key in keys {
            let value = match key {
                "fwhm_fs" => t.fwhm_fs,
                "rms_fs" => t.rms_fs,
                "peak" => t.peak,
                "peak_at_fs" => t.peak_at_fs,
                "centroid_fs" => t.centroid_fs,
                _ => t.energy,
            };
            let recorded = want[name][key].as_f64();
            // A time that is read at a peak is read to the search's own resolution.
            let absolute = if key == "peak_at_fs" || key == "centroid_fs" {
                1e-5
            } else {
                1e-12
            };
            worst.check(fraction(value, recorded, absolute, 1e-7), || {
                format!("{label}: {name}.{key}")
            });
        }
    }
    let flat: [(&str, f64); 12] = [
        ("input_time_bandwidth", m.input_time_bandwidth),
        ("output_time_bandwidth", m.output_time_bandwidth),
        ("residual_gdd_fs2", m.residual_gdd_fs2),
        ("residual_tod_fs3", m.residual_tod_fs3),
        ("transform_limited_ratio", m.transform_limited_ratio),
        ("broadening", m.broadening),
        ("peak_ratio", m.peak_ratio),
        ("peak_vs_flp", m.peak_vs_flp),
        ("energy_ratio", m.energy_ratio),
        ("delay_fs", m.delay_fs),
        ("input_bandwidth.fwhm_nm", m.input_bandwidth.fwhm_nm),
        ("output_bandwidth.fwhm_nm", m.output_bandwidth.fwhm_nm),
    ];
    for (key, value) in flat {
        let recorded = match key.split_once('.') {
            Some((group, field)) => want[group][field].as_f64(),
            None => want[key].as_f64(),
        };
        worst.check(fraction(value, recorded, 1e-9, 1e-7), || {
            format!("{label}: {key}")
        });
    }
    for (key, value) in [
        (
            "input_bandwidth.fwhm_rad_per_fs",
            m.input_bandwidth.fwhm_rad_per_fs,
        ),
        (
            "output_bandwidth.fwhm_rad_per_fs",
            m.output_bandwidth.fwhm_rad_per_fs,
        ),
        ("input_bandwidth.peak_nm", m.input_bandwidth.peak_nm),
        ("output_bandwidth.peak_nm", m.output_bandwidth.peak_nm),
    ] {
        let (group, field) = key.split_once('.').unwrap();
        worst.check(
            fraction(value, want[group][field].as_f64(), 1e-9, 1e-7),
            || format!("{label}: {key}"),
        );
    }
}

#[test]
fn the_pulse_code_matches_the_javascript() {
    let file: File = data("pulse.json");
    let mut w = Worsts {
        scalar: Worst::new("scalar", 1.0),
        intensity: Worst::new("intensity", 1.0),
        band: Worst::new("band spectrum", 1.0),
        response: Worst::new("coating response", 1.0),
        metric: Worst::new("metric", 1.0),
        spectrum: Worst::new("spectrum at a wavelength", 1.0),
    };
    let (mut valid, mut refused) = (0, 0);
    for case in &file.cases {
        let label = format!(
            "{} {} {} {}{} {} deg",
            case.fixture,
            case.shape,
            case.request.side,
            case.request.target,
            case.request.polarization,
            case.request.theta_deg
        );
        let design = Design::read(&design_file(&format!("{}.tfs", case.fixture))).unwrap();
        let pulse = pulse_of(&case.shape, &case.pulse);
        let options = ResponseOptions {
            side: PhaseSide::from_name(&case.request.side).unwrap(),
            target: if case.request.target == "T" {
                Coefficient::Transmission
            } else {
                Coefficient::Reflection
            },
            polarization: ResponsePolarization::from_name(&case.request.polarization).unwrap(),
            theta_deg: case.request.theta_deg,
        };
        let responses = coating_responses(&design, options).unwrap();
        let channels: Vec<&dyn Channel> = responses.iter().map(|r| r as &dyn Channel).collect();
        let want = &case.result;
        let got = match propagate_pulse(&pulse, &channels, case.request.passes, DEFAULT_MAX_POINTS)
        {
            Ok(got) => got,
            Err(failure) => {
                assert!(
                    !want.valid,
                    "{label}: refused as {} but the JavaScript propagated it",
                    failure.reason
                );
                assert_eq!(
                    Some(&failure.reason),
                    want.reason.as_ref(),
                    "{label}: the reason"
                );
                assert_eq!(failure.detail, want.detail, "{label}: the detail");
                refused += 1;
                continue;
            }
        };
        assert!(
            want.valid,
            "{label}: propagated but the JavaScript refused it as {:?}",
            want.reason
        );
        valid += 1;
        assert_eq!(Some(got.converged), want.converged, "{label}: converged");
        assert_eq!(Some(got.points), want.points, "{label}: transform size");
        let scalar = |worst: &mut Worst,
                      what: &str,
                      value: f64,
                      recorded: Option<f64>,
                      absolute: f64,
                      relative: f64| {
            worst.check(fraction(value, recorded, absolute, relative), || {
                format!("{label}: {what}")
            });
        };
        scalar(
            &mut w.scalar,
            "time step",
            got.time_step_fs,
            want.time_step_fs,
            0.0,
            1e-13,
        );
        scalar(
            &mut w.scalar,
            "carrier",
            got.carrier_omega,
            want.carrier_omega,
            0.0,
            1e-13,
        );
        scalar(
            &mut w.scalar,
            "reference delay",
            got.reference_delay_fs,
            want.reference_delay_fs,
            1e-9,
            1e-9,
        );

        let (flp_peak, in_peak, out_peak) = (
            peak_of(&want.flp_intensity),
            peak_of(&want.input_intensity),
            peak_of(&want.output_intensity),
        );
        check_array(
            &mut w.scalar,
            &format!("{label}: time"),
            |i| got.time[i],
            &want.time_at,
            &want.time,
            0.0,
            1e-12,
        );
        let at = &want.time_at;
        check_array(
            &mut w.intensity,
            &format!("{label}: flp"),
            |i| got.flp_intensity[i],
            at,
            &want.flp_intensity,
            1e-9 * flp_peak,
            1e-9,
        );
        check_array(
            &mut w.intensity,
            &format!("{label}: input"),
            |i| got.input_intensity[i],
            at,
            &want.input_intensity,
            1e-9 * in_peak,
            1e-9,
        );
        check_array(
            &mut w.intensity,
            &format!("{label}: output"),
            |i| got.output_intensity[i],
            at,
            &want.output_intensity,
            1e-9 * out_peak,
            1e-9,
        );

        assert_eq!(
            Some(got.band.omega.len()),
            want.band_length,
            "{label}: band length"
        );
        assert_eq!(
            Some(got.band.input.first),
            want.band_first,
            "{label}: band start"
        );
        let at = &want.band_at;
        check_array(
            &mut w.band,
            &format!("{label}: omega"),
            |i| got.band.omega[i],
            at,
            &want.band_omega,
            0.0,
            1e-13,
        );
        check_array(
            &mut w.band,
            &format!("{label}: wavelength"),
            |i| got.band.wavelength_nm[i],
            at,
            &want.band_wavelength_nm,
            0.0,
            1e-13,
        );
        check_array(
            &mut w.band,
            &format!("{label}: input re"),
            |i| got.band.input.re[i],
            at,
            &want.band_input_re,
            1e-13,
            1e-10,
        );
        check_array(
            &mut w.band,
            &format!("{label}: input im"),
            |i| got.band.input.im[i],
            at,
            &want.band_input_im,
            1e-13,
            1e-10,
        );
        check_array(
            &mut w.band,
            &format!("{label}: input GDD"),
            |i| got.band.input_gdd_fs2[i],
            at,
            &want.band_input_gdd_fs2,
            1e-9,
            1e-10,
        );
        for (channel, band) in want.band_outputs.iter().enumerate() {
            let scale = peak_of(&band.re).max(peak_of(&band.im));
            check_array(
                &mut w.band,
                &format!("{label}: output {channel} re"),
                |i| got.band.outputs[channel].re[i],
                at,
                &band.re,
                1e-9 * scale,
                1e-9,
            );
            check_array(
                &mut w.band,
                &format!("{label}: output {channel} im"),
                |i| got.band.outputs[channel].im[i],
                at,
                &band.im,
                1e-9 * scale,
                1e-9,
            );
        }
        assert_eq!(
            got.band.responses.len(),
            want.band_responses.len(),
            "{label}: channels"
        );
        for (channel, points) in want.band_responses.iter().enumerate() {
            for (position, recorded) in points.iter().enumerate() {
                let i = at[position];
                let point = &got.band.responses[channel][i];
                let name = |what: &str| format!("{label}: channel {channel} [{i}] {what}");
                assert_eq!(point.valid, recorded.valid, "{}", name("valid"));
                if !recorded.valid {
                    continue;
                }
                w.response
                    .check(fraction(point.re, recorded.re, 1e-10, 1e-9), || name("re"));
                w.response
                    .check(fraction(point.im, recorded.im, 1e-10, 1e-9), || name("im"));
                w.response
                    .check(fraction(point.gd_fs, recorded.gd_fs, 1e-9, 1e-9), || {
                        name("GD")
                    });
                w.response.check(
                    fraction(point.gdd_fs2, recorded.gdd_fs2, 1e-8, 1e-9),
                    || name("GDD"),
                );
                w.response.check(
                    fraction(point.tod_fs3, recorded.tod_fs3, 1e-7, 1e-9),
                    || name("TOD"),
                );
            }
        }
        check_metrics(&mut w.metric, &label, &got, want.metrics.as_ref().unwrap());
        for recorded in &want.spectrum_at {
            let point = spectrum_at(
                &got.model,
                &channels,
                case.request.passes,
                recorded.wavelength_nm,
            );
            let name = |what: &str| format!("{label}: {} nm {what}", recorded.wavelength_nm);
            w.spectrum
                .check(fraction(point.input, recorded.input, 1e-12, 1e-9), || {
                    name("input")
                });
            w.spectrum
                .check(fraction(point.output, recorded.output, 1e-12, 1e-9), || {
                    name("output")
                });
            w.spectrum.check(
                fraction(
                    point.response_gdd_fs2,
                    recorded.response_gdd_fs2,
                    1e-8,
                    1e-9,
                ),
                || name("response GDD"),
            );
            w.spectrum.check(
                fraction(point.input_gdd_fs2, recorded.input_gdd_fs2, 1e-9, 1e-10),
                || name("input GDD"),
            );
        }
    }
    println!("{valid} pulses propagated, {refused} refused");
    for worst in [
        &w.scalar,
        &w.intensity,
        &w.band,
        &w.response,
        &w.metric,
        &w.spectrum,
    ] {
        worst.report();
    }
    assert!(valid >= 12 && refused >= 2);
}
