use super::{Geometry, Nominal, Polarization, Side, request_error};
use crate::error::MonteCarloError;
use serde::Deserialize;
use tf_design::Design;
use tf_optics::{
    Coefficient, PhaseEvaluator, PhasePoint, PhaseSide, PolarizationChoice,
    chromatic_dispersion_coefficient, delay_wavelengths, delay_wavelengths_with_samples,
    unwrapped_phase_rad,
};

pub(super) type DelaySample = (f64, f64);

pub(super) struct Refinement {
    pub wavelengths: Vec<f64>,
    pub samples: Vec<DelaySample>,
}

#[derive(Clone, Copy, Deserialize)]
enum Response {
    R,
    T,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Quantity {
    Phase,
    Gd,
    Gdd,
    Tod,
    Cdc,
}

impl Quantity {
    fn derivative_order(self) -> i32 {
        match self {
            Self::Phase => 0,
            Self::Gd => 1,
            Self::Gdd | Self::Cdc => 2,
            Self::Tod => 3,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct DelayParameters {
    lambda_start: f64,
    lambda_end: f64,
    response: Response,
    quantity: Quantity,
    reference_nm: Option<f64>,
}

fn polarization(g: Geometry) -> PolarizationChoice {
    match g.polarization {
        Polarization::S => PolarizationChoice::S,
        Polarization::P => PolarizationChoice::P,
        Polarization::Avg => PolarizationChoice::Average,
    }
}

impl DelayParameters {
    fn evaluator(&self, design: &Design, g: Geometry) -> Result<PhaseEvaluator, MonteCarloError> {
        let side = match g.side {
            Side::Front => PhaseSide::Front,
            Side::Back => PhaseSide::Back,
            Side::Total => {
                return Err(request_error(
                    "Group Delay requires the front or back coating.",
                ));
            }
        };
        let response = match self.response {
            Response::R => Coefficient::Reflection,
            Response::T => Coefficient::Transmission,
        };
        Ok(PhaseEvaluator::new(design, side, response, g.theta)?)
    }

    pub(super) fn nominal(
        &self,
        design: &Design,
        g: Geometry,
    ) -> Result<(Vec<f64>, Vec<f64>), MonteCarloError> {
        if self.lambda_start <= 0.0 || self.lambda_end < self.lambda_start {
            return Err(request_error(
                "The wavelengths must be positive and ordered.",
            ));
        }
        let refined = self.refine(design, g, true)?;
        let values = self.on_grid(design, g, &refined.wavelengths, &refined.samples)?;
        Ok((refined.wavelengths, values))
    }

    pub(super) fn values(
        &self,
        design: &Design,
        g: Geometry,
        nominal: &Nominal,
        samples: &[DelaySample],
    ) -> Result<Vec<f64>, MonteCarloError> {
        let mut values = self.on_grid(design, g, &nominal.x, samples)?;
        if matches!(self.quantity, Quantity::Phase) {
            align_phase(&mut values, &nominal.values);
            apply_reference(nominal.phase_reference, &mut values);
        }
        Ok(values)
    }

    pub(super) fn refine(
        &self,
        design: &Design,
        g: Geometry,
        retain_samples: bool,
    ) -> Result<Refinement, MonteCarloError> {
        let evaluator = self.evaluator(design, g)?;
        // Phase unwraps on the full grid. The other quantities can reuse individual points.
        let pol = polarization(g);
        let (wavelengths, samples) = if retain_samples && !matches!(self.quantity, Quantity::Phase)
        {
            delay_wavelengths_with_samples(
                &evaluator,
                pol,
                self.lambda_start,
                self.lambda_end,
                |point| self.read_value(point),
            )
        } else {
            (
                delay_wavelengths(&evaluator, pol, self.lambda_start, self.lambda_end),
                Vec::new(),
            )
        };
        Ok(Refinement {
            wavelengths,
            samples,
        })
    }

    pub(super) fn on_grid(
        &self,
        design: &Design,
        g: Geometry,
        wavelengths: &[f64],
        samples: &[DelaySample],
    ) -> Result<Vec<f64>, MonteCarloError> {
        let evaluator = self.evaluator(design, g)?;
        let pol = polarization(g);
        if matches!(self.quantity, Quantity::Phase) {
            let points: Vec<_> = wavelengths
                .iter()
                .map(|&nm| evaluator.evaluate(nm, pol))
                .collect();
            return Ok(unwrapped_phase_rad(&points, false)
                .into_iter()
                .map(f64::to_degrees)
                .collect());
        }
        // A spread has one value per wavelength. A material knot can have two
        // different one-sided limits for the requested phase derivative.
        let knots = evaluator.derivative_knots_nm(self.quantity.derivative_order());
        // The trial grid is a sorted subset of the shared grid.
        let mut samples = samples.iter().copied().peekable();
        Ok(wavelengths
            .iter()
            .map(|&nm| {
                let saved = samples.next_if(|&(known, _)| known == nm);
                if knots.binary_search_by(|knot| knot.total_cmp(&nm)).is_ok() {
                    return f64::NAN;
                }
                saved.map_or_else(
                    || self.read_value(&evaluator.evaluate(nm, pol)),
                    |(_, value)| value,
                )
            })
            .collect())
    }

    fn read_value(&self, point: &PhasePoint) -> f64 {
        point
            .values
            .as_ref()
            .map_or(f64::NAN, |values| match self.quantity {
                Quantity::Phase => unreachable!("phase is unwrapped as a curve"),
                Quantity::Gd => values.gd_fs,
                Quantity::Gdd => values.gdd_fs2,
                Quantity::Tod => values.tod_fs3,
                Quantity::Cdc => {
                    chromatic_dispersion_coefficient(values.gdd_fs2, point.wavelength_nm)
                }
            })
    }

    pub(super) fn reference_index(&self, wavelengths: &[f64], nominal: &[f64]) -> Option<usize> {
        if !matches!(self.quantity, Quantity::Phase) {
            return None;
        }
        let reference = self.reference_nm.filter(|nm| *nm > 0.0)?;
        wavelengths
            .iter()
            .zip(nominal)
            .enumerate()
            .filter(|(_, (_, phase))| phase.is_finite())
            .min_by(|(_, (a, _)), (_, (b, _))| {
                (*a - reference).abs().total_cmp(&(*b - reference).abs())
            })
            .map(|(index, _)| index)
    }
}

/// Refer every curve to the same sampled wavelength. A trial whose phase is undefined
/// there has no relative phase to compare with the nominal design or the other trials.
pub(super) fn apply_reference(index: Option<usize>, values: &mut [f64]) {
    if let Some(index) = index {
        let offset = values[index];
        for value in values {
            *value -= offset;
        }
    }
}

/// Unwrapping determines a continuous branch up to a whole turn. Choose that turn
/// at the first wavelength each continuous trial segment shares with the nominal
/// design. A hole in the nominal phase leaves the trial's own branch continuous.
fn align_phase(values: &mut [f64], nominal: &[f64]) {
    let mut start = 0;
    for segment in values.split_mut(|value| !value.is_finite()) {
        let anchor = segment
            .iter()
            .zip(nominal.iter().skip(start))
            .find(|(_, reference)| reference.is_finite());
        let offset = anchor.map_or(f64::NAN, |(value, reference)| {
            ((reference - value) / 360.0).round() * 360.0
        });
        for value in segment.iter_mut() {
            *value += offset;
        }
        start += segment.len() + 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_phase_turn_is_aligned_on_each_side_of_a_gap() {
        let nominal = [179.0, 181.0, f64::NAN, -175.0, -172.0];
        let mut trial = [-179.0, -177.0, f64::NAN, 191.0, 195.0];
        align_phase(&mut trial, &nominal);
        assert_eq!(trial[..2], [181.0, 183.0]);
        assert!(trial[2].is_nan());
        assert_eq!(trial[3..], [-169.0, -165.0]);
    }

    #[test]
    fn a_gap_in_only_the_nominal_phase_preserves_the_trial_branch() {
        let nominal = [179.0, 181.0, f64::NAN, -175.0, -172.0];
        let mut trial = [-179.0, -177.0, -171.0, -169.0, -165.0];
        align_phase(&mut trial, &nominal);
        assert_eq!(trial, [181.0, 183.0, 189.0, 191.0, 195.0]);
    }

    #[test]
    fn phase_uses_one_nominal_valid_reference_for_every_trial() {
        let settings = DelayParameters {
            lambda_start: 500.0,
            lambda_end: 502.0,
            response: Response::R,
            quantity: Quantity::Phase,
            reference_nm: Some(501.0),
        };
        let x = [500.0, 501.0, 502.0];
        let mut nominal = [1.0, f64::NAN, 4.0];
        let reference = settings.reference_index(&x, &nominal);
        assert_eq!(reference, Some(0));
        apply_reference(reference, &mut nominal);
        assert_eq!(nominal[0], 0.0);
        assert_eq!(nominal[2], 3.0);
        let mut trial_with_gap = [f64::NAN, 2.0, 6.0];
        apply_reference(reference, &mut trial_with_gap);
        assert!(trial_with_gap.iter().all(|value| value.is_nan()));
        assert_eq!(settings.reference_index(&x, &trial_with_gap), None);
    }
}
