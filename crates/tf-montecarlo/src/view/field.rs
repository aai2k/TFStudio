use super::{Geometry, Polarization, Side, request_error};
use crate::error::MonteCarloError;
use serde::{Deserialize, Serialize};
use tf_design::{Design, Layer};
use tf_optics::{DesignField, FIELD_SAMPLES_PER_LAYER, FieldPolarization, FieldSide, design_field};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Quantity {
    Amplitude,
    FractionSquared,
    AbsoluteSquared,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Component {
    Total,
    Tangential,
    Normal,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
pub(super) enum DepthUnit {
    #[serde(rename = "nm")]
    Physical,
    #[serde(rename = "OT")]
    Optical,
    #[serde(rename = "QWOT")]
    QuarterWave,
    #[serde(rename = "FWOT")]
    FullWave,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FieldParameters {
    wavelength_nm: f64,
    quantity: Quantity,
    component: Component,
    x_unit: DepthUnit,
    axis_ref_nm: Option<f64>,
}

/// Boundaries and layer presence for the nominal coating, in propagation order.
pub(super) struct FieldAxis {
    pub bounds: Vec<f64>,
    pub unit: DepthUnit,
    pub reference_nm: f64,
    present: Vec<bool>,
}

fn field_side(side: Side) -> Result<FieldSide, MonteCarloError> {
    match side {
        Side::Front => Ok(FieldSide::Front),
        Side::Back => Ok(FieldSide::Back),
        Side::Total => Err(request_error(
            "Electric Field requires the front or back coating.",
        )),
    }
}

fn presence(design: &Design, side: FieldSide) -> Vec<bool> {
    match side {
        FieldSide::Front => design.front_layers.iter().map(Layer::is_present).collect(),
        FieldSide::Back => design
            .back_layers
            .iter()
            .rev()
            .map(Layer::is_present)
            .collect(),
    }
}

impl FieldParameters {
    fn profile(
        &self,
        design: &Design,
        g: Geometry,
    ) -> Result<Option<DesignField>, MonteCarloError> {
        let polarization = match g.polarization {
            Polarization::S => FieldPolarization::S,
            Polarization::P => FieldPolarization::P,
            Polarization::Avg => FieldPolarization::Average,
        };
        Ok(design_field(
            design,
            field_side(g.side)?,
            self.wavelength_nm,
            g.theta,
            polarization,
            self.axis_ref_nm,
            FIELD_SAMPLES_PER_LAYER,
        )?)
    }

    fn readings(&self, field: &DesignField) -> Vec<f64> {
        let profile = field
            .average
            .as_ref()
            .or(field.s.as_ref())
            .or(field.p.as_ref())
            .expect("a computed field has a profile");
        let fractions = match self.component {
            Component::Total => &profile.e2,
            Component::Tangential => &profile.e2_tangential,
            Component::Normal => &profile.e2_normal,
        };
        // The incident amplitude for 1 W/m², using the Electric Field window's
        // convention. Macleod, Thin-Film Optical Filters, Electric Field and
        // Losses in the Admittance Diagram: I = |E|² Re(Y) / 2.
        const EPSILON_0: f64 = 8.854_187_812_8e-12;
        const C_M_PER_S: f64 = 299_792_458.0;
        let index = if field.incident_index > 0.0 {
            field.incident_index
        } else {
            1.0
        };
        let incident_squared = 2.0 / (EPSILON_0 * C_M_PER_S * index);
        let incident_amplitude = incident_squared.sqrt();
        fractions
            .iter()
            .map(|&fraction| {
                if !fraction.is_finite() {
                    return f64::NAN;
                }
                match self.quantity {
                    Quantity::Amplitude => fraction.max(0.0).sqrt() * incident_amplitude,
                    Quantity::FractionSquared => fraction * 100.0,
                    Quantity::AbsoluteSquared => fraction * incident_squared,
                }
            })
            .collect()
    }

    pub(super) fn nominal(
        &self,
        design: &Design,
        geometry: Geometry,
    ) -> Result<(Vec<f64>, Vec<f64>, FieldAxis), MonteCarloError> {
        if self.wavelength_nm <= 0.0 {
            return Err(request_error("The field wavelength must be positive."));
        }
        let field = self.profile(design, geometry)?.ok_or_else(|| {
            request_error("The selected coating has no layers with positive thickness.")
        })?;
        let axis = FieldAxis::new(
            &field,
            self.x_unit,
            presence(design, field_side(geometry.side)?),
        );
        Ok((axis.grid(), self.readings(&field), axis))
    }

    pub(super) fn values(
        &self,
        design: &Design,
        geometry: Geometry,
        axis: &FieldAxis,
    ) -> Result<Vec<f64>, MonteCarloError> {
        let present = presence(design, field_side(geometry.side)?);
        let readings = self
            .profile(design, geometry)?
            .map_or_else(Vec::new, |field| self.readings(&field));
        Ok(axis.align(&present, &readings))
    }
}

impl FieldAxis {
    fn new(field: &DesignField, requested: DepthUnit, present: Vec<bool>) -> Self {
        let unit = if field
            .layers
            .iter()
            .all(|l| l.reference_index.is_finite() && l.reference_index > 0.0)
            && field.reference_nm.is_finite()
            && field.reference_nm > 0.0
        {
            requested
        } else {
            DepthUnit::Physical
        };
        let factor = match unit {
            DepthUnit::Physical | DepthUnit::Optical => 1.0,
            DepthUnit::QuarterWave => 4.0 / field.reference_nm,
            DepthUnit::FullWave => 1.0 / field.reference_nm,
        };
        let mut depth = 0.0;
        let mut bounds = vec![depth];
        for layer in &field.layers {
            let n = if matches!(unit, DepthUnit::Physical) {
                1.0
            } else {
                layer.reference_index
            };
            depth += n * layer.thickness_nm;
            bounds.push(depth * factor);
        }
        Self {
            bounds,
            unit,
            reference_nm: field.reference_nm,
            present,
        }
    }

    fn grid(&self) -> Vec<f64> {
        let mut x = vec![0.0];
        for boundary in self.bounds.windows(2) {
            let [from, to] = [boundary[0], boundary[1]];
            for sample in 1..FIELD_SAMPLES_PER_LAYER {
                let fraction = sample as f64 / FIELD_SAMPLES_PER_LAYER as f64;
                x.push(from + (to - from) * fraction);
            }
            x.push(to);
        }
        x
    }

    /// Sample j of a layer is at the same fractional depth in every trial. A layer that
    /// disappears contributes no values there. An interface sample uses the preceding
    /// layer, as in the field solver, except at the incident boundary.
    fn align(&self, trial_present: &[bool], values: &[f64]) -> Vec<f64> {
        let offsets = trial_present.iter().scan(0, |offset, &present| {
            let start = present.then_some(*offset);
            *offset += usize::from(present) * FIELD_SAMPLES_PER_LAYER;
            Some(start)
        });
        let mut matching_layers = self
            .present
            .iter()
            .zip(offsets)
            .filter_map(|(&nominal_present, start)| nominal_present.then_some(start))
            .peekable();
        // The incident boundary has a sample only if the trial's first layer
        // matches the nominal first layer.
        let mut out = vec![if matches!(matching_layers.peek(), Some(Some(0))) {
            values[0]
        } else {
            f64::NAN
        }];
        for start in matching_layers {
            if let Some(start) = start {
                out.extend_from_slice(&values[start + 1..=start + FIELD_SAMPLES_PER_LAYER]);
            } else {
                out.extend(std::iter::repeat_n(f64::NAN, FIELD_SAMPLES_PER_LAYER));
            }
        }
        out
    }
}
