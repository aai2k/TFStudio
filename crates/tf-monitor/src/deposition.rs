//! The spectra a deposition passes through, for the Process Exporter: the part, or each witness
//! chip, read in the chamber (air on both sides of it) as its coating grows layer by layer.
//!
//! A step is the state after layers 1 to k of the active coating are deposited at full thickness,
//! with the opposite surface fixed (bare or fully coated) for the whole run. On witness chips each
//! chip is its own short run on bare chip glass, grown like a front coating whichever side of the
//! part the run deposits, with a bare back face.
//!
//! Layers are numbered in the order the chamber deposits them: layer 1 is the first, the one
//! touching the substrate, and layer N the outermost. A design stores its front layers outermost
//! first and its back layers substrate side first, so deposition layer `i` of an N-layer front is
//! `front_layers[N - i]` and of a back is `back_layers[i - 1]`.

use crate::error::MonitorError;
use crate::signal::{Polarization, Quantity};
use crate::worksheet::chips_in_run_order;
use serde_json::{Value, json};
use tf_design::{Design, Layer};
use tf_optics::{EvalMode, spectrum, wavelength_grid};

/// The medium a part or chip is read in.
const CHAMBER_MEDIUM: &str = "Air";

/// Which coating of the part is deposited.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Front,
    Back,
}

/// A witness-chip run.
#[derive(Clone, Debug)]
pub struct ChipPlan {
    /// The chip number of each deposition step of the active side, empty layers included.
    pub chip_by_step: Vec<usize>,
    /// The chip glass; the design's substrate when none.
    pub glass: Option<String>,
    /// Witness thickness over part thickness.
    pub witness_ratio: f64,
}

/// What a run is read with.
#[derive(Clone, Debug)]
pub struct Setup {
    pub side: Side,
    /// Whether the opposite surface carries its coating for the whole run.
    pub other_side_coated: bool,
    pub quantity: Quantity,
    pub polarization: Polarization,
    pub angle_deg: f64,
    pub lambda_start_nm: f64,
    pub lambda_end_nm: f64,
    pub lambda_step_nm: f64,
    pub chips: Option<ChipPlan>,
}

impl Setup {
    /// The setup a window sends: `activeSide`, `secondSurface`, `quantity`, `aoi`,
    /// `polarization`, `lambdaStart`, `lambdaEnd`, `lambdaStep` and `chips`
    /// (`{ chipByStep, chipMaterial, witnessRatio }` or null).
    pub fn from_json(value: &Value) -> Setup {
        let number =
            |key: &str, fallback: f64| value.get(key).and_then(Value::as_f64).unwrap_or(fallback);
        let text = |key: &str| value.get(key).and_then(Value::as_str);
        let chips = value
            .get("chips")
            .filter(|c| c.is_object())
            .map(|c| ChipPlan {
                chip_by_step: c
                    .get("chipByStep")
                    .and_then(Value::as_array)
                    .map(|list| {
                        list.iter()
                            .map(|v| v.as_f64().unwrap_or(1.0).max(0.0) as usize)
                            .collect()
                    })
                    .unwrap_or_default(),
                glass: c
                    .get("chipMaterial")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                witness_ratio: c
                    .get("witnessRatio")
                    .and_then(Value::as_f64)
                    .filter(|r| *r != 0.0)
                    .unwrap_or(1.0),
            });
        Setup {
            side: if text("activeSide") == Some("back") {
                Side::Back
            } else {
                Side::Front
            },
            other_side_coated: text("secondSurface") == Some("coated"),
            quantity: if text("quantity") == Some("R") {
                Quantity::R
            } else {
                Quantity::T
            },
            polarization: text("polarization")
                .map_or(Polarization::Average, Polarization::from_name),
            angle_deg: number("aoi", 0.0),
            lambda_start_nm: number("lambdaStart", 400.0),
            lambda_end_nm: number("lambdaEnd", 1100.0),
            lambda_step_nm: number("lambdaStep", 0.5),
            chips,
        }
    }
}

/// One layer of the active side as the run deposits it.
#[derive(Clone, Debug)]
pub struct DepositedLayer {
    /// Position among the layers of the side in deposition order, from 0, empty layers counted.
    pub step: usize,
    pub material: String,
    /// The thickness the part has, nm.
    pub part_thickness: f64,
    /// The thickness the piece being read receives: the part's, or the witness's.
    pub thickness: f64,
    /// The chip it is on, for a witness-chip run.
    pub chip: Option<usize>,
}

/// The run: the active side's layers in deposition order with the empty ones dropped, and the
/// other side's, all of it as the part has it.
#[derive(Clone, Debug)]
pub struct Run {
    pub active: Vec<DepositedLayer>,
    pub other: Vec<DepositedLayer>,
    /// The chips in the order they enter the run, with the indices into `active` each holds.
    pub chips: Option<Vec<(usize, Vec<usize>)>>,
    /// The material of the glass the piece is read on.
    pub glass: String,
}

pub(super) fn layers_in_order(design: &Design, side: Side) -> Vec<&Layer> {
    match side {
        Side::Front => design.front_layers.iter().rev().collect(),
        Side::Back => design.back_layers.iter().collect(),
    }
}

/// The run of `setup` on `design`: the layers of the active side in deposition order, those of
/// the empty ones dropped but their steps kept, so a chip plan indexed by step still applies.
pub fn deposition_run(design: &Design, setup: &Setup) -> Run {
    let ratio = setup.chips.as_ref().map_or(1.0, |c| c.witness_ratio);
    let take = |layers: Vec<&Layer>, chips: Option<&ChipPlan>, ratio: f64| -> Vec<DepositedLayer> {
        layers
            .into_iter()
            .enumerate()
            .filter(|(_, layer)| layer.thickness_nm() > 0.0)
            .map(|(step, layer)| DepositedLayer {
                step,
                material: layer.material.clone().unwrap_or_default(),
                part_thickness: layer.thickness_nm(),
                thickness: layer.thickness_nm() * ratio,
                chip: chips.map(|c| c.chip_by_step.get(step).copied().unwrap_or(1)),
            })
            .collect()
    };
    let other_side = if setup.side == Side::Front {
        Side::Back
    } else {
        Side::Front
    };
    let active = take(
        layers_in_order(design, setup.side),
        setup.chips.as_ref(),
        ratio,
    );
    let other = take(layers_in_order(design, other_side), None, 1.0);
    let chips = setup.chips.as_ref().map(|_| {
        chips_in_run_order(
            &active
                .iter()
                .map(|l| l.chip.unwrap_or(1))
                .collect::<Vec<_>>(),
        )
    });
    let glass = setup
        .chips
        .as_ref()
        .and_then(|c| c.glass.clone())
        .unwrap_or_else(|| design.substrate.material.clone());
    Run {
        active,
        other,
        chips,
        glass,
    }
}

// A layer of `material` and `thickness_nm`.
fn layer(material: &str, thickness_nm: f64) -> Layer {
    Layer::new(material, thickness_nm)
}

// The part or chip as the chamber reads it: the design with the given coatings (storage order),
// air on both sides, the run's glass as the substrate, evaluated as a whole part.
fn chamber_design(base: &Design, run: &Run, front: Vec<Layer>, back: Vec<Layer>) -> Design {
    let mut design = base.clone();
    design.incident_medium = Some(CHAMBER_MEDIUM.to_string());
    design.exit_medium = Some(CHAMBER_MEDIUM.to_string());
    design.substrate.material = run.glass.clone();
    design.substrate.thickness_mm = Some(
        base.substrate
            .thickness_mm
            .filter(|t| *t != 0.0)
            .unwrap_or(1.0),
    );
    design.surface_mode = Some("both_independent".to_string());
    design.front_layers = front;
    design.back_layers = back;
    design
}

/// The coatings of a piece in storage order, `(front, back)`, with `grown` the layers on the
/// piece being deposited, in deposition order.
fn storage(setup: &Setup, run: &Run, grown: &[(&str, f64)]) -> (Vec<Layer>, Vec<Layer>) {
    let as_layers =
        |list: &[(&str, f64)]| list.iter().map(|(m, d)| layer(m, *d)).collect::<Vec<_>>();
    let other: Vec<(&str, f64)> = run
        .other
        .iter()
        .map(|l| (l.material.as_str(), l.thickness))
        .collect();
    // A witness chip is grown like a front coating whichever side of the part the run deposits,
    // and its back face is bare.
    if setup.chips.is_some() {
        return (as_layers(grown).into_iter().rev().collect(), Vec::new());
    }
    let coated = setup.other_side_coated;
    match setup.side {
        Side::Front => (
            as_layers(grown).into_iter().rev().collect(),
            if coated {
                as_layers(&other)
            } else {
                Vec::new()
            },
        ),
        Side::Back => (
            if coated {
                as_layers(&other).into_iter().rev().collect()
            } else {
                Vec::new()
            },
            as_layers(grown),
        ),
    }
}

fn pick(spectrum: &tmmcore::Spectrum, quantity: Quantity, polarization: Polarization) -> Vec<f64> {
    let channel = |p: &tmmcore::PolarizedSpectrum| match quantity {
        Quantity::R => p.reflectance.clone(),
        _ => p.transmittance.clone(),
    };
    match polarization {
        Polarization::S => channel(&spectrum.s),
        Polarization::P => channel(&spectrum.p),
        Polarization::Average => channel(&spectrum.average()),
    }
}

fn read(
    base: &Design,
    run: &Run,
    setup: &Setup,
    grid: &[f64],
    grown: &[(&str, f64)],
) -> Result<Vec<f64>, MonitorError> {
    let (front, back) = storage(setup, run, grown);
    let design = chamber_design(base, run, front, back);
    let result = spectrum(&design, grid, setup.angle_deg, EvalMode::Total)?;
    Ok(pick(&result, setup.quantity, setup.polarization))
}

fn grid(setup: &Setup) -> Result<Vec<f64>, MonitorError> {
    wavelength_grid(
        setup.lambda_start_nm,
        setup.lambda_end_nm,
        setup.lambda_step_nm,
    )
    .map_err(MonitorError::Optics)
}

/// The spectra of a run.
#[derive(Clone, Debug)]
pub struct StepSpectra {
    pub lambda: Vec<f64>,
    /// The piece before the first layer.
    pub baseline: Vec<f64>,
    /// The spectrum after each layer of the active side, in deposition order.
    pub steps: Vec<Vec<f64>>,
}

impl StepSpectra {
    pub fn to_json(&self) -> Value {
        json!({ "lambda": self.lambda, "baseline": self.baseline, "steps": self.steps })
    }
}

/// The spectrum of the finished piece after each layer of the run, and of the piece before the
/// first. A witness-chip run is a short run per chip, each from bare glass, whose spectra land on
/// the steps of the run its layers occupy.
///
/// # Errors
/// The kernel's error for a material with no index in the range.
pub fn step_spectra(design: &Design, setup: &Setup) -> Result<StepSpectra, MonitorError> {
    let run = deposition_run(design, setup);
    let lambdas = grid(setup)?;
    let baseline = read(design, &run, setup, &lambdas, &[])?;
    let mut steps = vec![Vec::new(); run.active.len()];
    if let Some(chips) = &run.chips {
        for (_, indices) in chips {
            let layers: Vec<(&str, f64)> = indices
                .iter()
                .map(|&i| (run.active[i].material.as_str(), run.active[i].thickness))
                .collect();
            for (k, &index) in indices.iter().enumerate() {
                steps[index] = read(design, &run, setup, &lambdas, &layers[..=k])?;
            }
        }
    } else {
        let layers: Vec<(&str, f64)> = run
            .active
            .iter()
            .map(|l| (l.material.as_str(), l.thickness))
            .collect();
        for k in 0..layers.len() {
            steps[k] = read(design, &run, setup, &lambdas, &layers[..=k])?;
        }
    }
    Ok(StepSpectra {
        lambda: lambdas,
        baseline,
        steps,
    })
}

/// The spectrum while layer `layer_idx` (from 1; 0 is the piece before the first layer) is
/// `frac` grown: the layers before it at full thickness, it at `frac` of its thickness, the rest
/// not started. On witness chips only the layers of that layer's chip are on the piece.
///
/// # Errors
/// The kernel's error for a material with no index in the range.
pub fn live_spectrum(
    design: &Design,
    setup: &Setup,
    layer_idx: usize,
    frac: f64,
) -> Result<Vec<f64>, MonitorError> {
    let run = deposition_run(design, setup);
    let lambdas = grid(setup)?;
    let chip = if setup.chips.is_some() && layer_idx >= 1 {
        run.active.get(layer_idx - 1).and_then(|l| l.chip)
    } else {
        None
    };
    let grown: Vec<(&str, f64)> = run
        .active
        .iter()
        .enumerate()
        .filter(|(_, l)| setup.chips.is_none() || (chip.is_some() && l.chip == chip))
        .map(|(index, l)| {
            let number = index + 1;
            let thickness = if number < layer_idx {
                l.thickness
            } else if number == layer_idx {
                l.thickness * frac.clamp(0.0, 1.0)
            } else {
                0.0
            };
            (l.material.as_str(), thickness)
        })
        .collect();
    read(design, &run, setup, &lambdas, &grown)
}
