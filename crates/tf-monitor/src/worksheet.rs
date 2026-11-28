//! Optical monitoring worksheet: can this design be terminated on a monitor?
//!
//! The monitoring simulator answers "what would one run look like". The worksheet answers the
//! question that comes before it: for every layer of the run, how much signal is available to stop
//! on, where the stop sits between the two turning points that bracket it, and how far the
//! thickness moves when the monitor signal is wrong by its own error.
//!
//! A run is monitored on witness chips, not on the growing part. Each chip carries only the layers
//! assigned to it, so a chip is its own short coating starting from bare glass. Layers per chip is
//! the lever the designer pulls: too many, and the later layers on that chip sit on a signal with
//! no swing left. Two to four is the usual range.
//!
//! A chip is identified by its number. Layers carrying the same number are on the same physical
//! piece even when they are not deposited one after another, which is what a multi-position
//! witness holder allows: the chip comes back in with what is already on it. The run axis is
//! worked out first, over the whole deposition sequence, so the chips are free of it.
//!
//! Every layer on a chip is monitored at one wavelength, taken from the first layer assigned to
//! that chip. A layer too thin to show a turning point of its own has to borrow the one before it,
//! and that only exists on the same curve.
//!
//! Macleod, Thin-Film Optical Filters 5th ed., chapter 13, Optical Monitoring Techniques;
//! A. V. Tikhonravov, M. K. Trubetskov and T. V. Amotchkina, Appl. Opt. 45, 7863 (2006), on
//! choosing a monochromatic monitoring strategy.

use crate::chip::{ChipRows, Row, RunLayer, Settings, build_chip_rows};
use crate::error::MonitorError;
use crate::signal::{Polarization, Quantity, System};
use serde_json::{Map, Value, json};
use tf_design::Design;
use tf_materials::Material;

/// The medium the witness chip is monitored in. A design can be embedded in glass, and its
/// incident medium is then a glass; the chip hangs in the chamber all the same, so the in-chamber
/// monitor signal is read with air above the growing coating whatever medium the finished part
/// sits in.
const CHAMBER_MEDIUM: &str = "Air";

/// What the worksheet and the wavelength search are asked for.
#[derive(Clone, Debug)]
pub struct Options {
    /// What the monitor measures.
    pub quantity: Quantity,
    /// The angle of incidence on the chip, degrees.
    pub angle_deg: f64,
    pub polarization: Polarization,
    /// The witness chip's glass; the design substrate when none.
    pub chip_material: Option<String>,
    /// Witness thickness over part thickness.
    pub witness_ratio: f64,
    /// Chip size used when `chip_by_step` is not given.
    pub layers_per_chip: usize,
    /// The chip number of each deposition step, overriding the size.
    pub chip_by_step: Option<Vec<usize>>,
    /// The monitor wavelength of each deposition step; a chip is monitored at the wavelength of
    /// its first layer.
    pub lambda_by_step: Option<Vec<f64>>,
    pub signal_error_pct: f64,
    pub abs_signal_error_pct: f64,
    pub max_termination_err_pct: f64,
    pub coarse: bool,
    pub with_curve: bool,
    /// The band the wavelength search scans, nm; 0.7 and 1.3 times the reference wavelength when
    /// none.
    pub band_nm: Option<(f64, f64)>,
    /// Wavelengths the search tries in its band.
    pub band_steps: usize,
}

impl Default for Options {
    fn default() -> Options {
        Options {
            quantity: Quantity::T,
            angle_deg: 0.0,
            polarization: Polarization::Average,
            chip_material: None,
            witness_ratio: 1.0,
            layers_per_chip: 3,
            chip_by_step: None,
            lambda_by_step: None,
            signal_error_pct: 0.3,
            abs_signal_error_pct: 0.1,
            max_termination_err_pct: 1.0,
            coarse: false,
            with_curve: true,
            band_nm: None,
            band_steps: 25,
        }
    }
}

impl Options {
    /// The options a window sends: `char`, `theta`, `pol`, `chipMaterial`, `witnessRatio`,
    /// `layersPerChip`, `chipByStep`, `lambdaByStep`, `signalErrorPct`, `absSignalErrorPct`,
    /// `maxTerminationErrPct`, `coarse`, `withCurve`, `lamA`, `lamB`, `lamSteps`. A field that is
    /// missing or null keeps its default.
    pub fn from_json(value: &Value) -> Options {
        let default = Options::default();
        let number =
            |key: &str, fallback: f64| value.get(key).and_then(Value::as_f64).unwrap_or(fallback);
        let flag =
            |key: &str, fallback: bool| value.get(key).and_then(Value::as_bool).unwrap_or(fallback);
        let text = |key: &str| value.get(key).and_then(Value::as_str);
        let list = |key: &str| value.get(key).and_then(Value::as_array);
        let band = match (
            value.get("lamA").and_then(Value::as_f64),
            value.get("lamB").and_then(Value::as_f64),
        ) {
            (Some(a), Some(b)) => Some((a, b)),
            _ => None,
        };
        Options {
            quantity: text("char").map_or(default.quantity, Quantity::from_name),
            angle_deg: number("theta", default.angle_deg),
            polarization: text("pol").map_or(default.polarization, Polarization::from_name),
            chip_material: text("chipMaterial").map(str::to_string),
            witness_ratio: number("witnessRatio", default.witness_ratio),
            layers_per_chip: number("layersPerChip", default.layers_per_chip as f64).max(0.0)
                as usize,
            chip_by_step: list("chipByStep").map(|items| {
                items
                    .iter()
                    .map(|v| v.as_f64().unwrap_or(1.0).max(0.0) as usize)
                    .collect()
            }),
            lambda_by_step: list("lambdaByStep").map(|items| {
                items
                    .iter()
                    .map(|v| v.as_f64().unwrap_or(f64::NAN))
                    .collect()
            }),
            signal_error_pct: number("signalErrorPct", default.signal_error_pct),
            abs_signal_error_pct: number("absSignalErrorPct", default.abs_signal_error_pct),
            max_termination_err_pct: number(
                "maxTerminationErrPct",
                default.max_termination_err_pct,
            ),
            coarse: flag("coarse", default.coarse),
            with_curve: flag("withCurve", default.with_curve),
            band_nm: band,
            band_steps: number("lamSteps", default.band_steps as f64).max(0.0) as usize,
        }
    }

    fn settings(&self) -> Settings {
        Settings {
            max_termination_err_pct: self.max_termination_err_pct,
            signal_error_pct: self.signal_error_pct,
            abs_signal_error_pct: self.abs_signal_error_pct,
            coarse: self.coarse,
            with_curve: self.with_curve,
        }
    }
}

/// The chip number (from 1) of every deposition step, `per_chip` layers to a chip.
pub fn assign_chips(step_count: usize, per_chip: usize) -> Vec<usize> {
    let size = per_chip.max(1);
    (0..step_count).map(|step| step / size + 1).collect()
}

/// The chips of a run in the order they first enter it, each with the deposition steps (from 0)
/// assigned to it. Layers carrying the same chip number are on the same physical piece even when
/// they are not deposited one after another.
pub fn chips_in_run_order(chip_by_step: &[usize]) -> Vec<(usize, Vec<usize>)> {
    let mut chips: Vec<(usize, Vec<usize>)> = Vec::new();
    for (step, &chip) in chip_by_step.iter().enumerate() {
        match chips.iter_mut().find(|(known, _)| *known == chip) {
            Some((_, steps)) => steps.push(step),
            None => chips.push((chip, vec![step])),
        }
    }
    chips
}

fn resolve_chip_by_step(options: &Options, step_count: usize) -> Vec<usize> {
    match &options.chip_by_step {
        Some(plan) if plan.len() == step_count => plan.clone(),
        _ => assign_chips(step_count, options.layers_per_chip),
    }
}

struct Run<'a> {
    design: &'a Design,
    reference_nm: f64,
    system: System,
    layers: Vec<RunLayer>,
    x_end: f64,
}

fn resolver(design: &Design) -> impl Fn(&str) -> Result<Material, MonitorError> + '_ {
    move |id| Ok(design.material(id)?.into_owned())
}

// The index of `material` at `lambda_nm`, the reason named after `id` when it has none.
fn index_at(material: &Material, id: &str, lambda_nm: f64) -> Result<f64, MonitorError> {
    material
        .index_at(lambda_nm)
        .map_err(|_| MonitorError::NoIndex {
            material_id: id.to_string(),
            lambda_nm,
        })
}

fn run_layout<'a>(design: &'a Design, options: &Options) -> Result<Run<'a>, MonitorError> {
    let resolve = resolver(design);
    let reference_nm = design.reference_wavelength_nm();
    let glass_id = options
        .chip_material
        .clone()
        .unwrap_or_else(|| design.substrate.material.clone());
    let system = System {
        angle_deg: options.angle_deg,
        polarization: options.polarization,
        quantity: options.quantity,
        ambient: resolve(CHAMBER_MEDIUM)?,
        glass: resolve(&glass_id)?,
        glass_id,
        glass_thickness_mm: design.substrate_thickness_mm(),
    };
    let front = &design.front_layers;
    let chip_by_step = resolve_chip_by_step(options, front.len());
    let mut layers = Vec::with_capacity(front.len());
    let mut x = 0.0;
    // The layers are deposited from the last of the list to the first.
    for (step, layer_index) in (0..front.len()).rev().enumerate() {
        let layer = &front[layer_index];
        let id = layer.material.as_deref().unwrap_or("");
        let part_thickness = layer.thickness_nm().max(0.0);
        let thickness = part_thickness * options.witness_ratio;
        let n_ref = index_at(&resolve(id)?, id, reference_nm)?;
        let x_per_nm = 4.0 * n_ref / reference_nm;
        layers.push(RunLayer {
            step: step + 1,
            layer_index,
            material: id.to_string(),
            chip: chip_by_step.get(step).copied().unwrap_or(1),
            part_thickness,
            thickness,
            x_start: x,
            x_per_nm,
        });
        x += thickness * x_per_nm;
    }
    Ok(Run {
        design,
        reference_nm,
        system,
        layers,
        x_end: x,
    })
}

// The layers grouped onto the physical chip they are monitored on.
fn chip_groups(layers: &[RunLayer]) -> Vec<(usize, Vec<RunLayer>)> {
    chips_in_run_order(&layers.iter().map(|l| l.chip).collect::<Vec<_>>())
        .into_iter()
        .map(|(chip, steps)| (chip, steps.into_iter().map(|s| layers[s].clone()).collect()))
        .collect()
}

/// One chip of the run: where it is monitored and how the signal starts on it.
#[derive(Clone, Debug)]
pub struct ChipSummary {
    pub chip: usize,
    pub lambda: f64,
    pub initial_level: Option<f64>,
    pub steps: Vec<usize>,
}

/// The worksheet of a design.
#[derive(Clone, Debug)]
pub struct Worksheet {
    /// A row per deposition step, in order.
    pub rows: Vec<Row>,
    pub chips: Vec<ChipSummary>,
    /// The end of the run axis.
    pub x_end: f64,
}

impl Worksheet {
    /// The worksheet as the window reads it.
    pub fn to_json(&self) -> Value {
        json!({
            "rows": self.rows.iter().map(Row::to_json).collect::<Vec<_>>(),
            "chips": self.chips.iter().map(|c| json!({
                "chip": c.chip, "lambda": c.lambda, "initialLevel": c.initial_level, "steps": c.steps,
            })).collect::<Vec<_>>(),
            "xEnd": self.x_end,
        })
    }
}

/// The worksheet for a design: only its `front_layers` are deposited, the last of the list first.
///
/// # Errors
/// [`MonitorError::NoIndex`] when a deposited material has no index at the reference wavelength,
/// which the run axis is counted in, or a material on a chip has none at that chip's wavelength.
pub fn build_monitor_worksheet(
    design: &Design,
    options: &Options,
) -> Result<Worksheet, MonitorError> {
    if design.front_layers.is_empty() {
        return Ok(Worksheet {
            rows: Vec::new(),
            chips: Vec::new(),
            x_end: 0.0,
        });
    }
    let run = run_layout(design, options)?;
    let resolve = resolver(run.design);
    let settings = options.settings();
    let mut rows = Vec::new();
    let mut chips = Vec::new();
    for (chip, group) in chip_groups(&run.layers) {
        let first_step = group[0].step;
        let wavelength = options
            .lambda_by_step
            .as_ref()
            .and_then(|plan| plan.get(first_step - 1).copied())
            .filter(|l| *l != 0.0 && !l.is_nan())
            .unwrap_or(run.reference_nm);
        let ChipRows {
            rows: built,
            initial_level,
        } = build_chip_rows(chip, &group, wavelength, &run.system, &resolve, &settings)?;
        rows.extend(built);
        chips.push(ChipSummary {
            chip,
            lambda: wavelength,
            initial_level,
            steps: group.iter().map(|l| l.step).collect(),
        });
    }
    rows.sort_by_key(|row| row.step);
    Ok(Worksheet {
        rows,
        chips,
        x_end: run.x_end,
    })
}

// How badly a wavelength serves the chip: the worst of the layers the choice can do anything
// for. A layer cut on time has no optical error to report. A layer with no signal at any
// candidate, one of the chip's own index, is going to the crystal whichever wavelength is
// picked, so it takes no part either. A layer dead at this wavelength and alive at another does
// take part, and this wavelength loses, as does a wavelength the chip cannot be monitored at.
fn wavelength_score(errors: &Option<Vec<Option<f64>>>, in_play: &[bool]) -> f64 {
    let Some(errors) = errors else {
        return f64::INFINITY;
    };
    errors
        .iter()
        .enumerate()
        .fold(0.0, |worst: f64, (i, error)| {
            if in_play[i] {
                worst.max(error.unwrap_or(0.0))
            } else {
                worst
            }
        })
}

// The wavelength whose worst served layer on this chip terminates most precisely. The design's own
// reference wavelength is the incumbent, so a chip whose layers all score the same keeps it
// rather than drifting to the edge of the band.
fn best_wavelength_for_chip(
    chip: usize,
    group: &[RunLayer],
    run: &Run,
    band: (f64, f64, usize),
    settings: &Settings,
) -> Result<f64, MonitorError> {
    let resolve = resolver(run.design);
    let (low, high, steps) = band;
    let mut lams = vec![run.reference_nm];
    for g in 0..steps {
        lams.push(low + (g as f64 * (high - low)) / (steps - 1) as f64);
    }
    // The termination error of every layer at each candidate wavelength: none for a wavelength
    // where a material on the chip has no index, which the chip cannot be monitored at.
    let table: Vec<Option<Vec<Option<f64>>>> = lams
        .iter()
        .map(
            |&lam| match build_chip_rows(chip, group, lam, &run.system, &resolve, settings) {
                Ok(built) => Ok(Some(
                    built.rows.iter().map(|r| r.termination_err_pct).collect(),
                )),
                Err(MonitorError::NoIndex { .. }) => Ok(None),
                Err(other) => Err(other),
            },
        )
        .collect::<Result<_, _>>()?;
    let in_play: Vec<bool> = (0..group.len())
        .map(|i| {
            table
                .iter()
                .any(|errs| errs.as_ref().and_then(|e| e[i]).is_some_and(f64::is_finite))
        })
        .collect();
    let mut best_lam = lams[0];
    let mut best_score = wavelength_score(&table[0], &in_play);
    for k in 1..lams.len() {
        let score = wavelength_score(&table[k], &in_play);
        if score < best_score {
            best_score = score;
            best_lam = lams[k];
        }
    }
    Ok(best_lam.round())
}

/// One monitoring wavelength per chip, as the monitor wavelength of every deposition step.
///
/// All layers on a chip are monitored at the same wavelength, because a layer too thin to show a
/// turning point of its own has to borrow the one before it, and that only exists on the same
/// curve.
pub fn auto_chip_lambdas(design: &Design, options: &Options) -> Result<Vec<f64>, MonitorError> {
    let front = design.front_layers.len();
    if front == 0 {
        return Ok(Vec::new());
    }
    let search = Options {
        coarse: true,
        with_curve: false,
        ..options.clone()
    };
    let run = run_layout(design, &search)?;
    let reference = run.reference_nm;
    let (low, high) = search.band_nm.unwrap_or((reference * 0.7, reference * 1.3));
    let band = (low, high, search.band_steps.max(2));
    let settings = search.settings();
    let mut out = vec![reference; front];
    for (chip, group) in chip_groups(&run.layers) {
        let lam = best_wavelength_for_chip(chip, &group, &run, band, &settings)?;
        for layer in &group {
            out[layer.step - 1] = lam;
        }
    }
    Ok(out)
}

/// The worksheet or the search as an answer for the window: a missing index is an `error` the
/// window words, beside empty rows.
pub fn answer(result: Result<Value, MonitorError>) -> Result<Value, MonitorError> {
    match result {
        Err(error @ MonitorError::NoIndex { .. }) => {
            let MonitorError::NoIndex {
                material_id,
                lambda_nm,
            } = &error
            else {
                unreachable!()
            };
            let mut out = Map::new();
            out.insert("rows".into(), json!([]));
            out.insert("chips".into(), json!([]));
            out.insert("xEnd".into(), json!(0));
            out.insert(
                "error".into(),
                json!({
                    "code": "MATERIAL_HAS_NO_INDEX",
                    "materialId": material_id,
                    "lambdaNm": lambda_nm,
                    "message": error.to_string(),
                }),
            );
            Ok(Value::Object(out))
        }
        other => other,
    }
}
