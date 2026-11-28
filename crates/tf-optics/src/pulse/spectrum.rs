//! Input pulse spectra.
//!
//! A pulse is a carrier wavelength, a spectral amplitude and a spectral phase, all written
//! down in the frequency offset `dw = w - w0` rather than obtained by transforming a time
//! profile, so the spectrum carries no sampling error of its own. Every model is normalised
//! to unit spectral amplitude at its peak.
//!
//! Conventions: time factor `exp(-iwt)`, the same as the transfer matrix, so a transfer
//! function `exp(i psi(w))` delays the pulse by `d psi / dw`; `dw` in rad/fs, time in fs,
//! wavelength in nm; typed spectral phase `phi(dw) = GDD dw^2 / 2 + TOD dw^3 / 6`, GDD > 0
//! delaying the higher frequencies, as glass does (an up-chirp).
//!
//! Shapes, with `tau` the intensity FWHM in time of the transform-limited pulse:
//!
//! - gaussian: `|A(dw)| = exp(-tau^2 dw^2 / (8 ln 2))`
//! - sech2: `|A(dw)| = sech(pi T0 dw / 2)`, `tau = 2 ln(1 + sqrt 2) T0`
//! - superGaussian: `|A(dw)|^2 = exp(-ln 2 |2 dw / W|^p)`, W the intensity FWHM in angular
//!   frequency and p the order; p = 2 is the Gaussian
//! - table: spectral intensity per unit frequency and, optionally, phase, read against
//!   wavelength, interpolated in w, zero outside the table
//!
//! The Gaussian pair is Macleod, Thin-Film Optical Filters, 5th ed., Eqs. 11.7 and 11.8, with
//! `tau = 2 sqrt(ln 2) mu` and `tau dw = 4 ln 2` (p. 416). The sech pair is
//! `integral sech(t/T0) exp(i dw t) dt = pi T0 sech(pi T0 dw / 2)`, the hyperbolic secant
//! being its own Fourier transform; the sech2 intensity FWHM `1.7627 T0` and the product
//! 0.315 are in Kaertner, Ultrafast Optics, MIT 6.977 notes, section 2.8, Table 2.2.
//!
//! A super-Gaussian's width is entered as a FWHM in wavelength. Its profile is symmetric in
//! frequency, so the half-maximum points sit at `w0 +- W/2` and the wavelength width
//! converts to W exactly: `dlambda = 2 pi c (1/(w0 - W/2) - 1/(w0 + W/2))`.
//!
//! A table's phase is in rad with the same convention as the transfer matrix: the group
//! delay it carries is `+d phi / dw`. Written wrapped into one turn, it is unwrapped. It is
//! interpolated by a not-a-knot cubic spline, which reads a phase that is a GDD and a TOD
//! back exactly, and its derivatives are the spline's own. Its value and slope at the carrier
//! are removed, as the typed phase has none: they set only the pulse's phase and time
//! origin, which a measured phase leaves arbitrary. The intensity is interpolated by PCHIP,
//! the rule tabulated materials use, which never overshoots below zero.

use super::spline::NotAKnotSpline;
use std::f64::consts::{LN_2, PI, SQRT_2};
use tf_materials::{Interpolation, Interpolator};
use tmmcore::C_NM_PER_FS;

/// The shapes a pulse spectrum can have.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Gaussian,
    Sech2,
    SuperGaussian,
    Table,
}

impl Shape {
    pub fn from_name(name: &str) -> Option<Shape> {
        match name {
            "gaussian" => Some(Shape::Gaussian),
            "sech2" => Some(Shape::Sech2),
            "superGaussian" => Some(Shape::SuperGaussian),
            "table" => Some(Shape::Table),
            _ => None,
        }
    }
}

/// A measured spectrum: vacuum wavelength in nm, intensity per unit frequency and,
/// optionally, phase in rad.
#[derive(Clone, Debug, Default)]
pub struct Table {
    pub wavelength_nm: Vec<f64>,
    pub intensity: Vec<f64>,
    pub phase_rad: Option<Vec<f64>>,
}

/// The input pulse. A field a shape does not use is NaN. `gdd_fs2` and `tod_fs3` are added
/// on top of any shape.
#[derive(Clone, Debug)]
pub struct Pulse {
    pub shape: Shape,
    pub center_wavelength_nm: f64,
    pub duration_fs: f64,
    pub bandwidth_nm: f64,
    pub order: f64,
    pub table: Option<Table>,
    pub gdd_fs2: f64,
    pub tod_fs3: f64,
}

/// The intensity FWHM of a sech^2 pulse over its T0: `2 ln(1 + sqrt 2)`.
fn sech2_fwhm_per_t0() -> f64 {
    2.0 * (1.0 + SQRT_2).ln()
}

/// Angular frequency in rad/fs of a vacuum wavelength in nm.
pub fn carrier_omega(center_wavelength_nm: f64) -> f64 {
    2.0 * PI * C_NM_PER_FS / center_wavelength_nm
}

/// Vacuum wavelength in nm of an angular frequency in rad/fs.
pub fn wavelength_from_omega(omega: f64) -> f64 {
    2.0 * PI * C_NM_PER_FS / omega
}

/// Intensity FWHM in angular frequency, rad/fs, of a profile symmetric in w: the positive
/// root W of `dlambda = 2 pi c (1/(w0 - W/2) - 1/(w0 + W/2))`, written as `4 w0^2 / (k +
/// sqrt(k^2 + 4 w0^2))` with `k = 4 pi c / dlambda` so no digits cancel.
fn omega_width_from_wavelength_width(center_wavelength_nm: f64, width_nm: f64) -> f64 {
    let omega0 = carrier_omega(center_wavelength_nm);
    let k = 4.0 * PI * C_NM_PER_FS / width_nm;
    4.0 * omega0 * omega0 / (k + (k * k + 4.0 * omega0 * omega0).sqrt())
}

fn largest(values: impl IntoIterator<Item = f64>) -> f64 {
    values
        .into_iter()
        .fold(f64::NEG_INFINITY, |peak, v| if v > peak { v } else { peak })
}

/// One row of a spectrum table as the model reads it.
#[derive(Clone, Copy, Debug)]
struct Row {
    omega: f64,
    intensity: f64,
    phase: f64,
}

const TURN: f64 = 2.0 * PI;
/// How far past one turn a wrapped phase may still span: a value near +-pi written to three
/// decimals is rounded outward by up to 4.1e-4 rad at each end.
const ROUNDING_RAD: f64 = 1e-3;

/// Phases in radians, unwrapped when they are written wrapped. A phase whose values all lie
/// within one turn is taken as wrapped, and every jump of more than pi between neighbours is
/// taken out by whole turns. A phase that spans more than one turn comes back as given.
fn unwrapped_phase(values: &[f64]) -> Vec<f64> {
    let mut out = values.to_vec();
    let low = values.iter().copied().fold(f64::INFINITY, f64::min);
    let high = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    if high - low > TURN + ROUNDING_RAD {
        return out;
    }
    for index in 1..out.len() {
        let turns = ((out[index] - out[index - 1]) / TURN + 0.5).floor();
        if turns != 0.0 {
            out[index] -= turns * TURN;
        }
    }
    out
}

/// The rows of a spectrum table the model reads: positive wavelength, finite phase and
/// intensity not below zero, in order of rising w, the first of any rows that share a w, the
/// phase unwrapped along them when it is written wrapped. A table with a phase drops a row
/// whose phase is missing.
fn table_rows(table: &Table) -> Vec<Row> {
    let mut rows: Vec<Row> = table
        .wavelength_nm
        .iter()
        .enumerate()
        .map(|(index, &wavelength)| Row {
            omega: if wavelength > 0.0 {
                carrier_omega(wavelength)
            } else {
                f64::NAN
            },
            intensity: table.intensity.get(index).copied().unwrap_or(f64::NAN),
            phase: match &table.phase_rad {
                Some(phase) => phase.get(index).copied().unwrap_or(f64::NAN),
                None => 0.0,
            },
        })
        .filter(|row| row.omega.is_finite() && row.intensity >= 0.0 && row.phase.is_finite())
        .collect();
    rows.sort_by(|a, b| a.omega.total_cmp(&b.omega));
    let sorted = rows.clone();
    let mut kept: Vec<Row> = sorted
        .iter()
        .enumerate()
        .filter(|(index, row)| *index == 0 || row.omega > sorted[index - 1].omega)
        .map(|(_, row)| *row)
        .collect();
    let phase = unwrapped_phase(&kept.iter().map(|r| r.phase).collect::<Vec<_>>());
    for (row, unwrapped) in kept.iter_mut().zip(phase) {
        row.phase = unwrapped;
    }
    kept
}

/// Whether `x` is a number above zero.
fn is_positive(x: f64) -> bool {
    x > 0.0
}

/// Whether a table holds two rows the model reads and light in at least one.
fn readable_table(table: Option<&Table>) -> bool {
    let Some(table) = table else { return false };
    let rows = table_rows(table);
    rows.len() >= 2 && rows.iter().any(|row| row.intensity > 0.0)
}

/// Why a pulse cannot be modelled, or `None`: the name of the first setting that is missing.
pub fn pulse_problem(pulse: &Pulse) -> Option<&'static str> {
    if !is_positive(pulse.center_wavelength_nm) {
        return Some("centerWavelength");
    }
    match pulse.shape {
        Shape::Gaussian | Shape::Sech2 => (!is_positive(pulse.duration_fs)).then_some("duration"),
        Shape::SuperGaussian => {
            if !is_positive(pulse.bandwidth_nm) {
                Some("bandwidth")
            } else if !is_positive(pulse.order) {
                Some("order")
            } else {
                None
            }
        }
        Shape::Table => (!readable_table(pulse.table.as_ref())).then_some("table"),
    }
}

/// Half-maximum width of sampled (x, y) points, by straight lines between them.
fn sampled_half_width(xs: &[f64], ys: &[f64]) -> f64 {
    let peak = largest(ys.iter().copied());
    let above: Vec<bool> = ys.iter().map(|&y| y >= peak / 2.0).collect();
    let first = above.iter().position(|&a| a).unwrap_or(0);
    let last = above.iter().rposition(|&a| a).unwrap_or(0);
    let crossing = |inside: usize, outside: isize| {
        if outside < 0 || outside as usize >= xs.len() {
            return xs[inside];
        }
        let outside = outside as usize;
        let t = (peak / 2.0 - ys[outside]) / (ys[inside] - ys[outside]);
        xs[outside] + t * (xs[inside] - xs[outside])
    };
    crossing(last, last as isize + 1) - crossing(first, first as isize - 1)
}

/// Index range of the rows at or above `level`, one more row on each side.
fn rows_above(rows: &[Row], level: f64) -> (usize, usize) {
    let mut first = 0;
    while first < rows.len() - 1 && rows[first].intensity < level {
        first += 1;
    }
    let mut last = rows.len() - 1;
    while last > first && rows[last].intensity < level {
        last -= 1;
    }
    (first.saturating_sub(1), (last + 1).min(rows.len() - 1))
}

/// The derivatives of a spectral phase, in fs, fs^2 and fs^3.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PhaseDerivatives {
    pub gd_fs: f64,
    pub gdd_fs2: f64,
    pub tod_fs3: f64,
}

/// A measured phase less its value and slope at the carrier.
struct TablePhase {
    spline: NotAKnotSpline,
    value: f64,
    slope: f64,
}

impl TablePhase {
    fn new(spline: NotAKnotSpline) -> TablePhase {
        let at_carrier = spline.derivatives_at(0.0);
        TablePhase {
            value: at_carrier.value,
            slope: at_carrier.derivatives[0],
            spline,
        }
    }

    fn value(&self, delta_omega: f64) -> f64 {
        self.spline.value(delta_omega) - self.value - self.slope * delta_omega
    }

    fn derivatives(&self, delta_omega: f64) -> [f64; 3] {
        let point = self.spline.derivatives_at(delta_omega);
        [
            point.derivatives[0] - self.slope,
            point.derivatives[1],
            point.derivatives[2],
        ]
    }
}

enum Profile {
    Gaussian {
        width: f64,
    },
    Sech2 {
        scale: f64,
    },
    SuperGaussian {
        order: f64,
        width: f64,
    },
    Table {
        first_omega: f64,
        last_omega: f64,
        intensity: Interpolator,
    },
}

/// The spectrum of a pulse: amplitude, phase and phase derivatives as functions of `dw`, the
/// band `[low, high]` outside which the intensity is below the floor of its peak (for a
/// table, out to the row beyond the last one above it), and the transform-limited duration
/// that sizes the time step.
pub struct SpectrumModel {
    pub omega0: f64,
    pub low: f64,
    pub high: f64,
    pub resolution_fs: f64,
    gdd_fs2: f64,
    tod_fs3: f64,
    profile: Profile,
    table_phase: Option<TablePhase>,
}

struct Shaped {
    profile: Profile,
    low: f64,
    high: f64,
    resolution_fs: f64,
    table_phase: Option<TablePhase>,
}

fn gaussian_model(duration_fs: f64, floor: f64) -> Shaped {
    let width = duration_fs * duration_fs / (8.0 * LN_2);
    let half = (4.0 * LN_2 * (1.0 / floor).ln()).sqrt() / duration_fs;
    Shaped {
        profile: Profile::Gaussian { width },
        low: -half,
        high: half,
        resolution_fs: duration_fs,
        table_phase: None,
    }
}

fn sech2_model(duration_fs: f64, floor: f64) -> Shaped {
    let scale = PI * (duration_fs / sech2_fwhm_per_t0()) / 2.0;
    let half = (1.0 / floor.sqrt()).acosh() / scale;
    Shaped {
        profile: Profile::Sech2 { scale },
        low: -half,
        high: half,
        resolution_fs: duration_fs,
        table_phase: None,
    }
}

fn super_gaussian_model(pulse: &Pulse, floor: f64) -> Shaped {
    let order = pulse.order;
    let width = omega_width_from_wavelength_width(pulse.center_wavelength_nm, pulse.bandwidth_nm);
    let half = (width / 2.0) * (1.0 / floor).log2().powf(1.0 / order);
    Shaped {
        profile: Profile::SuperGaussian { order, width },
        low: -half,
        high: half,
        // The transform-limited Gaussian of the same spectral FWHM; exact for p = 2.
        resolution_fs: 4.0 * LN_2 / width,
        table_phase: None,
    }
}

fn table_model(pulse: &Pulse, floor: f64) -> Result<Shaped, String> {
    let table = pulse
        .table
        .as_ref()
        .ok_or("A pulse spectrum needs a table")?;
    let omega0 = carrier_omega(pulse.center_wavelength_nm);
    let rows: Vec<Row> = table_rows(table)
        .into_iter()
        .map(|row| Row {
            omega: row.omega - omega0,
            ..row
        })
        .collect();
    if rows.len() < 2 {
        return Err("A pulse spectrum needs at least two rows".to_string());
    }
    let peak = largest(rows.iter().map(|r| r.intensity));
    if !is_positive(peak) {
        return Err("A pulse spectrum needs a positive intensity".to_string());
    }
    let normalized: Vec<(f64, f64)> = rows.iter().map(|r| (r.omega, r.intensity / peak)).collect();
    let intensity = Interpolator::new(&normalized, Interpolation::Pchip)
        .ok_or("A pulse spectrum needs at least two rows")?;
    let (first, last) = rows_above(&rows, floor * peak);
    let omegas: Vec<f64> = rows.iter().map(|r| r.omega).collect();
    let intensities: Vec<f64> = rows.iter().map(|r| r.intensity).collect();
    let phases: Vec<(f64, f64)> = rows.iter().map(|r| (r.omega, r.phase)).collect();
    Ok(Shaped {
        profile: Profile::Table {
            first_omega: rows[0].omega,
            last_omega: rows[rows.len() - 1].omega,
            intensity,
        },
        low: rows[first].omega,
        high: rows[last].omega,
        resolution_fs: 4.0 * LN_2 / sampled_half_width(&omegas, &intensities),
        table_phase: Some(TablePhase::new(NotAKnotSpline::new(&phases))),
    })
}

impl SpectrumModel {
    /// The model of `pulse`, with the band cut where the spectral intensity falls to `floor`
    /// of its peak. The pulse has to be one `pulse_problem` accepts.
    pub fn new(pulse: &Pulse, floor: f64) -> Result<SpectrumModel, String> {
        let shaped = match pulse.shape {
            Shape::Gaussian => gaussian_model(pulse.duration_fs, floor),
            Shape::Sech2 => sech2_model(pulse.duration_fs, floor),
            Shape::SuperGaussian => super_gaussian_model(pulse, floor),
            Shape::Table => table_model(pulse, floor)?,
        };
        Ok(SpectrumModel {
            omega0: carrier_omega(pulse.center_wavelength_nm),
            low: shaped.low,
            high: shaped.high,
            resolution_fs: shaped.resolution_fs,
            gdd_fs2: if pulse.gdd_fs2.is_nan() {
                0.0
            } else {
                pulse.gdd_fs2
            },
            tod_fs3: if pulse.tod_fs3.is_nan() {
                0.0
            } else {
                pulse.tod_fs3
            },
            profile: shaped.profile,
            table_phase: shaped.table_phase,
        })
    }

    /// The spectral amplitude at `dw`, 1 at the peak.
    pub fn amplitude(&self, delta_omega: f64) -> f64 {
        match &self.profile {
            Profile::Gaussian { width } => (-width * delta_omega * delta_omega).exp(),
            Profile::Sech2 { scale } => 1.0 / (scale * delta_omega).cosh(),
            Profile::SuperGaussian { order, width } => {
                (-0.5 * LN_2 * (2.0 * delta_omega / width).abs().powf(*order)).exp()
            }
            Profile::Table {
                first_omega,
                last_omega,
                intensity,
            } => {
                if delta_omega >= *first_omega && delta_omega <= *last_omega {
                    intensity.value(delta_omega).max(0.0).sqrt()
                } else {
                    0.0
                }
            }
        }
    }

    /// The spectral phase at `dw`, rad.
    pub fn phase(&self, delta_omega: f64) -> f64 {
        delta_omega * delta_omega * (self.gdd_fs2 / 2.0 + self.tod_fs3 * delta_omega / 6.0)
            + self
                .table_phase
                .as_ref()
                .map_or(0.0, |t| t.value(delta_omega))
    }

    /// The group delay, GDD and TOD of the input's own phase at `dw`.
    pub fn phase_derivatives(&self, delta_omega: f64) -> PhaseDerivatives {
        let table = self
            .table_phase
            .as_ref()
            .map_or([0.0; 3], |t| t.derivatives(delta_omega));
        PhaseDerivatives {
            gd_fs: delta_omega * (self.gdd_fs2 + self.tod_fs3 * delta_omega / 2.0) + table[0],
            gdd_fs2: self.gdd_fs2 + self.tod_fs3 * delta_omega + table[1],
            tod_fs3: self.tod_fs3 + table[2],
        }
    }

    /// A rough span of time about t = 0 that the input pulse covers: its transform-limited
    /// duration plus twice the larger group delay its own phase gives at the band's edges.
    /// Used only to size the first time window, which is then grown until the result fits.
    pub fn input_time_extent(&self) -> f64 {
        let low = self.phase_derivatives(self.low).gd_fs.abs();
        let high = self.phase_derivatives(self.high).gd_fs.abs();
        self.resolution_fs + 2.0 * low.max(high)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn a_pulse_with_a_missing_setting_names_it() {
        let mut pulse = gaussian(30.0, 800.0);
        assert_eq!(pulse_problem(&pulse), None);
        pulse.duration_fs = 0.0;
        assert_eq!(pulse_problem(&pulse), Some("duration"));
        pulse.center_wavelength_nm = f64::NAN;
        assert_eq!(pulse_problem(&pulse), Some("centerWavelength"));
        pulse.center_wavelength_nm = 800.0;
        pulse.shape = Shape::Table;
        assert_eq!(pulse_problem(&pulse), Some("table"));
    }

    #[test]
    fn a_gaussian_has_the_time_bandwidth_product_of_macleod_eq_11_8() {
        // tau * dw_fwhm = 4 ln 2 with the intensity FWHM of exp(-tau^2 dw^2 / (8 ln 2))^2.
        let model = SpectrumModel::new(&gaussian(25.0, 800.0), 1e-12).unwrap();
        let half_power = (0.5_f64).sqrt();
        let mut dw = 0.0;
        while model.amplitude(dw) > half_power {
            dw += 1e-5;
        }
        let fwhm = 2.0 * dw;
        assert!((25.0 * fwhm - 4.0 * LN_2).abs() < 1e-3);
        assert!((model.amplitude(0.0) - 1.0).abs() < 1e-15);
    }

    #[test]
    fn a_wrapped_phase_is_unwrapped_and_a_wide_one_is_left_alone() {
        let wrapped = [3.0, -3.0, -2.5, -2.0];
        let unwrapped = unwrapped_phase(&wrapped);
        assert!((unwrapped[1] - (-3.0 + TURN)).abs() < 1e-15);
        let wide = [0.0, 3.0, 7.0];
        assert_eq!(unwrapped_phase(&wide), wide.to_vec());
    }

    #[test]
    fn a_table_phase_that_is_a_gdd_and_a_tod_reads_back_as_them() {
        // Intensity of a Gaussian on a wavelength grid; phase = 40 dw^2/2 + 300 dw^3/6.
        let center = 800.0;
        let omega0 = carrier_omega(center);
        let mut wavelength_nm = Vec::new();
        let mut intensity = Vec::new();
        let mut phase = Vec::new();
        for i in 0..400 {
            let omega = omega0 + (i as f64 - 200.0) * 0.002;
            let dw = omega - omega0;
            wavelength_nm.push(wavelength_from_omega(omega));
            intensity.push((-dw * dw / (2.0 * 0.1 * 0.1)).exp());
            phase.push(20.0 * dw * dw + 50.0 * dw * dw * dw);
        }
        let pulse = Pulse {
            shape: Shape::Table,
            table: Some(Table {
                wavelength_nm,
                intensity,
                phase_rad: Some(phase),
            }),
            ..gaussian(0.0, center)
        };
        let model = SpectrumModel::new(&pulse, 1e-12).unwrap();
        let derivatives = model.phase_derivatives(0.03);
        assert!((derivatives.gdd_fs2 - (40.0 + 300.0 * 0.03)).abs() < 1e-6);
        assert!((derivatives.tod_fs3 - 300.0).abs() < 1e-5);
        assert!(model.phase(0.0).abs() < 1e-9);
    }
}
