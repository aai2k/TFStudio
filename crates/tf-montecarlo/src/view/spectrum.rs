use super::{Geometry, MAX_SPECTRAL_POINTS, Polarization, request_error};
use crate::error::MonteCarloError;
use crate::run::{SpectrumReading, spectrum_curve};
use serde::Deserialize;
use tf_design::Design;
use tf_merit::LogUnit;
use tf_optics::{wavelength_grid_up_to, wavenumber_grid};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SpectrumParameters {
    #[serde(rename = "char")]
    quantity: char,
    lambda_start: f64,
    lambda_end: f64,
    lambda_step: f64,
    even_in: Option<String>,
    wavenumber_step: Option<f64>,
    #[serde(default)]
    y_scale: SpectrumScale,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum SpectrumScale {
    #[default]
    Percent,
    Fraction,
    #[serde(rename = "dB")]
    Decibel,
    #[serde(rename = "OD")]
    Density,
}

impl SpectrumParameters {
    pub(super) fn grid(&self) -> Result<Vec<f64>, MonteCarloError> {
        if self.lambda_start <= 0.0 || self.lambda_end < self.lambda_start {
            return Err(request_error(
                "The wavelengths must be positive and ordered.",
            ));
        }
        if !matches!(self.quantity, 'R' | 'T' | 'A') {
            return Err(request_error("The spectral quantity must be R, T or A."));
        }
        if matches!(self.y_scale, SpectrumScale::Density) && self.quantity != 'T' {
            return Err(request_error(
                "Optical density is only defined for transmittance.",
            ));
        }
        if self.even_in.as_deref() == Some("wavenumber") {
            return Ok(wavenumber_grid(
                self.lambda_start,
                self.lambda_end,
                self.wavenumber_step.unwrap_or(100.0),
                MAX_SPECTRAL_POINTS,
            )?);
        }
        Ok(wavelength_grid_up_to(
            self.lambda_start,
            self.lambda_end,
            self.lambda_step,
            MAX_SPECTRAL_POINTS,
        )?)
    }

    pub(super) fn values(
        &self,
        design: &Design,
        g: Geometry,
        x: &[f64],
    ) -> Result<Vec<f64>, MonteCarloError> {
        let pol = match g.polarization {
            Polarization::S => "s",
            Polarization::P => "p",
            Polarization::Avg => "avg",
        };
        let reading = SpectrumReading {
            theta_deg: g.theta,
            mode: g.side.into(),
            polarization: pol,
            quantity: self.quantity,
        };
        Ok(spectrum_curve(design, x, reading)?
            .into_iter()
            .map(|value| self.ordinate(value))
            .collect())
    }

    fn ordinate(&self, value: f64) -> f64 {
        let unit = match self.y_scale {
            SpectrumScale::Percent => return value * 100.0,
            SpectrumScale::Fraction => return value,
            SpectrumScale::Decibel => LogUnit::Decibel,
            SpectrumScale::Density => LogUnit::Density,
        };
        // Absorptance is a difference of powers near 1. Match Optical
        // Evaluation in omitting round-off residue on a logarithmic scale.
        let floor = if self.quantity == 'A' {
            100.0 * f64::EPSILON
        } else {
            0.0
        };
        if value.is_finite() && value > floor {
            unit.unclamped_value(value)
        } else {
            f64::NAN
        }
    }
}
