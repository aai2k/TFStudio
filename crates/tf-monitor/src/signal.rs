//! The monitor signal of one growing layer, and what it costs to stop on it.
//!
//! Everything here works on one layer of one witness chip. The growing layer always leads the
//! stack: in a chamber it is the one facing the incident medium, and the layers already on the
//! chip lie beneath it. The chip is a plane-parallel plate in the chamber: the growing coating on
//! its front face, its bare back face returning light incoherently, both faces in the same
//! medium. A transmittance monitor reads through both surfaces, so the bare back face is part of
//! the signal (a bare n = 1.52 chip reads 91.8 %, not the 95.7 % of the coated surface alone).
//!
//! Termination error is the number the worksheet is built around. A monitor reading wrong by dS
//! stops the layer at the wrong thickness, by an amount that depends on the rule the layer is cut
//! with:
//!
//! - level: the signal is followed to a computed level, so the thickness error is the signal
//!   error divided by the slope there, `dd = dS / |dS/dd|`;
//! - turning: the reversal itself is detected, so the signal has to move dS away from the
//!   extremum before the turn is seen. Near an extremum `S ~ S_ext + S'' (d - d_ext)^2 / 2`, which
//!   gives `dd = sqrt(2 dS / |S''|)`.
//!
//! Macleod, Thin-Film Optical Filters 5th ed., chapter 13, Optical Monitoring Techniques.

use crate::error::MonitorError;
use num_complex::Complex64;
use tf_materials::Material;
use tf_optics::{ChipReading, chip_signal};

/// What the monitor measures.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Quantity {
    T,
    R,
    A,
}

impl Quantity {
    pub fn from_name(name: &str) -> Quantity {
        match name {
            "R" => Quantity::R,
            "A" => Quantity::A,
            _ => Quantity::T,
        }
    }
}

/// The polarization the monitor reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Polarization {
    S,
    P,
    Average,
}

impl Polarization {
    pub fn from_name(name: &str) -> Polarization {
        match name {
            "s" => Polarization::S,
            "p" => Polarization::P,
            _ => Polarization::Average,
        }
    }
}

/// The fixed optical system a chip is read in.
#[derive(Clone, Debug)]
pub struct System {
    pub angle_deg: f64,
    pub polarization: Polarization,
    pub quantity: Quantity,
    /// The medium the chip hangs in.
    pub ambient: Material,
    /// The chip's glass, and the id its absence of an index is reported by.
    pub glass: Material,
    pub glass_id: String,
    pub glass_thickness_mm: f64,
}

/// One growing layer on a chip at the monitor wavelength.
#[derive(Clone, Debug)]
pub struct Situation<'a> {
    pub system: &'a System,
    pub wavelength_nm: f64,
    /// The material of the growing layer.
    pub top: &'a Material,
    /// The layers already on the chip, nearest the growing layer first, as `(material, nm)`.
    pub below: &'a [(Material, f64)],
}

impl Situation<'_> {
    /// The monitor signal with the growing layer at thickness `d_nm`.
    pub fn signal(&self, d_nm: f64) -> Result<f64, MonitorError> {
        let lam = self.wavelength_nm;
        let mut layers: Vec<(Complex64, f64)> = Vec::with_capacity(self.below.len() + 1);
        layers.push((self.top.nk(lam).complex(), d_nm));
        layers.extend(
            self.below
                .iter()
                .map(|(material, d)| (material.nk(lam).complex(), *d)),
        );
        let system = self.system;
        let reading = chip_signal(
            lam,
            system.angle_deg,
            system.ambient.nk(lam).complex(),
            system.glass.nk(lam).complex(),
            system.glass_thickness_mm,
            &layers,
        )?;
        let pick = |r: &ChipReading| match system.quantity {
            Quantity::T => r.transmittance,
            Quantity::R => r.reflectance,
            Quantity::A => r.absorptance,
        };
        Ok(match system.polarization {
            Polarization::S => pick(&reading.s),
            Polarization::P => pick(&reading.p),
            Polarization::Average => (pick(&reading.s) + pick(&reading.p)) / 2.0,
        })
    }
}

/// A layer's signal sampled on an even grid of thicknesses from 0.
#[derive(Clone, Debug)]
pub struct Curve {
    pub d: Vec<f64>,
    pub s: Vec<f64>,
    pub h: f64,
    pub d_max: f64,
}

// Enough of the layer's continuation to bracket the next turning point. Turning points of a
// lossless layer fall one quarter wave apart; the margin covers the shift absorption and oblique
// incidence add.
const CONTINUATION_QW: f64 = 1.35;
const FINE: (f64, usize) = (50.0, 800);
const COARSE: (f64, usize) = (16.0, 200);

/// The layer's signal from bare chip to well past its cut, so the turning point after the cut is
/// on the curve. `d_cut_nm` is where the layer is stopped, `d_qw_nm` a quarter wave in the layer
/// at the monitor wavelength; `coarse` samples sparsely, for a wavelength search.
pub fn sample_layer_curve(
    situation: &Situation,
    d_cut_nm: f64,
    d_qw_nm: f64,
    coarse: bool,
) -> Result<Curve, MonitorError> {
    sample_curve(d_cut_nm, d_qw_nm, coarse, |d| situation.signal(d))
}

pub(crate) fn sample_curve(
    d_cut_nm: f64,
    d_qw_nm: f64,
    coarse: bool,
    sample: impl FnMut(f64) -> Result<f64, MonitorError>,
) -> Result<Curve, MonitorError> {
    let d_max = d_cut_nm + CONTINUATION_QW * d_qw_nm;
    let (per_qw, most) = if coarse { COARSE } else { FINE };
    let count = most.min(24.max(((d_max / d_qw_nm) * per_qw).ceil() as usize + 1));
    let h = d_max / (count - 1) as f64;
    let d: Vec<f64> = (0..count).map(|k| k as f64 * h).collect();
    let s = d
        .iter()
        .copied()
        .map(sample)
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Curve { d, s, h, d_max })
}

// A curve whose whole range sits below this is flat: the growing layer leaves no trace on the
// monitor. Double-precision ripple on a flat transmittance is around 1e-16, while two materials
// whose indices differ by a millionth already swing it by about 1e-7, so nothing physical lands
// in between.
const FLAT_SIGNAL: f64 = 1e-9;

/// Whether the layer leaves no usable trace on the monitor: its whole swing sits below `floor`,
/// or below the arithmetic floor when `floor` is smaller. With no floor this is what a film of
/// the chip's own index does on a bare chip. The worksheet passes the monitor's own signal error,
/// so a layer deep in a saturated stopband, which still moves the reading by a millionth, is
/// treated the same way: the monitor could not see it move.
pub fn is_flat_curve(s: &[f64], floor: f64) -> bool {
    let (mut low, mut high) = (f64::INFINITY, f64::NEG_INFINITY);
    for &value in s {
        if value < low {
            low = value;
        }
        if value > high {
            high = value;
        }
    }
    high - low < FLAT_SIGNAL.max(floor)
}

/// A turning point of a signal curve, refined off the sampling grid.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Extremum {
    /// Position: the thickness on the layer's own curve, or the run axis once carried onto it.
    pub d: f64,
    pub s: f64,
    pub is_max: bool,
    /// The second derivative of the signal in the thickness there.
    pub curvature: f64,
}

/// Local extrema of a sampled curve, each refined to the vertex of the parabola through the
/// sample and its two neighbours.
pub fn scan_extrema(curve: &Curve) -> Vec<Extremum> {
    let mut out = Vec::new();
    for k in 1..curve.s.len().saturating_sub(1) {
        let (a, b, c) = (curve.s[k - 1], curve.s[k], curve.s[k + 1]);
        let is_max = b >= a && b >= c && (b > a || b > c);
        let is_min = b <= a && b <= c && (b < a || b < c);
        if is_max || is_min {
            let curve2 = a - 2.0 * b + c;
            let slope1 = (c - a) / 2.0;
            let shift = if curve2 != 0.0 { -slope1 / curve2 } else { 0.0 };
            out.push(Extremum {
                d: curve.d[k] + shift * curve.h,
                s: b + slope1 * shift + 0.5 * curve2 * shift * shift,
                is_max,
                curvature: curve2 / (curve.h * curve.h),
            });
        }
    }
    out
}

/// The monitor's own error on a reading: its relative error times the reading plus the
/// photometric floor, both as fractions of full scale. The floor is what makes a saturated
/// stopband wavelength score as unusable instead of as noiseless.
pub fn signal_error_of(relative: f64, absolute: f64, reading: f64) -> f64 {
    relative * reading.abs() + absolute
}

/// dS/dd at the cut, by central difference on the exact signal.
pub fn slope_at_cut(situation: &Situation, d_cut_nm: f64) -> Result<f64, MonitorError> {
    if d_cut_nm <= 0.0 || d_cut_nm.is_nan() {
        return Ok(0.0);
    }
    let eps = 0.02_f64.max(0.002 * d_cut_nm);
    Ok(
        (situation.signal(d_cut_nm + eps)? - situation.signal((d_cut_nm - eps).max(0.0))?)
            / (2.0 * eps),
    )
}

/// The extremum a turning-point cut is made on: the one nearest the cut.
pub fn nearest_extremum(extrema: &[Extremum], d: f64) -> Option<Extremum> {
    let mut best: Option<Extremum> = None;
    for e in extrema {
        if best.is_none_or(|b| (e.d - d).abs() < (b.d - d).abs()) {
            best = Some(*e);
        }
    }
    best
}

/// How a layer is stopped.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Strategy {
    Time,
    Turning,
    Level,
}

impl Strategy {
    pub fn name(self) -> &'static str {
        match self {
            Strategy::Time => "time",
            Strategy::Turning => "turning",
            Strategy::Level => "level",
        }
    }
}

/// The thickness error left by a monitor reading wrong by `signal_error`, in nm: none for a layer
/// cut on time, which has no optical feedback and no optical error to report.
pub fn termination_error(
    strategy: Strategy,
    signal_error: f64,
    slope: f64,
    cut_extremum: Option<Extremum>,
) -> Option<f64> {
    match strategy {
        Strategy::Time => None,
        Strategy::Turning => {
            let curvature = cut_extremum.map_or(0.0, |e| e.curvature.abs());
            Some(if curvature > 0.0 {
                (2.0 * signal_error / curvature).sqrt()
            } else {
                f64::INFINITY
            })
        }
        Strategy::Level => {
            let steepness = slope.abs();
            Some(if steepness > 0.0 {
                signal_error / steepness
            } else {
                f64::INFINITY
            })
        }
    }
}

/// A quarter wave in `material` at `lambda_nm`, nm.
pub fn quarter_wave(
    material: &Material,
    material_id: &str,
    lambda_nm: f64,
) -> Result<f64, MonitorError> {
    let n = material
        .index_at(lambda_nm)
        .map_err(|_| MonitorError::NoIndex {
            material_id: material_id.to_string(),
            lambda_nm,
        })?;
    Ok(lambda_nm / (4.0 * n))
}

/// How a layer is stopped, from its quarter-wave count: on a turning point when its thickness is
/// within 6 % of a whole number of quarter waves at the monitor wavelength, on a level otherwise.
/// A layer of no thickness, or of a material with no index there, is cut on time.
pub fn auto_strategy(thickness_nm: f64, material: &Material, lambda_nm: f64) -> Strategy {
    let thickness = thickness_nm.max(0.0);
    if thickness <= 0.0 || !material.has_index_at(lambda_nm) {
        return Strategy::Time;
    }
    let ratio = thickness / (lambda_nm / (4.0 * material.nk(lambda_nm).n));
    let nearest = ratio.round();
    if nearest >= 1.0 && (ratio - nearest).abs() < 0.06 {
        Strategy::Turning
    } else {
        Strategy::Level
    }
}
