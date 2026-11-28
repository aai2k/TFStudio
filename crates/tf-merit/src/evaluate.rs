//! The value of each row of a merit function on a design.
//!
//! A row that cannot be scored has no value and says why; the merit of a design with such a
//! row is infinite (see [`crate::calc_mf`]). Rows are scored on the grids they carry, or on
//! the default grid of their kind; [`crate::with_fringe_sample_counts`] gives the grids a
//! run launched from a design would use.

use crate::color_rows::color_value;
use crate::context::Context;
use crate::ellipsometry_rows::ellipsometric_value;
use crate::error::{MeritError, RowError};
use crate::extremum::find_band_extremum;
use crate::log_reading::LogUnit;
use crate::measured_rows::{deviations as measured_deviations, peak_block, peak_to_peak};
use crate::operand::{Kind, MathKind, Operand, Pol};
use crate::phase_rows::{phase_band_level, phase_value};
use crate::sampling::{band_quadrature_weights, operand_sample_lambdas};
use crate::weighting::Weighting;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use tf_design::Design;
use tf_optics::{FIELD_SAMPLES_PER_LAYER, FieldPolarization, FieldSide, design_field};

/// What evaluating a list of rows gave, aligned with the list.
#[derive(Clone, Debug, PartialEq)]
pub struct Evaluation {
    /// The value of each row, or none: a disabled row, a comment, a thickness row whose
    /// layers are not there, or a row with an error.
    pub values: Vec<Option<f64>>,
    /// Why a row has no value, where it should have one.
    pub errors: Vec<Option<RowError>>,
    /// Where each worst-case row (TMN to AMX) found its extremum, nm.
    pub extremum_lambdas_nm: Vec<Option<f64>>,
    /// The mean level a delay flatness row (GDFLAT to TODTFLAT) achieves across its band, in the
    /// unit of its target. The row's own value is an RMS deviation; the table shows this beside
    /// the target. Display only: the merit scores the values.
    pub band_levels: Vec<Option<f64>>,
    /// The deviation from the target line at each sample of a range target.
    pub sample_deviations: Vec<Option<Vec<f64>>>,
    /// The chroma beside the hue a hue row of colour read, which its miss is taken at.
    pub chromas: Vec<Option<f64>>,
}

impl Evaluation {
    /// Whether some row could not be scored.
    pub fn has_errors(&self) -> bool {
        self.errors.iter().any(Option::is_some)
    }
}

/// The values of `operands` on `design`. A material of the design that does not resolve
/// stops the evaluation.
pub fn evaluate(design: &Design, operands: &[Operand]) -> Result<Evaluation, MeritError> {
    Ok(evaluate_in(&Context::new(design)?, operands))
}

/// The values of `operands` on a design already read into a context.
pub fn evaluate_in(context: &Context, operands: &[Operand]) -> Evaluation {
    let evaluator = Evaluator {
        context,
        operands,
        by_id: operands
            .iter()
            .map(|op| (op.id.as_str(), op))
            .collect::<HashMap<_, _>>(),
        reference_values: RefCell::new(HashMap::new()),
        in_flight: RefCell::new(HashSet::new()),
        extremum_lambdas: RefCell::new(HashMap::new()),
        deviations: RefCell::new(HashMap::new()),
        chromas: RefCell::new(HashMap::new()),
    };
    let mut values = vec![None; operands.len()];
    let mut errors = vec![None; operands.len()];
    for (index, op) in operands.iter().enumerate() {
        if !op.enabled {
            continue;
        }
        match evaluator.value_of(op) {
            Ok(Some(value)) if !value.is_finite() => {
                errors[index] = Some(if matches!(op.kind, Kind::Math(_)) {
                    RowError::ReferenceUnavailable
                } else {
                    RowError::NotFinite
                });
            }
            Ok(value) => values[index] = value,
            Err(error) => errors[index] = Some(error),
        }
    }
    let extremum_lambdas = evaluator.extremum_lambdas.into_inner();
    let deviations = evaluator.deviations.into_inner();
    let chromas = evaluator.chromas.into_inner();
    let key = |op: &Operand| op as *const Operand;
    let band_levels = operands
        .iter()
        .zip(&values)
        .map(|(op, value)| match (&op.kind, value) {
            (Kind::Phase(row), Some(_)) if op.enabled => phase_band_level(context, op, *row),
            _ => None,
        })
        .collect();
    Evaluation {
        band_levels,
        chromas: operands
            .iter()
            .map(|op| chromas.get(&key(op)).copied())
            .collect(),
        extremum_lambdas_nm: operands
            .iter()
            .map(|op| extremum_lambdas.get(&key(op)).copied().flatten())
            .collect(),
        sample_deviations: operands
            .iter()
            .map(|op| deviations.get(&key(op)).cloned())
            .collect(),
        values,
        errors,
    }
}

struct Evaluator<'a> {
    context: &'a Context,
    operands: &'a [Operand],
    /// The rows by id; of two with one id the later is read.
    by_id: HashMap<&'a str, &'a Operand>,
    /// The values of the rows a math row has read, which are not read twice.
    reference_values: RefCell<HashMap<String, f64>>,
    /// The rows being read for a math row, to find a cycle.
    in_flight: RefCell<HashSet<String>>,
    extremum_lambdas: RefCell<HashMap<*const Operand, Option<f64>>>,
    deviations: RefCell<HashMap<*const Operand, Vec<f64>>>,
    chromas: RefCell<HashMap<*const Operand, f64>>,
}

impl Evaluator<'_> {
    /// The value of one row: none for a comment, for a marker and for a thickness row whose
    /// layers are not there.
    fn value_of(&self, op: &Operand) -> Result<Option<f64>, RowError> {
        match &op.kind {
            Kind::Dmfs | Kind::Blank => Ok(None),
            Kind::Unknown => Err(RowError::UnknownType(op.type_code.clone())),
            Kind::NotEvaluatedYet => Err(RowError::NotEvaluatedYet(op.type_code.clone())),
            Kind::TotalThickness => Ok(Some(self.context.thicknesses_nm().iter().sum())),
            Kind::Stress => Ok(Some(
                self.context
                    .stress_row()?
                    .value(&self.context.thicknesses_nm()),
            )),
            Kind::Constraint { lower_bound } => Ok(self.constraint(op, *lower_bound)),
            Kind::Math(kind) => self.math(op, *kind).map(Some),
            Kind::Constant => Ok(Some(op.target)),
            Kind::ArgWave { .. } => {
                let found = find_band_extremum(op, self.context).expect("an extremum row")?;
                Ok(Some(found.lambda_nm))
            }
            Kind::WorstCase { .. } | Kind::LogWorstCase { .. } => {
                let found = find_band_extremum(op, self.context).expect("an extremum row")?;
                self.extremum_lambdas.borrow_mut().insert(
                    op as *const Operand,
                    found.lambda_nm.is_finite().then_some(found.lambda_nm),
                );
                if !found.value.is_finite() {
                    return Ok(Some(f64::NAN));
                }
                // A dB or density row reads the extremum of T or R in its own unit; the
                // conversion is monotone, so a lowest density is a highest T.
                Ok(Some(match op.kind {
                    Kind::LogWorstCase { unit, .. } => unit.value(found.value),
                    _ => found.value,
                }))
            }
            Kind::Integral(_) => self.integral(op).map(Some),
            Kind::Color(channel) => {
                let (value, chroma) = color_value(self.context, op, *channel)?;
                if let Some(chroma) = chroma {
                    self.chromas
                        .borrow_mut()
                        .insert(op as *const Operand, chroma);
                }
                Ok(Some(value))
            }
            Kind::Phase(row) => phase_value(self.context, op, *row).map(Some),
            Kind::Ellipsometric(which) => ellipsometric_value(self.context, op, *which).map(Some),
            Kind::FieldPeak => self.field_peak(op).map(Some),
            Kind::LogPoint => {
                self.assert_measurement_side(op)?;
                let (channel, pol) = op.reads().expect("a spectral row");
                let values = self
                    .context
                    .property(&[op.lambda_start], op.aoi_deg, pol, channel)?;
                Ok(Some(LogUnit::Decibel.value(values[0])))
            }
            Kind::RangeTarget(_) => self.range_target(op).map(Some),
            Kind::MeasuredCurve => {
                let deviations = measured_deviations(self.context, op)?;
                let rms = (deviations.iter().map(|d| d * d).sum::<f64>() / deviations.len() as f64)
                    .sqrt();
                self.deviations
                    .borrow_mut()
                    .insert(op as *const Operand, deviations);
                Ok(Some(rms))
            }
            Kind::PeakToPeak => {
                let block = op
                    .ref_id
                    .as_deref()
                    .and_then(|id| peak_block(id, self.by_id.get(id).copied(), self.operands));
                peak_to_peak(self.context, block.as_deref()).map(|peak| Some(peak.value))
            }
            Kind::BandAverage(_) | Kind::Point { .. } => self.point_or_average(op).map(Some),
        }
    }

    /// T, R or A averaged over a band with the weight of a source and a detector,
    /// `sum(q S D C) / sum(q S D)` over the band grid with the trapezoid weights `q`; 0 where
    /// the weights add up to zero.
    fn integral(&self, op: &Operand) -> Result<f64, RowError> {
        let (channel, pol) = op.reads().expect("a spectral row");
        let lambdas = operand_sample_lambdas(op);
        let q = band_quadrature_weights(lambdas.len());
        let weighting = Weighting::of(op.source.as_ref(), op.detector.as_ref());
        let values = self.context.property(&lambdas, op.aoi_deg, pol, channel)?;
        let (mut numerator, mut denominator) = (0.0, 0.0);
        for (i, &lambda) in lambdas.iter().enumerate() {
            let w = weighting.weight(q[i], lambda);
            numerator += w * values[i];
            denominator += w;
        }
        Ok(if denominator > 1e-30 {
            numerator / denominator
        } else {
            0.0
        })
    }

    /// The peak normalized |E|^2 anywhere in the coating the row scores: the back one on a
    /// back-only design, the front one otherwise (the worst-case field). Natural light is the
    /// peak of the unpolarized field, the mean of the s and p fields at each depth, the curve
    /// the Electric Field window draws. A coating with no layer has no field: 0.
    fn field_peak(&self, op: &Operand) -> Result<f64, RowError> {
        let side = if self.context.surface_mode() == "back_only" {
            FieldSide::Back
        } else {
            FieldSide::Front
        };
        let polarization = match op.pol {
            Pol::Average => FieldPolarization::Average,
            Pol::P => FieldPolarization::P,
            Pol::S => FieldPolarization::S,
        };
        let field = design_field(
            self.context.design(),
            side,
            op.lambda_start,
            op.aoi_deg,
            polarization,
            None,
            FIELD_SAMPLES_PER_LAYER,
        )
        .map_err(|e| RowError::Optics(e.to_string()))?;
        let Some(field) = field else {
            return Ok(0.0);
        };
        let profile = match polarization {
            FieldPolarization::Average => field.average,
            FieldPolarization::P => field.p,
            FieldPolarization::S => field.s,
        };
        Ok(profile
            .map(|p| {
                p.e2.iter()
                    .fold(0.0, |peak: f64, &e2| if e2 > peak { e2 } else { peak })
            })
            .unwrap_or(0.0))
    }

    /// A measurement of one side of the part is scored against the side the merit reads.
    fn assert_measurement_side(&self, op: &Operand) -> Result<(), RowError> {
        self.context
            .assert_measurement_side(op.measurement_side.as_deref())
    }

    /// T, R or A at one wavelength, or averaged over a band by the trapezoid rule.
    fn point_or_average(&self, op: &Operand) -> Result<f64, RowError> {
        self.assert_measurement_side(op)?;
        let (channel, pol) = op.reads().expect("a spectral row");
        let lambdas = operand_sample_lambdas(op);
        let values = self.context.property(&lambdas, op.aoi_deg, pol, channel)?;
        if matches!(op.kind, Kind::Point { .. }) {
            return Ok(values[0]);
        }
        let weights = band_quadrature_weights(lambdas.len());
        Ok(weights
            .iter()
            .zip(&values)
            .fold(0.0, |sum, (q, v)| sum + q * v))
    }

    /// The RMS deviation of the spectrum from the target line across the band, `sqrt(sum q
    /// d^2)` with the trapezoid weights `q`. The deviations at the samples are kept.
    fn range_target(&self, op: &Operand) -> Result<f64, RowError> {
        let (channel, pol) = op.reads().expect("a spectral row");
        let lambdas = operand_sample_lambdas(op);
        let n = lambdas.len();
        let weights = band_quadrature_weights(n);
        let values = self.context.property(&lambdas, op.aoi_deg, pol, channel)?;
        let (t0, t1) = (op.target, op.target_end.unwrap_or(op.target));
        let mut deviations = Vec::with_capacity(n);
        let mut sum_squares = 0.0;
        for i in 0..n {
            let target = t0 + (t1 - t0) * (i as f64 / (n - 1) as f64);
            let deviation = values[i] - target;
            deviations.push(deviation);
            sum_squares += weights[i] * deviation * deviation;
        }
        self.deviations
            .borrow_mut()
            .insert(op as *const Operand, deviations);
        Ok(sum_squares.sqrt())
    }

    /// The thinnest (`lower_bound`) or the thickest of the layers the row's range names,
    /// not counting locked layers; none where the range holds no layer.
    fn constraint(&self, op: &Operand, lower_bound: bool) -> Option<f64> {
        let thicknesses = self.context.thicknesses_nm();
        let locked = self.context.locked();
        let indices = constraint_range_indices(
            op,
            self.context.surface_mode(),
            self.context.front_layer_count(),
            thicknesses.len(),
        );
        let held: Vec<usize> = indices.into_iter().filter(|&i| !locked[i]).collect();
        if held.is_empty() {
            return None;
        }
        let at = |i: usize| {
            if thicknesses[i].is_nan() {
                0.0
            } else {
                thicknesses[i]
            }
        };
        Some(if lower_bound {
            let lowest = held.iter().fold(f64::INFINITY, |v, &i| v.min(at(i)));
            if lowest.is_finite() { lowest } else { 0.0 }
        } else {
            held.iter().fold(0.0, |v, &i| v.max(at(i)))
        })
    }

    /// The value of a math row from the values of the rows it reads.
    fn math(&self, op: &Operand, kind: MathKind) -> Result<f64, RowError> {
        if let Some(base) = op.legacy_base_row() {
            return Ok(self.value_of(&base)?.unwrap_or(f64::NAN));
        }
        Ok(match kind {
            MathKind::Difference | MathKind::Sum | MathKind::Product => {
                let a = self.reference(op.ref_id1.as_deref())?;
                let b = self.reference(op.ref_id2.as_deref())?;
                match kind {
                    MathKind::Difference => a - b,
                    MathKind::Sum => a + b,
                    _ => a * b,
                }
            }
            MathKind::AtLeast | MathKind::AtMost | MathKind::Equals => {
                self.reference(op.ref_id.as_deref())?
            }
            MathKind::Absolute | MathKind::AbsoluteAtLeast | MathKind::AbsoluteAtMost => {
                self.reference(op.ref_id.as_deref())?.abs()
            }
        })
    }

    /// The value of the row `id` names, NaN where there is no such row, it is disabled, it
    /// lies on a cycle of references or has no value of its own.
    fn reference(&self, id: Option<&str>) -> Result<f64, RowError> {
        let Some(id) = id else {
            return Ok(f64::NAN);
        };
        let Some(op) = self.by_id.get(id).filter(|op| op.enabled) else {
            return Ok(f64::NAN);
        };
        if let Some(value) = self.reference_values.borrow().get(id) {
            return Ok(*value);
        }
        if !self.in_flight.borrow_mut().insert(id.to_string()) {
            return Ok(f64::NAN);
        }
        let found = self.value_of(op);
        self.in_flight.borrow_mut().remove(id);
        let value = found?.unwrap_or(f64::NAN);
        self.reference_values
            .borrow_mut()
            .insert(id.to_string(), value);
        Ok(value)
    }
}

/// `Math.round`: halves go up.
fn round_half_up(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// The number the Design Editor gives the layer at position `index` of the vector the
/// thickness rows act on: counted from the substrate, on the front coating and on the back
/// one, with the back layers following the front ones when both are independent.
fn constraint_layer_number(
    surface_mode: &str,
    n_front: usize,
    length: usize,
    index: usize,
) -> usize {
    if surface_mode == "back_only" {
        return index + 1;
    }
    let front = if surface_mode == "both_independent" {
        n_front
    } else {
        length
    };
    if index < front {
        front - index
    } else {
        front + (index - front + 1)
    }
}

/// The positions in the vector of layer thicknesses inside the row's range of layer
/// numbers, in storage order. Empty where the range holds no layer.
pub fn constraint_range_indices(
    op: &Operand,
    surface_mode: &str,
    n_front: usize,
    length: usize,
) -> Vec<usize> {
    let first = round_half_up(op.lambda_start);
    let last = round_half_up(op.lambda_end);
    (0..length)
        .filter(|&i| {
            let number = constraint_layer_number(surface_mode, n_front, length, i) as f64;
            number >= first && number <= last
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tf_design::Layer;

    fn rows(values: serde_json::Value) -> Vec<Operand> {
        values
            .as_array()
            .unwrap()
            .iter()
            .map(Operand::from_value)
            .collect()
    }

    fn design() -> Design {
        let mut design = Design::new("d");
        design.front_layers = vec![
            Layer::new("builtin:TiO2", 50.0),
            Layer::new("builtin:SiO2", 90.0),
            Layer::new("builtin:TiO2", 60.0),
        ];
        design
    }

    #[test]
    fn layers_are_numbered_from_the_substrate_on_each_coating() {
        // Three front layers stored incident side first: layer 1 is the last stored.
        let numbers = |mode, n_front, length| {
            (0..length)
                .map(|i| constraint_layer_number(mode, n_front, length, i))
                .collect::<Vec<_>>()
        };
        assert_eq!(numbers("front_only", 3, 3), [3, 2, 1]);
        assert_eq!(numbers("back_only", 0, 3), [1, 2, 3]);
        assert_eq!(numbers("both_independent", 3, 5), [3, 2, 1, 4, 5]);
    }

    #[test]
    fn a_thickness_row_reads_the_layers_of_its_range_and_leaves_out_locked_ones() {
        let mut design = design();
        design.front_layers[0].locked = Some(true);
        let ops = rows(json!([
            { "id": "tt", "type": "TT", "enabled": true },
            { "id": "min", "type": "MNT", "enabled": true, "lambdaStart": 1, "lambdaEnd": 3 },
            { "id": "max", "type": "MXT", "enabled": true, "lambdaStart": 1, "lambdaEnd": 2 },
            { "id": "none", "type": "MNT", "enabled": true, "lambdaStart": 9, "lambdaEnd": 12 },
            { "id": "locked", "type": "MNT", "enabled": true, "lambdaStart": 3, "lambdaEnd": 3 }
        ]));
        let result = evaluate(&design, &ops).unwrap();
        assert_eq!(result.values[0], Some(200.0));
        // Layer 3 is the locked first stored layer (50 nm): the range 1 to 3 is 60 and 90.
        assert_eq!(result.values[1], Some(60.0));
        assert_eq!(result.values[2], Some(90.0));
        // No layer in range, or only a locked one: nothing to bound.
        assert_eq!(result.values[3], None);
        assert_eq!(result.values[4], None);
        assert!(!result.has_errors());
    }

    #[test]
    fn a_math_row_reads_the_rows_it_names_and_a_cycle_or_a_gap_leaves_it_without_a_value() {
        let ops = rows(json!([
            { "id": "a", "type": "CONS", "enabled": true, "target": 3 },
            { "id": "b", "type": "CONS", "enabled": true, "target": 4 },
            { "id": "sum", "type": "SUMM", "enabled": true, "refId1": "a", "refId2": "b" },
            { "id": "prod", "type": "PROD", "enabled": true, "refId1": "sum", "refId2": "b" },
            { "id": "diff", "type": "DIFF", "enabled": true, "refId1": "a", "refId2": "b" },
            { "id": "abs", "type": "ABSO", "enabled": true, "refId": "diff" },
            { "id": "loop1", "type": "OPVA", "enabled": true, "refId": "loop2" },
            { "id": "loop2", "type": "OPVA", "enabled": true, "refId": "loop1" },
            { "id": "gap", "type": "OPVA", "enabled": true, "refId": "nothing" },
            { "id": "off", "type": "CONS", "enabled": false, "target": 1 },
            { "id": "reads_off", "type": "OPVA", "enabled": true, "refId": "off" }
        ]));
        let result = evaluate(&Design::new("d"), &ops).unwrap();
        assert_eq!(
            result.values[..6],
            [
                Some(3.0),
                Some(4.0),
                Some(7.0),
                Some(28.0),
                Some(-1.0),
                Some(1.0)
            ]
        );
        for index in [6, 7, 8, 10] {
            assert_eq!(result.values[index], None, "row {index}");
            assert_eq!(
                result.errors[index],
                Some(RowError::ReferenceUnavailable),
                "row {index}"
            );
        }
        assert_eq!(result.values[9], None);
        assert_eq!(result.errors[9], None);
    }

    #[test]
    fn a_row_of_a_kind_nobody_knows_is_an_error_and_a_comment_is_not() {
        let ops = rows(json!([
            { "id": "x", "type": "QQQ", "enabled": true },
            { "id": "c", "type": "BLNK", "enabled": true },
            { "id": "d", "type": "DMFS", "enabled": true },
            { "id": "p", "type": "STR", "enabled": true },
            { "id": "ref", "type": "OPVA", "enabled": true, "refId": "x" }
        ]));
        let result = evaluate(&Design::new("d"), &ops).unwrap();
        assert_eq!(result.errors[0], Some(RowError::UnknownType("QQQ".into())));
        assert_eq!((result.values[1], &result.errors[1]), (None, &None));
        assert_eq!((result.values[2], &result.errors[2]), (None, &None));
        assert_eq!((result.values[3], &result.errors[3]), (Some(0.0), &None));
        // A row that reads a row with an error has that error.
        assert_eq!(result.errors[4], Some(RowError::UnknownType("QQQ".into())));
    }

    #[test]
    fn a_bare_substrate_reads_the_fresnel_reflectance_at_one_wavelength_and_over_a_band() {
        let ops = rows(json!([
            { "id": "r", "type": "R", "enabled": true, "lambdaStart": 550, "lambdaEnd": 550, "aoi": 0, "pol": "avg" },
            { "id": "t", "type": "T", "enabled": true, "lambdaStart": 550, "lambdaEnd": 550, "aoi": 0, "pol": "avg" },
            { "id": "rav", "type": "RAV", "enabled": true, "lambdaStart": 500, "lambdaEnd": 600, "aoi": 0, "pol": "avg" }
        ]));
        let design = Design::new("bare");
        let n = design.material("BK7").unwrap().nk(550.0).n;
        let fresnel = ((n - 1.0) / (n + 1.0)).powi(2);
        let result = evaluate(&design, &ops).unwrap();
        let r = result.values[0].unwrap();
        assert!((r - fresnel).abs() < 1e-5, "{r} against {fresnel}");
        assert!((r + result.values[1].unwrap() - 1.0).abs() < 1e-5);
        // The average over 500 to 600 nm sits near the value at its middle.
        assert!((result.values[2].unwrap() - fresnel).abs() < 2e-3);
    }

    #[test]
    fn a_range_target_is_the_rms_deviation_from_its_line_and_keeps_the_deviations() {
        let ops = rows(json!([
            { "id": "g", "type": "RGT", "enabled": true, "lambdaStart": 500, "lambdaEnd": 600,
              "aoi": 0, "pol": "avg", "target": 0.04, "targetEnd": 0.06, "rampPoints": 3 }
        ]));
        let design = Design::new("bare");
        let result = evaluate(&design, &ops).unwrap();
        let deviations = result.sample_deviations[0].as_ref().unwrap();
        assert_eq!(deviations.len(), 3);
        let rms = (0.25 * deviations[0].powi(2)
            + 0.5 * deviations[1].powi(2)
            + 0.25 * deviations[2].powi(2))
        .sqrt();
        assert!((result.values[0].unwrap() - rms).abs() < 1e-15);
    }

    #[test]
    fn a_design_lit_by_a_cone_reads_the_averaged_spectrum_and_its_thickness_rows() {
        let mut design = design();
        design.other.insert(
            "cone".into(),
            json!({ "enabled": true, "halfAngleDeg": 10 }),
        );
        let ops = rows(json!([
            { "id": "r", "type": "R", "enabled": true, "lambdaStart": 550, "lambdaEnd": 550, "aoi": 0, "pol": "avg" },
            { "id": "tt", "type": "TT", "enabled": true }
        ]));
        let result = evaluate(&design, &ops).unwrap();
        let expected = tf_optics::cone::merit_channel_in_cone(
            &design,
            &[550.0],
            0.0,
            tf_optics::resolve_eval_mode(&design),
            |spectrum| &spectrum.average.reflectance,
        )
        .unwrap();
        assert_eq!(result.values[0], Some(expected[0]));
        assert_eq!(result.values[1], Some(200.0));
    }

    #[test]
    fn a_measurement_of_the_back_is_refused_on_a_design_scored_from_the_front() {
        let ops = rows(json!([
            { "id": "r", "type": "R", "enabled": true, "lambdaStart": 550, "lambdaEnd": 550,
              "aoi": 0, "pol": "avg", "measurementSide": "back" }
        ]));
        let result = evaluate(&Design::new("bare"), &ops).unwrap();
        assert_eq!(
            result.errors[0],
            Some(RowError::MeasurementSide {
                requested: "back".into(),
                evaluated: "front"
            })
        );
    }
}
