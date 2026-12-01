//! Analyze recorded trials on the same axis. The result is a nominal curve, running
//! sample statistics, and the number of usable trials at each point.

mod delay;
mod field;
mod spectrum;

use crate::error::MonteCarloError;
use crate::request::{Environment, Request};
use crate::run::{Control, TrialWorkers, ViewStage, ordered_chunk};
use crate::trial::Context;
use delay::{DelayParameters, DelaySample, PhaseAlignment};
use field::{FieldAxis, FieldParameters};
use serde::Deserialize;
use serde_json::{Value, json};
use spectrum::SpectrumParameters;
use std::collections::BTreeSet;
use std::sync::Arc;
use tf_design::{Design, Layer};
use tf_materials::Catalogs;
use tf_optics::EvalMode;

const MAX_SPECTRAL_POINTS: usize = 100_000;
// Reuse pointwise delay values computed during refinement, up to 32 MiB of samples.
const MAX_DELAY_SAMPLES: usize = (32 * 1024 * 1024) / std::mem::size_of::<DelaySample>();

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Side {
    Front,
    Back,
    Total,
}

impl From<Side> for EvalMode {
    fn from(side: Side) -> Self {
        match side {
            Side::Front => Self::Front,
            Side::Back => Self::Back,
            Side::Total => Self::Total,
        }
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Polarization {
    S,
    P,
    Avg,
}

#[derive(Clone, Copy, Deserialize)]
struct Geometry {
    side: Side,
    theta: f64,
    polarization: Polarization,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum View {
    Spectrum {
        #[serde(flatten)]
        geometry: Geometry,
        #[serde(flatten)]
        parameters: SpectrumParameters,
    },
    Field {
        #[serde(flatten)]
        geometry: Geometry,
        #[serde(flatten)]
        parameters: FieldParameters,
    },
    Delay {
        #[serde(flatten)]
        geometry: Geometry,
        #[serde(flatten)]
        parameters: DelayParameters,
    },
}

struct Nominal {
    x: Vec<f64>,
    values: Vec<f64>,
    field_axis: Option<FieldAxis>,
    phase_reference: Option<usize>,
}

impl Nominal {
    fn theory(&self) -> Vec<f64> {
        let mut values = self.values.clone();
        delay::apply_reference(self.phase_reference, &mut values);
        values
    }
}

impl View {
    fn geometry(&self) -> Geometry {
        match self {
            Self::Spectrum { geometry, .. }
            | Self::Field { geometry, .. }
            | Self::Delay { geometry, .. } => *geometry,
        }
    }

    fn nominal(&self, design: &Design) -> Result<Nominal, MonteCarloError> {
        let geometry = self.geometry();
        if !(0.0..90.0).contains(&geometry.theta) {
            return Err(request_error(
                "The angle of incidence must be from 0 to less than 90 degrees.",
            ));
        }
        match self {
            Self::Spectrum { parameters, .. } => {
                let x = parameters.grid()?;
                let values = parameters.values(design, geometry, &x)?;
                Ok(Nominal {
                    x,
                    values,
                    field_axis: None,
                    phase_reference: None,
                })
            }
            Self::Field { parameters, .. } => {
                let (x, values, field_axis) = parameters.nominal(design, geometry)?;
                Ok(Nominal {
                    x,
                    values,
                    field_axis: Some(field_axis),
                    phase_reference: None,
                })
            }
            Self::Delay { parameters, .. } => {
                let (x, values) = parameters.nominal(design, geometry)?;
                let phase_reference = parameters.reference_index(&x, &values);
                Ok(Nominal {
                    x,
                    values,
                    field_axis: None,
                    phase_reference,
                })
            }
        }
    }

    fn values(
        &self,
        design: &Design,
        nominal: &Nominal,
        samples: &[DelaySample],
    ) -> Result<Vec<f64>, MonteCarloError> {
        let geometry = self.geometry();
        match self {
            Self::Spectrum { parameters, .. } => parameters.values(design, geometry, &nominal.x),
            Self::Field { parameters, .. } => parameters.values(
                design,
                geometry,
                nominal.field_axis.as_ref().expect("field axis"),
            ),
            Self::Delay { parameters, .. } => {
                parameters.on_grid(design, geometry, &nominal.x, samples)
            }
        }
    }
}

fn request_error(message: &str) -> MonteCarloError {
    MonteCarloError::Request(message.into())
}

struct Replay {
    context: Context,
    environment: Option<Environment>,
    view: View,
    nominal: Nominal,
    workers: TrialWorkers,
}

impl Replay {
    fn new(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Self, MonteCarloError> {
        let view: View = serde_json::from_value(payload["view"].clone()).map_err(|error| {
            MonteCarloError::Request(format!("Invalid Monte Carlo view: {error}"))
        })?;
        let request = Request::from_json(payload, catalogs.clone())?;
        let workers = TrialWorkers::new(request.options.threads);
        let environment = payload
            .get("environment")
            .filter(|value| !value.is_null())
            .map(|value| Environment::from_json(value, &catalogs))
            .transpose()?;
        let context = Context::new(request)?;
        let design = context.trial_design(
            &context.draws_from_record(&Value::Null),
            environment.as_ref(),
        );
        let nominal = view.nominal(&design)?;
        Ok(Self {
            context,
            environment,
            view,
            nominal,
            workers,
        })
    }

    fn values(&self, record: &Value, samples: &[DelaySample]) -> Result<Vec<f64>, MonteCarloError> {
        self.view
            .values(&self.trial_design(record)?, &self.nominal, samples)
    }

    fn trial_design(&self, record: &Value) -> Result<Design, MonteCarloError> {
        let source = &self.context.request.design;
        let side = self.view.geometry().side;
        if !record.is_object() {
            return Err(request_error(
                "A trial must contain a record of its errors.",
            ));
        }
        let check = |layers: &[Layer], thickness, dn, dk| {
            let complete = |key| {
                record
                    .get(key)
                    .and_then(Value::as_array)
                    .is_some_and(|values| {
                        values.len() == layers.len() && values.iter().all(Value::is_number)
                    })
            };
            if layers.is_empty() {
                return true;
            }
            let index_complete =
                !self.context.has_index_errors || [dn, dk].into_iter().all(complete);
            complete(thickness) && index_complete
        };
        let front =
            matches!(side, Side::Back) || check(&source.front_layers, "dThkF", "dnF", "dkF");
        let back = matches!(side, Side::Front) || check(&source.back_layers, "dThkB", "dnB", "dkB");
        if !(front && back) {
            return Err(request_error(
                "The trial did not record all errors for the selected side.",
            ));
        }
        let draws = self.context.draws_from_record(record);
        Ok(self.context.trial_design(&draws, self.environment.as_ref()))
    }

    /// Refinements of all designs form a common wavelength grid, since the trials'
    /// reflection minima can move away from the nominal design's narrow features.
    fn refine_delay(
        &mut self,
        records: &[Value],
        mut after_batch: impl FnMut(usize) -> bool,
    ) -> Result<Option<Vec<Vec<DelaySample>>>, MonteCarloError> {
        let View::Delay {
            geometry,
            parameters,
        } = &self.view
        else {
            return Ok(Some(Vec::new()));
        };
        // Positive finite wavelengths sort by their bit patterns.
        let mut grid: BTreeSet<u64> = self.nominal.x.iter().copied().map(f64::to_bits).collect();
        let mut saved = Vec::new();
        let mut remaining = MAX_DELAY_SAMPLES;
        let mut done = 0;
        for batch in records.chunks(self.workers.batch) {
            let retain_samples = remaining > 0;
            for trial in ordered_chunk(batch, self.workers, |_, record| {
                parameters.refine(&self.trial_design(record)?, *geometry, retain_samples)
            })? {
                grid.extend(trial.wavelengths.into_iter().map(f64::to_bits));
                if grid.len() > MAX_SPECTRAL_POINTS {
                    return Err(request_error(
                        "The trials' Group Delay features need more wavelength points than can be held. Use a narrower range.",
                    ));
                }
                // Save a prefix of the trials so its indices match the records.
                if !trial.samples.is_empty() && trial.samples.capacity() <= remaining {
                    remaining -= trial.samples.capacity();
                    saved.push(trial.samples);
                } else {
                    remaining = 0;
                }
            }
            done += batch.len();
            if !after_batch(done) {
                return Ok(None);
            }
        }
        if grid.len() > self.nominal.x.len() {
            let held_reference = self
                .nominal
                .phase_reference
                .map(|index| self.nominal.x[index]);
            let x: Vec<_> = grid.into_iter().map(f64::from_bits).collect();
            let design = self.context.trial_design(
                &self.context.draws_from_record(&Value::Null),
                self.environment.as_ref(),
            );
            let values = parameters.on_grid(&design, *geometry, &x, &[])?;
            // The nominal grid is present in every result, so the trial inspector and
            // ensemble use the same reference even when their refined grids differ.
            let phase_reference = held_reference
                .and_then(|held| x.binary_search_by(|value| value.total_cmp(&held)).ok())
                .or_else(|| parameters.reference_index(&x, &values));
            self.nominal = Nominal {
                x,
                values,
                field_axis: None,
                phase_reference,
            };
        }
        Ok(Some(saved))
    }

    fn trial_statistics(
        &self,
        records: &[Value],
        samples: &[Vec<DelaySample>],
        mut after_batch: impl FnMut(usize) -> bool,
    ) -> Result<Option<Vec<Point>>, MonteCarloError> {
        let mut points: Vec<Point> = self.nominal.x.iter().map(|_| Point::default()).collect();
        let mut phase = PhaseAlignment::for_view(&self.view, &self.nominal, records.len() > 1);
        let mut done = 0;
        for batch in records.chunks(self.workers.batch) {
            for mut values in ordered_chunk(batch, self.workers, |index, record| {
                let saved = samples.get(done + index).map_or(&[][..], Vec::as_slice);
                self.values(record, saved)
            })? {
                if let Some(alignment) = &mut phase {
                    alignment.apply(&mut values);
                }
                for (point, value) in points.iter_mut().zip(values) {
                    point.add(value);
                }
            }
            done += batch.len();
            if !after_batch(done) {
                return Ok(None);
            }
        }
        Ok(Some(points))
    }

    fn curves(&self) -> Value {
        let mut result = json!({
            "x": self.nominal.x,
            "theory": self.nominal.theory(),
        });
        if let Some(axis) = &self.nominal.field_axis {
            result["layerBounds"] = json!(axis.bounds);
            result["xUnit"] = json!(axis.unit);
            result["axisRefNm"] = json!(axis.reference_nm);
        }
        if let Some(index) = self.nominal.phase_reference {
            result["referenceNm"] = json!(self.nominal.x[index]);
        }
        result
    }
}

/// One point's running sample statistics, with non-finite trial values omitted.
#[derive(Default)]
struct Point {
    count: usize,
    mean: f64,
    m2: f64,
    bounds: Option<[f64; 2]>,
}

impl Point {
    fn add(&mut self, value: f64) {
        if value.is_finite() {
            self.count += 1;
            let delta = value - self.mean;
            self.mean += delta / self.count as f64;
            self.m2 += delta * (value - self.mean);
            let [low, high] = self.bounds.unwrap_or([value, value]);
            self.bounds = Some([low.min(value), high.max(value)]);
        }
    }

    fn stdev(&self) -> Option<f64> {
        (self.count > 1).then(|| (self.m2.max(0.0) / (self.count - 1) as f64).sqrt())
    }
}

/// Evaluate each retained trial in the requested view. Cancellation discards the partial
/// spread so it cannot be mistaken for a spread based on the complete record list.
pub fn monte_carlo_view(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
    control: &Control,
    mut on_progress: impl FnMut(usize, usize),
) -> Result<Value, MonteCarloError> {
    let records = payload["records"]
        .as_array()
        .filter(|records| !records.is_empty())
        .ok_or_else(|| request_error("There are no recorded trials to evaluate."))?;
    control.begin(records.len());
    let refine = payload["view"]["kind"] == "delay";
    if refine {
        control.view_finished(ViewStage::DelayGrid, 0);
    }
    on_progress(0, records.len());
    if control.is_stopped() {
        return Ok(Value::Null);
    }
    let mut replay = Replay::new(payload, catalogs)?;
    let Some(samples) = replay.refine_delay(records, |done| {
        control.finished(done / 2);
        control.view_finished(ViewStage::DelayGrid, done);
        on_progress(done / 2, records.len());
        !control.is_stopped()
    })?
    else {
        return Ok(Value::Null);
    };
    if refine {
        control.view_finished(ViewStage::DelayTrials, 0);
        on_progress(records.len() / 2, records.len());
    }
    if control.is_stopped() {
        return Ok(Value::Null);
    }
    let Some(points) = replay.trial_statistics(records, &samples, |done| {
        let progress = if refine {
            control.view_finished(ViewStage::DelayTrials, done);
            (records.len() + done) / 2
        } else {
            done
        };
        control.finished(progress);
        on_progress(progress, records.len());
        !control.is_stopped()
    })?
    else {
        return Ok(Value::Null);
    };
    let mut result = replay.curves();
    result["mean"] = points
        .iter()
        .map(|p| (p.count > 0).then_some(p.mean))
        .collect();
    result["stdev"] = points.iter().map(Point::stdev).collect();
    result["envLower"] = points.iter().map(|p| p.bounds.map(|b| b[0])).collect();
    result["envUpper"] = points.iter().map(|p| p.bounds.map(|b| b[1])).collect();
    result["validCounts"] = points.iter().map(|p| p.count).collect();
    Ok(result)
}

/// Evaluate a trial and its nominal design in the same view as the aggregate statistics.
pub fn monte_carlo_trial_view(
    payload: &Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, MonteCarloError> {
    let mut replay = Replay::new(payload, catalogs)?;
    let record = &payload["record"];
    let samples = replay.refine_delay(std::slice::from_ref(record), |_| true)?;
    let saved = samples
        .as_ref()
        .and_then(|trials| trials.first())
        .map_or(&[][..], Vec::as_slice);
    let mut result = replay.curves();
    let mut values = replay.values(record, saved)?;
    if let Some(mut phase) = PhaseAlignment::for_view(&replay.view, &replay.nominal, false) {
        phase.apply(&mut values);
    }
    result["values"] = json!(values);
    Ok(result)
}
