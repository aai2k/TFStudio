//! Thickness slopes of the measured sample residuals and the PPEF extrema.

use super::{Builder, Operand, RowError};
use crate::ellipsometry_rows::ellipsometric_point_at;
use crate::log_reading::LogUnit;
use crate::measured_rows::{Reading, measured_snapshot, peak_block, peak_to_peak};

type Rows = Result<Option<Vec<Vec<f64>>>, RowError>;

impl Builder<'_> {
    pub(super) fn measured_curve_rows(&self, index: usize) -> Rows {
        let op = &self.operands[index];
        let Some(mut slopes) = self.measured_slopes(op)? else {
            return Ok(None);
        };
        let scale = (op.weight / slopes.len() as f64).sqrt() / self.scales[index];
        slopes
            .iter_mut()
            .flatten()
            .for_each(|value| *value *= scale);
        Ok(Some(slopes))
    }

    pub(super) fn measured_curve_value_slope(
        &self,
        index: usize,
    ) -> Result<Option<Vec<f64>>, RowError> {
        let rms = self.value(index);
        let mut result = self.zeros();
        if rms == 0.0 {
            return Ok(Some(result));
        }
        let Some(slopes) = self.measured_slopes(&self.operands[index])? else {
            return Ok(None);
        };
        let Some(deviations) = &self.evaluation.sample_deviations[index] else {
            return Ok(None);
        };
        let denominator = deviations.len() as f64 * rms;
        for (slope, &deviation) in slopes.iter().zip(deviations) {
            for (result, derivative) in result.iter_mut().zip(slope) {
                *result += deviation * derivative / denominator;
            }
        }
        Ok(Some(result))
    }

    fn measured_slopes(&self, op: &Operand) -> Rows {
        let (snapshot, reading) = measured_snapshot(op)?;
        if reading.channel().is_none() && self.context.is_scanning_needles() {
            // The solver differences the same residuals when there is no analytic slope.
            return Ok(None);
        }
        let points = reading
            .channel()
            .map(|channel| {
                self.context
                    .spectral_points(&snapshot.lambdas, op.aoi_deg, op.pol, channel)
            })
            .transpose()?;
        let mut slopes = Vec::with_capacity(snapshot.lambdas.len());
        for (i, &lambda) in snapshot.lambdas.iter().enumerate() {
            let slope = if let Reading::Ellipsometric(quantity) = reading {
                let Some((_, slope)) = ellipsometric_point_at(self.context, op, quantity, lambda)?
                else {
                    return Ok(None);
                };
                self.over_free(&slope)
            } else if let Some(points) = &points {
                let (value, slope) = points.point(i)?;
                let k = if matches!(reading, Reading::Decibel) {
                    db_slope(value)
                } else {
                    1.0
                };
                self.over_free(&slope).into_iter().map(|d| k * d).collect()
            } else {
                return Ok(None);
            };
            slopes.push(slope);
        }
        if reading.level_free(snapshot) {
            for column in 0..self.n_free() {
                let mean =
                    slopes.iter().map(|slope| slope[column]).sum::<f64>() / slopes.len() as f64;
                slopes.iter_mut().for_each(|slope| slope[column] -= mean);
            }
        }
        Ok(Some(slopes))
    }

    pub(super) fn peak_to_peak_slope(&self, op: &Operand) -> Result<Option<Vec<f64>>, RowError> {
        if self.context.cone_active() {
            return Ok(None);
        }
        let Some(id) = op.ref_id.as_deref() else {
            return Ok(None);
        };
        let direct = self.index_of_id.get(id).map(|&index| &self.operands[index]);
        let Some(block) = peak_block(id, direct, self.operands) else {
            return Ok(None);
        };
        let Some(snapshot) = &block.measured else {
            return Ok(None);
        };
        let peak = peak_to_peak(self.context, Some(&block))?;
        if peak.value == 0.0 {
            return Ok(Some(self.zeros()));
        }
        let at = |index| {
            self.context.point(
                snapshot.lambdas[index],
                block.aoi_deg,
                block.pol,
                peak.channel,
            )
        };
        let (low, d_low) = at(peak.low)?;
        let (high, d_high) = at(peak.high)?;
        // EF = target dB minus design dB. The spread is the high EF less the low EF.
        Ok(Some(
            self.free
                .iter()
                .map(|&column| db_slope(low) * d_low[column] - db_slope(high) * d_high[column])
                .collect(),
        ))
    }
}

fn db_slope(fraction: f64) -> f64 {
    let unit = LogUnit::Decibel;
    unit.slope_over_sigma(fraction) * unit.sigma()
}
