//! Finite changes to one coating. Only the passes through the other coating
//! are invariant. The complete plate is still combined for each trial
//! (Macleod, 5th ed., Eqs. 2.165 and 2.169, pp. 61-63).

use super::{
    IndexRows, OpticsError, Stacks, SubstratePass, empty_spectrum, internal_spectrum, push_plates,
    visit_spectra,
};
use std::collections::HashMap;
use tf_design::{Design, Layer, Side};
use tmmcore::{Complex64, GridLayer, GridStack, Spectrum};

enum Fixed {
    Front {
        forward: Spectrum,
        reverse: Spectrum,
    },
    Back(Spectrum),
}

/// One collimated band of a plate with one coating free to change. Materials
/// and substrate paths belong to this design, angle and wavelength grid.
pub struct PlateTrials {
    wavelengths_nm: Vec<f64>,
    angle_deg: f64,
    indices: HashMap<String, Vec<Complex64>>,
    incident: Vec<Complex64>,
    substrate: Vec<Complex64>,
    slabs: Vec<SubstratePass>,
    fixed: Fixed,
}

impl PlateTrials {
    /// Sample the original materials and any additional insertion materials.
    pub fn new(
        design: &Design,
        varying: Side,
        candidates: &[String],
        wavelengths_nm: &[f64],
        angle_deg: f64,
    ) -> Result<Self, OpticsError> {
        let mut rows = IndexRows {
            design,
            wavelengths_nm,
            made: HashMap::new(),
        };
        let stacks = Stacks::from_rows(&mut rows)?;
        for id in candidates {
            if !rows.made.contains_key(id) {
                rows.of(id)?;
            }
        }
        let slabs = stacks.slabs(design, wavelengths_nm, angle_deg);
        let (fixed, incident, substrate) = match varying {
            Side::Front => {
                let back = internal_spectrum(wavelengths_nm, &slabs, &stacks.inner_back_pass())?;
                (Fixed::Back(back), stacks.incident, stacks.substrate)
            }
            Side::Back => {
                let forward =
                    tmmcore::spectrum(wavelengths_nm, &[angle_deg], &stacks.front_pass())?;
                let reverse = internal_spectrum(wavelengths_nm, &slabs, &stacks.reverse_pass())?;
                (
                    Fixed::Front { forward, reverse },
                    stacks.substrate,
                    stacks.exit,
                )
            }
        };
        Ok(Self {
            wavelengths_nm: wavelengths_nm.to_vec(),
            angle_deg,
            indices: rows.made,
            incident,
            substrate,
            slabs,
            fixed,
        })
    }

    /// The complete Total spectrum for a replacement coating in design order.
    /// A material outside the sampled set requires a fresh spectrum.
    pub fn evaluate(&self, layers: &[Layer]) -> Result<Option<Spectrum>, OpticsError> {
        let mut grid = GridStack {
            incident: self.incident.clone(),
            substrate: self.substrate.clone(),
            layers: Vec::with_capacity(layers.len()),
        };
        for layer in layers.iter().filter(|l| l.is_present()) {
            let Some(index) = self.indices.get(layer.material.as_deref().unwrap_or("")) else {
                return Ok(None);
            };
            grid.layers.push(GridLayer {
                index: index.clone(),
                thickness_nm: layer.thickness_nm(),
            });
        }
        let wavelengths = &self.wavelengths_nm;
        let mut out = empty_spectrum(wavelengths.len());
        let push = |s, p| push_plates(&mut out, s, p);
        match &self.fixed {
            Fixed::Back(back) => {
                let forward = tmmcore::spectrum(wavelengths, &[self.angle_deg], &grid)?;
                grid.layers.reverse();
                std::mem::swap(&mut grid.incident, &mut grid.substrate);
                let reverse = internal_spectrum(wavelengths, &self.slabs, &grid)?;
                visit_spectra(&self.slabs, &forward, &reverse, back, push);
            }
            Fixed::Front { forward, reverse } => {
                let back = internal_spectrum(wavelengths, &self.slabs, &grid)?;
                visit_spectra(&self.slabs, forward, reverse, &back, push);
            }
        }
        Ok(Some(out))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{EvalMode, spectrum};
    use serde_json::json;

    #[test]
    fn both_plate_directions_match_full_solves_with_an_absorbing_substrate() {
        let mut plate = Design::new("Tinted glass");
        plate.materials.get_or_insert_default().insert(
            "glass".into(),
            json!({"id":"glass", "formulaNum":-1, "tabData":[[400,1.52,0.00001],[800,1.51,0.00002]]}),
        );
        plate.substrate.material = "glass".into();
        plate.front_layers = vec![
            Layer::new("builtin:Ag", 7.0),
            Layer::new("builtin:TiO2", 54.0),
        ];
        plate.back_layers = vec![
            Layer::new("builtin:SiO2", 99.0),
            Layer::new("builtin:MgF2", 42.0),
        ];
        let grid = [415.0, 490.0, 510.0, 578.0, 635.0];
        let candidate = "builtin:Al2O3";
        for side in [Side::Front, Side::Back] {
            for angle in [0.0, 45.0, 88.0] {
                let trials =
                    PlateTrials::new(&plate, side, &[candidate.into()], &grid, angle).unwrap();
                for layer in 0..2 {
                    let trial = plate.with_needle_inside(side, layer, 0.3, candidate, 0.5);
                    let actual = trials.evaluate(trial.layers(side)).unwrap().unwrap();
                    let expected = spectrum(&trial, &grid, angle, EvalMode::Total).unwrap();
                    assert_eq!(actual, expected);
                }
                let other = plate.with_needle(side, 0, "builtin:Cr", 0.5);
                assert!(trials.evaluate(other.layers(side)).unwrap().is_none());
            }
        }
    }
}
