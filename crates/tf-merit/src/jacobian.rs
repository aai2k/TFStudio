//! The Jacobian of the residuals over the layer thicknesses, and the gradient of the merit.
//!
//! The rows are the residuals of [`crate::residuals`], one for one: `J[r][c]` is the derivative
//! of residual `r` in the thickness of free variable `c`, per nm. A single-valued row is its
//! slope times its factor `sqrt(w) d(residual)/d(value)`: 0 where a one-sided row holds, so the
//! row drops out of the step until its bound is crossed. A worst-case row and a thickness
//! bound are active-only subgradients: the extremum is attained at one wavelength or layer, so
//! the slope is the derivative there. A math row chains through the rows it reads, by the
//! value of the row read and not by its residual: its own weight, scale and one-sided
//! clipping stay out of it.
//!
//! A row whose chain rule is not worked out here makes [`jacobian`] decline, and the caller
//! takes central differences of the residuals ([`fd_jacobian`]).

use crate::color_rows::{along, color_slopes, is_hue};
use crate::context::{Context, SpectralPoints};
use crate::ellipsometry_rows::ellipsometric_point;
use crate::error::{MeritError, RowError};
use crate::evaluate::{Evaluation, constraint_range_indices, evaluate_in};
use crate::extremum_slope::{ExtremumSlope, extremum_slope};
use crate::log_reading::LogUnit;
use crate::merit::{calc_mf, residual_scales, weight_denominator};
use crate::operand::{
    Channel, Comparison, EllipsometricQuantity, Kind, MathKind, Operand, PhaseRow,
};
use crate::phase_rows::{normalize_degrees, phase_point};
use crate::residual::{finite_or_zero, residuals};
use crate::sampling::{band_quadrature_weights, operand_sample_lambdas};
use crate::weighting::Weighting;
use std::cell::RefCell;
use std::collections::HashMap;

mod measured;
#[cfg(test)]
mod tests;

/// The central-difference step and the bounds the differences stay inside, nm.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Differences {
    /// The smallest step on a layer; a thicker layer steps by 1e-4 of its thickness.
    pub step_nm: f64,
    pub min_nm: f64,
    pub max_nm: f64,
}

impl Default for Differences {
    fn default() -> Differences {
        Differences {
            step_nm: 1.0,
            min_nm: 1.0,
            max_nm: f64::INFINITY,
        }
    }
}

/// The positions of the variables that are not locked, the columns of the Jacobian.
pub fn free_variables(context: &Context) -> Vec<usize> {
    context
        .locked()
        .iter()
        .enumerate()
        .filter_map(|(k, locked)| (!locked).then_some(k))
        .collect()
}

/// The Jacobian of the residuals over the free variables `free`, one row per residual of
/// [`residuals`], or none where a row's chain rule is not worked out (a math row that reads an
/// old-style reference by type, or a reference to no row). `evaluation` is the evaluation of
/// `operands` on `context`.
pub fn jacobian(
    context: &Context,
    operands: &[Operand],
    evaluation: &Evaluation,
    free: &[usize],
) -> Result<Option<Vec<Vec<f64>>>, MeritError> {
    let table = OperandTable::new(operands);
    let block = |start, end| {
        let builder = table.builder(context, evaluation, free);
        let mut values = Vec::new();
        for (i, op) in operands.iter().enumerate().take(end).skip(start) {
            if !op.enabled || evaluation.values[i].is_none() {
                continue;
            }
            let rows = builder.rows_of(i).map_err(|source| MeritError::Row {
                row: i + 1,
                type_code: op.type_code.clone(),
                source,
            })?;
            let Some(rows) = rows else { return Ok(None) };
            values.extend(rows);
        }
        Ok(Some(values))
    };
    let count = operands.len();
    let Some(blocks) = context.workers.map(count.div_ceil(8), 1, |index| {
        let start = index * 8;
        block(start, (start + 8).min(count))
    }) else {
        return block(0, count);
    };
    let mut rows = Vec::new();
    for result in blocks {
        let Some(values) = result? else {
            return Ok(None);
        };
        rows.extend(values);
    }
    Ok(Some(rows))
}

/// The rows of the Jacobian of each row of `operands` over the variables `free`, only for the
/// rows `wanted` (the others have none), each none where its chain rule is not worked out. A
/// context that scans needles ([`Context::with_needles`]) has the needles of the scan for
/// variables, and `free` lists them.
pub(crate) fn rows_for(
    context: &Context,
    operands: &[Operand],
    evaluation: &Evaluation,
    free: &[usize],
    wanted: &[bool],
) -> Result<Vec<Option<Vec<Vec<f64>>>>, MeritError> {
    let table = OperandTable::new(operands);
    let builder = table.builder(context, evaluation, free);
    (0..operands.len())
        .map(|i| {
            if !wanted[i] {
                return Ok(Some(Vec::new()));
            }
            builder.rows_of(i).map_err(|source| MeritError::Row {
                row: i + 1,
                type_code: operands[i].type_code.clone(),
                source,
            })
        })
        .collect()
}

struct OperandTable<'a> {
    operands: &'a [Operand],
    scales: Vec<f64>,
    // As in the reference resolver, a repeated id refers to its last row.
    index_of_id: HashMap<&'a str, usize>,
}

impl<'rows> OperandTable<'rows> {
    fn new(operands: &'rows [Operand]) -> Self {
        #[cfg(test)]
        tests::record_preparation(operands);
        Self {
            operands,
            scales: residual_scales(operands),
            index_of_id: operands
                .iter()
                .enumerate()
                .map(|(i, op)| (op.id.as_str(), i))
                .collect(),
        }
    }

    fn builder<'a>(
        &'a self,
        context: &'a Context,
        evaluation: &'a Evaluation,
        free: &'a [usize],
    ) -> Builder<'a> {
        Builder {
            context,
            operands: self.operands,
            evaluation,
            free,
            scales: &self.scales,
            index_of_id: &self.index_of_id,
            value_slopes: RefCell::default(),
        }
    }
}

struct Builder<'a> {
    context: &'a Context,
    operands: &'a [Operand],
    evaluation: &'a Evaluation,
    free: &'a [usize],
    scales: &'a [f64],
    index_of_id: &'a HashMap<&'a str, usize>,
    /// The slope of the value of each row a math row has read, taken once. A row met again on
    /// its own chain reads as having none.
    value_slopes: RefCell<HashMap<usize, Option<Vec<f64>>>>,
}

type Slope = Result<Vec<f64>, RowError>;

impl Builder<'_> {
    fn n_free(&self) -> usize {
        self.free.len()
    }

    fn zeros(&self) -> Vec<f64> {
        vec![0.0; self.n_free()]
    }

    fn value(&self, i: usize) -> f64 {
        self.evaluation.values[i].unwrap_or(f64::NAN)
    }

    /// The entries of a derivative over all variables that belong to the free ones.
    fn over_free(&self, derivative: &[f64]) -> Vec<f64> {
        self.free.iter().map(|&k| derivative[k]).collect()
    }

    /// Whether the variables are the needles of a scan, whose slopes are not worked out for the
    /// rows that read the phase or the amplitudes of the coating, the field in it or its
    /// thicknesses.
    fn out_of_reach(&self, op: &Operand) -> bool {
        (self.context.cone_active()
            && (op.kind.is_extremum_row() || matches!(op.kind, Kind::Color(_))))
            || (self.context.is_scanning_needles()
                && matches!(
                    op.kind,
                    Kind::Phase(_)
                        | Kind::Ellipsometric(_)
                        | Kind::FieldPeak
                        | Kind::Constraint { .. }
                        | Kind::TotalThickness
                        | Kind::Stress
                ))
    }

    /// The Jacobian rows of row `i`, in the order and number of its residuals.
    fn rows_of(&self, i: usize) -> Result<Option<Vec<Vec<f64>>>, RowError> {
        let op = &self.operands[i];
        if self.out_of_reach(op) {
            return Ok(None);
        }
        match op.kind {
            Kind::RangeTarget(_) => self.range_target_rows(op).map(Some),
            Kind::MeasuredCurve => self.measured_curve_rows(i),
            Kind::PeakToPeak => {
                let scale = self.factor(op, self.value(i)) / self.scales[i];
                if scale == 0.0 {
                    return Ok(Some(vec![self.zeros()]));
                }
                Ok(self.peak_to_peak_slope(op)?.map(|slope| {
                    vec![
                        slope
                            .into_iter()
                            .map(|derivative| scale * derivative)
                            .collect(),
                    ]
                }))
            }
            Kind::Math(kind) => Ok(self.math_row(i, op, kind)?.map(|row| vec![row])),
            Kind::Color(channel) => self.color_row(i, op, channel).map(|row| Some(vec![row])),
            // The peak field has no chain rule: a row that scores declines the whole
            // Jacobian, one that scores nothing is a zero row.
            Kind::FieldPeak => {
                if self.factor(op, self.value(i)) == 0.0 {
                    Ok(Some(vec![self.zeros()]))
                } else {
                    Ok(None)
                }
            }
            // Psi and Delta have no derivative where a reflection amplitude vanishes, which
            // declines the Jacobian.
            Kind::Ellipsometric(which) => {
                let scale = self.factor(op, self.value(i));
                if scale == 0.0 {
                    return Ok(Some(vec![self.zeros()]));
                }
                Ok(self
                    .ellipsometry_slope(op, which, scale)?
                    .map(|row| vec![row]))
            }
            _ => {
                let scale = self.factor(op, self.value(i));
                if scale == 0.0 {
                    return Ok(Some(vec![self.zeros()]));
                }
                Ok(Some(vec![self.slope(i, scale)?]))
            }
        }
    }

    /// `sqrt(w) d(residual)/d(value)` of a row that is not a range target or a math row.
    fn factor(&self, op: &Operand, value: f64) -> f64 {
        match op.kind {
            Kind::Constant => 0.0,
            Kind::Constraint { lower_bound } => bound_factor(op, value, lower_bound),
            Kind::WorstCase { lowest, .. } => bound_factor(op, value, lowest),
            Kind::LogWorstCase { held_above, .. } => bound_factor(op, value, held_above),
            Kind::PeakToPeak => bound_factor(op, value, false),
            Kind::TotalThickness | Kind::Stress => op.weight.sqrt() * active_sign(op, value),
            _ => op.weight.sqrt(),
        }
    }

    /// `scale d(value)/d(thickness) / sigma` over the free variables, sigma being the row's unit
    /// scale. At the row's factor it is the row; at sigma it is the slope of the value alone.
    fn slope(&self, i: usize, scale: f64) -> Slope {
        let op = &self.operands[i];
        match op.kind {
            Kind::Constraint { lower_bound } => Ok(self.constraint_slope(op, scale, lower_bound)),
            Kind::TotalThickness => {
                // One nanometre of any layer adds one nanometre to the total.
                Ok(vec![scale / operand_scale(op); self.n_free()])
            }
            Kind::Stress => {
                let (_, derivatives) = self
                    .context
                    .stress_row()?
                    .value_and_slopes(&self.context.thicknesses_nm());
                Ok(self
                    .over_free(&derivatives)
                    .into_iter()
                    .map(|value| scale * value)
                    .collect())
            }
            Kind::WorstCase { .. } | Kind::LogWorstCase { .. } => {
                let found = self.extremum(i)?;
                Ok(match found {
                    Some(ExtremumSlope::WorstCase {
                        fraction,
                        derivative,
                    }) => {
                        // A dB or density row's value moves by `sign / C` per unit of the
                        // fraction, over its unit scale.
                        let reading = match op.kind {
                            Kind::LogWorstCase { unit, .. } => unit.slope_over_sigma(fraction),
                            _ => 1.0,
                        };
                        let k = scale * reading;
                        self.over_free(&derivative).iter().map(|d| k * d).collect()
                    }
                    _ => self.zeros(),
                })
            }
            Kind::LogPoint => {
                let (fraction, d) = self.spectral_points(op, &[op.lambda_start])?.point(0)?;
                let k = scale * LogUnit::Decibel.slope_over_sigma(fraction);
                Ok(self.over_free(&d).iter().map(|d| k * d).collect())
            }
            Kind::ArgWave { .. } => {
                let found = self.extremum(i)?;
                Ok(match found {
                    Some(ExtremumSlope::Wavelength {
                        derivative: Some(derivative),
                    }) => {
                        let k = scale / operand_scale(op);
                        self.over_free(&derivative).iter().map(|d| k * d).collect()
                    }
                    _ => self.zeros(),
                })
            }
            Kind::Point { .. } | Kind::BandAverage(_) => self.mean_or_single_slope(op, scale),
            Kind::Integral(_) => self.integral_slope(op, scale),
            Kind::Phase(row) => self.phase_slope(i, op, &row, scale),
            _ => Ok(self.zeros()),
        }
    }

    /// The slope of a worst-case or wavelength row at the extremum its evaluation found.
    fn extremum(&self, i: usize) -> Result<Option<ExtremumSlope>, RowError> {
        let op = &self.operands[i];
        let lambda = match op.kind {
            Kind::ArgWave { .. } => self.value(i),
            _ => self.evaluation.extremum_lambdas_nm[i].unwrap_or(f64::NAN),
        };
        extremum_slope(op, lambda, self.context)
    }

    /// MNT and MXT: the derivative is 1 at the layer holding the thinnest or the thickest
    /// thickness of the range and 0 elsewhere; the first of equal ones holds it.
    fn constraint_slope(&self, op: &Operand, scale: f64, lower_bound: bool) -> Vec<f64> {
        let mut row = self.zeros();
        let thicknesses = self.context.thicknesses_nm();
        let locked = self.context.locked();
        let indices: Vec<usize> = constraint_range_indices(
            op,
            self.context.surface_mode(),
            self.context.front_layer_count(),
            thicknesses.len(),
        )
        .into_iter()
        .filter(|&k| !locked[k])
        .collect();
        let Some(&first) = indices.first() else {
            return row;
        };
        let at = |k: usize| {
            if thicknesses[k].is_nan() {
                0.0
            } else {
                thicknesses[k]
            }
        };
        let (mut arg, mut best) = (first, at(first));
        for &k in &indices {
            let v = at(k);
            if if lower_bound { v < best } else { v > best } {
                best = v;
                arg = k;
            }
        }
        if let Some(c) = self.free.iter().position(|&k| k == arg) {
            row[c] = scale;
        }
        row
    }

    /// The row of a colour row, `sqrt(w) dr/dd / sigma` with `r` its miss: by the chain rule
    /// through X, Y and Z. The miss is `value - target` for most quantities, in mired for CCT, and for a hue
    /// `dH* = 2 C sin(dh / 2)` at the chroma `C`, so it depends on the chroma as well, with
    /// `dr/dh = C cos(dh / 2)` per radian and `dr/dC = 2 sin(dh / 2)`.
    fn color_row(&self, i: usize, op: &Operand, channel: Channel) -> Slope {
        let scale = op.weight.sqrt() / self.scales[i];
        if scale == 0.0 {
            return Ok(self.zeros());
        }
        let s = color_slopes(self.context, op, channel, self.free)?;
        let hue = is_hue(op.color.as_deref().unwrap_or(""));
        let (chroma, chroma_slope) = s.chroma.unwrap_or((0.0, [0.0; 3]));
        let (per_value, per_chroma) = if hue {
            let half = normalize_degrees(self.value(i) - op.target) * std::f64::consts::PI / 360.0;
            (
                chroma * half.cos() * std::f64::consts::PI / 180.0,
                2.0 * half.sin(),
            )
        } else if op.color.as_deref() == Some("CCT") {
            // The miss is in mired: d(1e6 / T - 1e6 / value) / d value.
            let value = self.value(i);
            (1e6 / (value * value), 0.0)
        } else {
            (1.0, 0.0)
        };
        let g = std::array::from_fn(|k| per_value * s.quantity[k] + per_chroma * chroma_slope[k]);
        Ok(along(g, &s.tristimulus, scale))
    }

    /// An ellipsometric row, `scale d(value)/d(thickness) / sigma`; none where the quantities
    /// are undefined.
    fn ellipsometry_slope(
        &self,
        op: &Operand,
        which: EllipsometricQuantity,
        scale: f64,
    ) -> Result<Option<Vec<f64>>, RowError> {
        let Some((_, d)) = ellipsometric_point(self.context, op, which)? else {
            return Ok(None);
        };
        let k = scale / operand_scale(op);
        Ok(Some(self.over_free(&d).iter().map(|d| k * d).collect()))
    }

    /// A phase row, `scale d(value)/d(thickness) / sigma`. A flatness row's value is the RMS
    /// `V` of its deviations from the target, so its derivative is
    /// `sum_s q_s dev_s d(value_s)/d(thickness) / V`, and 0 where `V` is not above 1e-12 (a
    /// corner of the RMS, whose smallest subgradient is 0).
    fn phase_slope(&self, i: usize, op: &Operand, row: &PhaseRow, scale: f64) -> Slope {
        let k = scale / operand_scale(op);
        if !row.flat {
            let (_, d) = phase_point(self.context, op, row, op.lambda_start, true)?;
            let d = d.expect("a derivative was asked for");
            return Ok(self.over_free(&d).iter().map(|d| k * d).collect());
        }
        let computed = self.value(i);
        let mut out = self.zeros();
        if computed.is_nan() || computed <= 1e-12 {
            return Ok(out);
        }
        let lambdas = operand_sample_lambdas(op);
        let q = band_quadrature_weights(lambdas.len());
        let context = self.context;
        context.workers.try_for_each(
            lambdas.len(),
            |s| phase_point(context, op, row, lambdas[s], true),
            |s, (value, derivative)| {
                let d = derivative.expect("a derivative was asked for");
                let weighted = q[s] * (value - op.target);
                for (c, &variable) in self.free.iter().enumerate() {
                    out[c] += weighted * d[variable];
                }
            },
        )?;
        let rms_scale = k / computed;
        for value in &mut out {
            *value *= rms_scale;
        }
        Ok(out)
    }

    /// A weighted integral: `d C / d thickness = sum_s (w_s / sum w) dC_s / d thickness`, linear
    /// and exact, with `w_s = q_s S D` as in the evaluation.
    fn integral_slope(&self, op: &Operand, scale: f64) -> Slope {
        let mut row = self.zeros();
        let lambdas = operand_sample_lambdas(op);
        let q = band_quadrature_weights(lambdas.len());
        let weighting = Weighting::of(op.source.as_ref(), op.detector.as_ref());
        let weights: Vec<f64> = lambdas
            .iter()
            .zip(&q)
            .map(|(&lambda, &q)| weighting.weight(q, lambda))
            .collect();
        let total: f64 = weights.iter().sum();
        if total <= 1e-30 {
            return Ok(row);
        }
        let inverse = 1.0 / total;
        let points = self.spectral_points(op, &lambdas)?;
        for (s, weight) in weights.into_iter().enumerate() {
            let share = weight * inverse;
            if share.is_nan() || share <= 0.0 {
                continue;
            }
            let (_, d) = points.point(s)?;
            for (c, &k) in self.free.iter().enumerate() {
                row[c] += share * d[k];
            }
        }
        for value in &mut row {
            *value *= scale;
        }
        Ok(row)
    }

    /// A band average, `sum q_s C_s`, or one wavelength.
    fn mean_or_single_slope(&self, op: &Operand, scale: f64) -> Slope {
        let lambdas = operand_sample_lambdas(op);
        let points = self.spectral_points(op, &lambdas)?;
        let mut row = self.zeros();
        if matches!(op.kind, Kind::BandAverage(_)) {
            let q = band_quadrature_weights(lambdas.len());
            self.context.workers.try_for_each(
                q.len(),
                |s| points.point(s),
                |s, (_, d)| {
                    for (c, &k) in self.free.iter().enumerate() {
                        row[c] += q[s] * d[k];
                    }
                },
            )?;
            for value in &mut row {
                *value *= scale;
            }
        } else {
            let (_, d) = points.point(0)?;
            for (c, &k) in self.free.iter().enumerate() {
                row[c] = scale * d[k];
            }
        }
        Ok(row)
    }

    /// One row per sample of a range target: `sqrt(w q_s) d(C_s)/d(thickness)`, the target line
    /// not depending on the thicknesses.
    fn range_target_rows(&self, op: &Operand) -> Result<Vec<Vec<f64>>, RowError> {
        let lambdas = operand_sample_lambdas(op);
        let points = self.spectral_points(op, &lambdas)?;
        let q = band_quadrature_weights(lambdas.len());
        let free = self.free;
        let row = |s: usize| {
            let (_, d) = points.point(s)?;
            let weight = (op.weight * q[s]).sqrt();
            Ok(free.iter().map(|&k| weight * d[k]).collect())
        };
        match self.context.workers.map(q.len(), 12, row) {
            Some(rows) => rows.into_iter().collect(),
            None => (0..q.len()).map(row).collect(),
        }
    }

    /// The derivative of a range target's value, the RMS `V` of its deviations: at weight 1 its
    /// residuals have `sum r_s^2 = V^2`, so `dV/dd = sum_s r_s dr_s/dd / V` taken from the row's
    /// own residuals and rows. At `V = 0` the RMS has a corner and the smallest subgradient
    /// there is 0.
    fn range_target_value_slope(&self, i: usize, op: &Operand) -> Slope {
        let mut row = self.zeros();
        let value = self.value(i);
        if value.is_nan() || value <= 0.0 {
            return Ok(row);
        }
        let deviations = self.evaluation.sample_deviations[i]
            .as_deref()
            .unwrap_or(&[]);
        let lambdas = operand_sample_lambdas(op);
        let points = self.spectral_points(op, &lambdas)?;
        let q = band_quadrature_weights(lambdas.len());
        let sigma = self.scales[i];
        let k = sigma * sigma / value;
        for (s, &q) in q.iter().enumerate() {
            let weight = q.sqrt();
            let residual = finite_or_zero(weight * deviations[s]);
            let coefficient = k * residual;
            if coefficient == 0.0 {
                continue;
            }
            let (_, d) = points.point(s)?;
            for (c, &variable) in self.free.iter().enumerate() {
                row[c] += coefficient * (weight * d[variable]);
            }
        }
        Ok(row)
    }

    fn spectral_points<'a>(
        &'a self,
        op: &Operand,
        lambdas_nm: &'a [f64],
    ) -> Result<SpectralPoints<'a>, RowError> {
        let (channel, pol) = op.reads().expect("a spectral row");
        self.context
            .spectral_points(lambdas_nm, op.aoi_deg, pol, channel)
    }

    // -- Math rows --------------------------------------------------------------------------

    /// The rows a math row reads, or none where its value has nothing to chain through: a
    /// reference to no row, or an old OPGT or OPLT that names the row it reads by type, whose
    /// extremum wavelength and deviations the evaluation does not keep.
    fn math_read_indices(&self, op: &Operand, kind: MathKind) -> Option<Vec<usize>> {
        if op.legacy_base_row().is_some() {
            return None;
        }
        let ids: Vec<Option<&str>> = match kind {
            MathKind::Difference | MathKind::Sum | MathKind::Product => {
                vec![op.ref_id1.as_deref(), op.ref_id2.as_deref()]
            }
            _ => vec![op.ref_id.as_deref()],
        };
        ids.into_iter()
            .map(|id| id.and_then(|id| self.index_of_id.get(id).copied()))
            .collect()
    }

    /// The derivative of the value of the row at `i` over the free variables, or none for a row
    /// whose value has no slope here. Taken once per row.
    fn value_slope(&self, i: usize) -> Result<Option<Vec<f64>>, RowError> {
        if let Some(held) = self.value_slopes.borrow().get(&i) {
            return Ok(held.clone());
        }
        self.value_slopes.borrow_mut().insert(i, None);
        let op = &self.operands[i];
        if self.out_of_reach(op) {
            return Ok(None);
        }
        let slope = match op.kind {
            Kind::RangeTarget(_) => Some(self.range_target_value_slope(i, op)?),
            Kind::MeasuredCurve => self.measured_curve_value_slope(i)?,
            Kind::PeakToPeak => self.peak_to_peak_slope(op)?,
            Kind::Math(kind) => self.math_value_slope(op, kind)?,
            Kind::FieldPeak => None,
            Kind::Color(channel) => {
                let s = color_slopes(self.context, op, channel, self.free)?;
                Some(along(s.quantity, &s.tristimulus, 1.0))
            }
            Kind::Ellipsometric(which) => self.ellipsometry_slope(op, which, self.scales[i])?,
            _ => Some(self.slope(i, self.scales[i])?),
        };
        self.value_slopes.borrow_mut().insert(i, slope.clone());
        Ok(slope)
    }

    fn math_value_slope(&self, op: &Operand, kind: MathKind) -> Result<Option<Vec<f64>>, RowError> {
        let Some(indices) = self.math_read_indices(op, kind) else {
            return Ok(None);
        };
        let mut slopes = Vec::new();
        for &index in &indices {
            match self.value_slope(index)? {
                Some(slope) => slopes.push(slope),
                None => return Ok(None),
            }
        }
        let read: Vec<f64> = indices.iter().map(|&index| self.value(index)).collect();
        let partials = math_value_partials(kind, &read);
        let mut row = self.zeros();
        for (partial, slope) in partials.iter().zip(&slopes) {
            for (value, s) in row.iter_mut().zip(slope) {
                *value += partial * s;
            }
        }
        Ok(Some(row))
    }

    /// The row of a math row, or none where its chain has no slope. A row that scores nothing,
    /// at weight 0 or an inequality that holds, is a zero row without its chain followed.
    fn math_row(
        &self,
        i: usize,
        op: &Operand,
        kind: MathKind,
    ) -> Result<Option<Vec<f64>>, RowError> {
        let scale =
            op.weight.sqrt() * math_residual_slope(kind, op.target, self.value(i)) / self.scales[i];
        if scale == 0.0 {
            return Ok(Some(self.zeros()));
        }
        Ok(self
            .value_slope(i)?
            .map(|slope| slope.iter().map(|v| scale * v).collect()))
    }
}

/// The unit scale a row that is not a math row is held to: 500 nm for a wavelength row, 1
/// for the others.
fn operand_scale(op: &Operand) -> f64 {
    crate::merit::operand_residual_scale(op)
}

/// `sqrt(w) d(residual)/d(value)` of a bound: -1 or +1 times `sqrt(w)` while it is crossed, 0
/// while it holds. A row held at or above its target has the residual `max(0, target - value)`,
/// another `max(0, value - target)`.
fn bound_factor(op: &Operand, value: f64, lower: bool) -> f64 {
    let crossed = if lower {
        op.target - value > 0.0
    } else {
        value - op.target > 0.0
    };
    if crossed {
        (if lower { -1.0 } else { 1.0 }) * op.weight.sqrt()
    } else {
        0.0
    }
}

/// `d(residual)/d(value)` of the total thickness under its comparison: 0 where a one-sided
/// row holds.
fn active_sign(op: &Operand, value: f64) -> f64 {
    match op.comparison {
        Some(Comparison::AtMost) => f64::from(value - op.target > 0.0),
        Some(Comparison::AtLeast) => {
            if op.target - value > 0.0 {
                -1.0
            } else {
                0.0
            }
        }
        _ => 1.0,
    }
}

/// `d(residual)/d(value)` of a math row at its value: -1 while an at-least row is under its
/// target, +1 while an at-most row is over it, 0 while either holds, 1 for an equality.
fn math_residual_slope(kind: MathKind, target: f64, value: f64) -> f64 {
    match kind {
        MathKind::AtLeast | MathKind::AbsoluteAtLeast => {
            if target - value > 0.0 {
                -1.0
            } else {
                0.0
            }
        }
        MathKind::AtMost | MathKind::AbsoluteAtMost => f64::from(value - target > 0.0),
        _ => 1.0,
    }
}

/// `Math.sign`: 0 stays 0 and a NaN stays one.
fn sign(x: f64) -> f64 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        x
    }
}

/// The derivative of a math row's value in each value it reads. `|x|` takes slope 0 at 0, the
/// smallest of its subgradients there.
fn math_value_partials(kind: MathKind, read: &[f64]) -> Vec<f64> {
    match kind {
        MathKind::AtLeast | MathKind::AtMost | MathKind::Equals => vec![1.0],
        MathKind::Absolute | MathKind::AbsoluteAtLeast | MathKind::AbsoluteAtMost => {
            vec![sign(read[0])]
        }
        MathKind::Difference => vec![1.0, -1.0],
        MathKind::Sum => vec![1.0, 1.0],
        MathKind::Product => vec![read[1], read[0]],
    }
}

// -- Central differences and the gradient -------------------------------------------------------

/// The residuals of `operands` at the thicknesses `thicknesses_nm` of the context's variables.
fn residuals_at(
    context: &Context,
    operands: &[Operand],
    thicknesses_nm: &[f64],
) -> Result<Vec<f64>, MeritError> {
    let there = context.with_thicknesses(thicknesses_nm);
    there.hold_cone_grids_from(context);
    residuals(operands, &evaluate_in(&there, operands))
}

/// The merit function of `operands` with the context's variables at `thicknesses_nm`.
pub fn merit_at(context: &Context, operands: &[Operand], thicknesses_nm: &[f64]) -> f64 {
    let there = context.with_thicknesses(thicknesses_nm);
    calc_mf(operands, &evaluate_in(&there, operands), false)
}

/// The two points a central difference on variable `k` reaches inside the bounds, and the
/// distance between them.
fn difference_points(
    thicknesses_nm: &[f64],
    k: usize,
    differences: &Differences,
) -> (Vec<f64>, Vec<f64>, f64) {
    let h = differences.step_nm.max(thicknesses_nm[k].abs() * 1e-4);
    let mut plus = thicknesses_nm.to_vec();
    let mut minus = thicknesses_nm.to_vec();
    plus[k] = (thicknesses_nm[k] + h).min(differences.max_nm);
    minus[k] = (thicknesses_nm[k] - h).max(differences.min_nm);
    let distance = plus[k] - minus[k];
    (plus, minus, distance)
}

/// The central-difference Jacobian of the residuals over the free variables, for a merit the
/// analytic rows decline. It costs two evaluations per free variable.
pub fn fd_jacobian(
    context: &Context,
    operands: &[Operand],
    free: &[usize],
    rows: usize,
    differences: &Differences,
) -> Result<Vec<Vec<f64>>, MeritError> {
    if context.cone_active() && !free.is_empty() {
        evaluate_in(context, operands);
    }
    let thicknesses = context.thicknesses_nm();
    let mut out = vec![vec![0.0; free.len()]; rows];
    for (c, &k) in free.iter().enumerate() {
        let (plus, minus, distance) = difference_points(&thicknesses, k, differences);
        let up = residuals_at(context, operands, &plus)?;
        let down = residuals_at(context, operands, &minus)?;
        if distance > 0.0 {
            for (r, row) in out.iter_mut().enumerate() {
                row[c] = (up[r] - down[r]) / distance;
            }
        }
    }
    Ok(out)
}

/// The gradient of the merit over the variables (0 at locked ones): `MF = sqrt(SSR / W)` with
/// `SSR` the sum of the squared residuals, `J` the Jacobian and `W` the normalization of
/// [`calc_mf`], so `grad MF = J^T r / (|r| sqrt(W))`. Where the analytic Jacobian declines a
/// row the gradient is the central difference of the merit itself.
pub fn merit_gradient(
    context: &Context,
    operands: &[Operand],
    free: &[usize],
    differences: &Differences,
) -> Result<Vec<f64>, MeritError> {
    let thicknesses = context.thicknesses_nm();
    let mut gradient = vec![0.0; thicknesses.len()];
    if free.is_empty() {
        return Ok(gradient);
    }
    let evaluation = evaluate_in(context, operands);
    let r = residuals(operands, &evaluation)?;
    let ssr: f64 = r.iter().map(|x| x * x).sum();
    if ssr == 0.0 || r.is_empty() {
        return Ok(gradient);
    }
    let Some(j) = jacobian(context, operands, &evaluation, free)? else {
        let merit_with_held_rays = |thicknesses: &[f64]| {
            let there = context.with_thicknesses(thicknesses);
            there.hold_cone_grids_from(context);
            calc_mf(operands, &evaluate_in(&there, operands), false)
        };
        for &k in free {
            let (plus, minus, distance) = difference_points(&thicknesses, k, differences);
            gradient[k] = if distance <= 0.0 {
                0.0
            } else {
                (merit_with_held_rays(&plus) - merit_with_held_rays(&minus)) / distance
            };
        }
        return Ok(gradient);
    };
    let mut denominator = weight_denominator(operands, &evaluation, false);
    if denominator <= 0.0 {
        denominator = 1.0;
    }
    let scale = 1.0 / (ssr.sqrt() * denominator.sqrt());
    for (c, &k) in free.iter().enumerate() {
        let s: f64 = j.iter().zip(&r).map(|(row, r)| row[c] * r).sum();
        gradient[k] = s * scale;
    }
    Ok(gradient)
}
