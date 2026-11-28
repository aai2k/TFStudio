//! One witness chip's worth of the monitoring worksheet.
//!
//! A chip is its own short coating: it starts from bare glass and carries only the layers assigned
//! to it, so every figure here is computed on that sub-stack and never on the whole design.
//!
//! Turning points are carried forward along the chip. A layer thinner than the distance between
//! two turning points has none of its own, and is then read against the last one the chip
//! produced, which lies in an earlier layer: the monitoring rule of using the last two turning
//! points, which may fall in previous layers (FilmStar MONITOR, "Optical Monitoring with Design
//! Software").
//!
//! A chip is identified by its number, not by its position in the run, so layers assigned to it
//! out of sequence land on the same physical piece and continue the stack already on it. Each
//! layer arrives with the place it occupies on the run axis already worked out, because that is a
//! property of the run rather than of the chip.
//!
//! For one layer, with `S(d)` the signal while it grows and `d_cut` where it stops:
//!
//! - reference: the last turning point at or before the cut, else the level the chip started at;
//! - next: the first turning point after the cut, on the same layer continued past its stop;
//! - swing in: `|S(layer start) - S(reference)|`;
//! - swing out: `|S(cut) - S(reference)|`;
//! - amplitude: `|S(next) - S(reference)|`, the full swing available to the layer rather than the
//!   part of it the layer traverses;
//! - cutoff ratio: swing out over amplitude, where the stop sits between the two turning points
//!   that bracket it.

use crate::error::MonitorError;
use crate::signal::{
    Curve, Extremum, Situation, Strategy, System, auto_strategy, is_flat_curve, nearest_extremum,
    quarter_wave, sample_layer_curve, scan_extrema, signal_error_of, slope_at_cut,
    termination_error,
};
use serde_json::{Value, json};
use tf_materials::Material;

/// What the worksheet is asked for.
#[derive(Clone, Debug)]
pub struct Settings {
    /// A layer is flagged when its termination error exceeds this percentage of its thickness.
    pub max_termination_err_pct: f64,
    /// The monitor's signal error, as a percentage of the reading.
    pub signal_error_pct: f64,
    /// The monitor's photometric noise floor, in percent of full scale.
    pub abs_signal_error_pct: f64,
    /// Sample curves sparsely, for a wavelength search.
    pub coarse: bool,
    /// Keep each layer's curve in its row.
    pub with_curve: bool,
}

/// One deposited layer as the run lays it out.
#[derive(Clone, Debug)]
pub struct RunLayer {
    /// The step of the run, from 1.
    pub step: usize,
    /// Position in the design's front list.
    pub layer_index: usize,
    pub material: String,
    pub chip: usize,
    /// The thickness the part receives, nm.
    pub part_thickness: f64,
    /// The thickness the witness receives, nm.
    pub thickness: f64,
    /// Where the layer starts on the run axis: cumulative optical thickness in quarter waves at
    /// the design's reference wavelength.
    pub x_start: f64,
    pub x_per_nm: f64,
}

/// The curve of a layer on the run axis.
#[derive(Clone, Debug)]
pub struct RowCurve {
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub thickness: Vec<f64>,
}

/// One layer's line of the worksheet.
#[derive(Clone, Debug)]
pub struct Row {
    pub step: usize,
    pub layer_index: usize,
    pub chip: usize,
    pub on_chip: usize,
    pub material: String,
    pub lambda: f64,
    pub thickness: f64,
    pub part_thickness: f64,
    pub strategy: Strategy,
    pub initial_level: Option<f64>,
    pub signal_start: f64,
    pub signal: f64,
    pub turning_points: usize,
    pub reference_signal: f64,
    pub reference_from_chip_start: bool,
    pub reference_in_earlier_layer: bool,
    pub next_turning_signal: Option<f64>,
    pub swing_in: f64,
    pub swing_out: f64,
    pub amplitude: Option<f64>,
    pub cutoff_ratio: Option<f64>,
    pub slope: f64,
    pub termination_err_nm: Option<f64>,
    pub termination_err_pct: Option<f64>,
    pub poor: bool,
    /// The thickness the quartz monitor runs to.
    pub crystal_nm: f64,
    pub x_start: f64,
    pub x_cut: f64,
    pub x_end: f64,
    pub curve: Option<RowCurve>,
}

// A number for the window: an infinite thickness error is the string "Infinity", which the
// window writes as the infinity sign and which JSON could not carry as a number.
fn number(value: f64) -> Value {
    if value.is_infinite() {
        Value::from("Infinity")
    } else {
        json!(value)
    }
}

fn optional(value: Option<f64>) -> Value {
    value.map_or(Value::Null, number)
}

impl Row {
    /// The row as the window reads it.
    pub fn to_json(&self) -> Value {
        json!({
            "step": self.step,
            "layerIndex": self.layer_index,
            "chip": self.chip,
            "onChip": self.on_chip,
            "material": self.material,
            "lambda": self.lambda,
            "thickness": self.thickness,
            "partThickness": self.part_thickness,
            "strategy": self.strategy.name(),
            "initialLevel": optional(self.initial_level),
            "signalStart": self.signal_start,
            "signal": self.signal,
            "turningPoints": self.turning_points,
            "referenceSignal": self.reference_signal,
            "referenceFromChipStart": self.reference_from_chip_start,
            "referenceInEarlierLayer": self.reference_in_earlier_layer,
            "nextTurningSignal": optional(self.next_turning_signal),
            "swingIn": self.swing_in,
            "swingOut": self.swing_out,
            "amplitude": optional(self.amplitude),
            "cutoffRatio": optional(self.cutoff_ratio),
            "slope": self.slope,
            "terminationErrNm": optional(self.termination_err_nm),
            "terminationErrPct": optional(self.termination_err_pct),
            "poor": self.poor,
            "crystalNm": self.crystal_nm,
            "xStart": self.x_start,
            "xCut": self.x_cut,
            "xEnd": self.x_end,
            "curve": self.curve.as_ref().map(|c| json!({ "x": c.x, "y": c.y, "thickness": c.thickness })),
        })
    }
}

/// A turning point or the level the chip started at, which a layer's swings are measured from.
struct Reference {
    s: f64,
    from_chip_start: bool,
}

fn reference_point(
    in_layer: &[Extremum],
    chip_extrema: &[Extremum],
    chip_start_level: f64,
) -> Reference {
    if let Some(last) = in_layer.last() {
        return Reference {
            s: last.s,
            from_chip_start: false,
        };
    }
    if let Some(last) = chip_extrema.last() {
        return Reference {
            s: last.s,
            from_chip_start: false,
        };
    }
    Reference {
        s: chip_start_level,
        from_chip_start: true,
    }
}

/// The monitor's error on a reading, as the fractions of full scale the worksheet works in.
struct Noise {
    relative: f64,
    absolute: f64,
}

/// What the layers already on the chip have produced.
struct OnChip<'a> {
    /// The level the chip's signal started at, once its first layer is built.
    start_level: Option<f64>,
    /// The turning points of the earlier layers, on the run axis.
    extrema: &'a [Extremum],
}

struct Chip<'a> {
    wavelength_nm: f64,
    settings: &'a Settings,
    noise: Noise,
}

impl Chip<'_> {
    fn row(
        &self,
        layer: &RunLayer,
        on_chip: usize,
        situation: &Situation,
        d_qw_nm: f64,
        so_far: &OnChip,
        chip: usize,
    ) -> Result<(Row, Vec<Extremum>), MonitorError> {
        let d_cut = layer.thickness;
        let curve: Curve = sample_layer_curve(situation, d_cut, d_qw_nm, self.settings.coarse)?;
        let s_start = curve.s[0];
        let s_cut = if d_cut > 0.0 {
            situation.signal(d_cut)?
        } else {
            s_start
        };
        let signal_error = signal_error_of(self.noise.relative, self.noise.absolute, s_cut);
        // A layer whose whole swing is smaller than the monitor's own error cannot be seen to
        // move: no turning points, no slope, nothing to stop on. A layer of the chip's own index
        // is the extreme case; a layer deep in a saturated stopband is the common one.
        let flat = is_flat_curve(&curve.s, signal_error);
        let extrema = if flat {
            Vec::new()
        } else {
            scan_extrema(&curve)
        };
        // A quarter-wave layer is stopped on its own turning point, and the refined extremum
        // lands either side of the cut by up to a sample. Within one sample of the cut the
        // turning point is the cut's own.
        let at_cut = d_cut + curve.h;
        let in_layer: Vec<Extremum> = extrema.iter().filter(|e| e.d <= at_cut).copied().collect();
        let next = extrema.iter().find(|e| e.d > at_cut).copied();
        // The first layer on a chip is itself where the chip's signal starts.
        let reference = reference_point(
            &in_layer,
            so_far.extrema,
            so_far.start_level.unwrap_or(s_start),
        );
        let swing_out = (s_cut - reference.s).abs();
        let amplitude = next.map(|n| (n.s - reference.s).abs());
        let cutoff_ratio = amplitude.filter(|&a| a > 0.0).map(|a| swing_out / a);

        let strategy = if d_cut > 0.0 {
            auto_strategy(d_cut, situation.top, situation.wavelength_nm)
        } else {
            Strategy::Time
        };
        // A flat curve has no slope either; the arithmetic residue of a central difference
        // would otherwise become a finite, absurd thickness error.
        let slope = if flat {
            0.0
        } else {
            slope_at_cut(situation, d_cut)?
        };
        let err_nm = termination_error(
            strategy,
            signal_error,
            slope,
            nearest_extremum(&extrema, d_cut),
        );
        let err_pct = err_nm.filter(|_| d_cut > 0.0).map(|nm| nm / d_cut * 100.0);
        let poor = amplitude.is_none()
            || err_pct.is_some_and(|pct| pct > self.settings.max_termination_err_pct);

        let row = Row {
            step: layer.step,
            layer_index: layer.layer_index,
            chip,
            on_chip,
            material: layer.material.clone(),
            lambda: self.wavelength_nm,
            thickness: d_cut,
            part_thickness: layer.part_thickness,
            strategy,
            initial_level: (on_chip == 1).then_some(s_start),
            signal_start: s_start,
            signal: s_cut,
            turning_points: in_layer.len(),
            reference_signal: reference.s,
            reference_from_chip_start: reference.from_chip_start,
            reference_in_earlier_layer: in_layer.is_empty() && !so_far.extrema.is_empty(),
            next_turning_signal: next.map(|n| n.s),
            swing_in: (s_start - reference.s).abs(),
            swing_out,
            amplitude,
            cutoff_ratio,
            slope,
            termination_err_nm: err_nm,
            termination_err_pct: err_pct,
            poor,
            crystal_nm: layer.part_thickness,
            x_start: layer.x_start,
            x_cut: layer.x_start + d_cut * layer.x_per_nm,
            x_end: layer.x_start + curve.d_max * layer.x_per_nm,
            curve: self.settings.with_curve.then(|| RowCurve {
                x: curve
                    .d
                    .iter()
                    .map(|d| layer.x_start + d * layer.x_per_nm)
                    .collect(),
                y: curve.s.clone(),
                thickness: curve.d.clone(),
            }),
        };
        Ok((row, in_layer))
    }
}

/// The rows of one chip and the level it started at.
pub struct ChipRows {
    pub rows: Vec<Row>,
    pub initial_level: Option<f64>,
}

/// Worksheet rows for the layers on one chip, in deposition order, monitored at `wavelength_nm`.
/// `layers` have their thickness already scaled to the witness and their place on the run axis
/// already assigned; `resolve` gives a material by id.
///
/// Every layer's signal passes through the chip glass and the layers beneath it, so a material on
/// the chip with no index at the wavelength leaves the chip with no signal there:
/// [`MonitorError::NoIndex`] names it.
pub fn build_chip_rows(
    chip: usize,
    layers: &[RunLayer],
    wavelength_nm: f64,
    system: &System,
    resolve: &dyn Fn(&str) -> Result<Material, MonitorError>,
    settings: &Settings,
) -> Result<ChipRows, MonitorError> {
    if !system.glass.has_index_at(wavelength_nm) {
        return Err(MonitorError::NoIndex {
            material_id: system.glass_id.clone(),
            lambda_nm: wavelength_nm,
        });
    }
    let me = Chip {
        wavelength_nm,
        settings,
        noise: Noise {
            relative: settings.signal_error_pct / 100.0,
            absolute: settings.abs_signal_error_pct / 100.0,
        },
    };
    let mut deposited: Vec<(Material, f64)> = Vec::new();
    let mut chip_extrema: Vec<Extremum> = Vec::new();
    let mut rows = Vec::with_capacity(layers.len());
    let mut chip_start_level: Option<f64> = None;
    for (i, layer) in layers.iter().enumerate() {
        let top = resolve(&layer.material)?;
        // The layers already on the chip, outermost first as the signal model wants them.
        let below: Vec<(Material, f64)> = deposited.iter().rev().cloned().collect();
        let situation = Situation {
            system,
            wavelength_nm,
            top: &top,
            below: &below,
        };
        let d_qw = quarter_wave(&top, &layer.material, wavelength_nm)?;
        let on_chip = OnChip {
            start_level: chip_start_level,
            extrema: &chip_extrema,
        };
        let (row, in_layer) = me.row(layer, i + 1, &situation, d_qw, &on_chip, chip)?;
        if i == 0 {
            chip_start_level = Some(row.signal_start);
        }
        rows.push(row);
        for e in in_layer {
            chip_extrema.push(Extremum {
                d: layer.x_start + e.d * layer.x_per_nm,
                ..e
            });
        }
        deposited.push((top, layer.thickness));
    }
    Ok(ChipRows {
        rows,
        initial_level: chip_start_level,
    })
}
