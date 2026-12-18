//! Finite needle trials score the actual split coating, including the minimum
//! thickness of each half of a split layer. A slope at zero can rank the
//! sites differently from a finite insertion.

use super::{Context, SpectrumKey};
use crate::{
    MeritError, NeedleScanSpec, Operand, Workers, analytic_scan_available, calc_omf, evaluate_in,
};
use std::sync::Arc;
use tf_optics::{COATING_BATCH_SAMPLES, PlateTrials};

impl Context {
    /// A finite scan can give each worker a separate trial when the grids
    /// of the complete part fit the same sample budget as a coating batch.
    /// Keep material-level parallelism for larger grids and adaptive cones.
    pub fn parallel_needle_sites(&self, operands: &[Operand]) -> bool {
        if analytic_scan_available(self) || self.cone_active() {
            return false;
        }
        let evaluation = evaluate_in(self, operands);
        // A split adds two layers to the coating, with three bounding media.
        let width = self.front.len() + self.back.len() + 5;
        let spectra = self.spectra.lock().unwrap();
        let samples: usize = spectra.keys().map(|key| key.1.len()).sum();
        !evaluation.has_errors() && samples > 0 && samples <= COATING_BATCH_SAMPLES / width
    }

    /// Optical merits at the original design and at every finite insertion,
    /// returned in descriptor order regardless of the number of workers.
    pub fn finite_needle_merits(
        &self,
        operands: &[Operand],
        spec: &NeedleScanSpec,
        delta_nm: f64,
        workers: &Workers,
    ) -> Result<(f64, Vec<f64>), MeritError> {
        let base = calc_omf(operands, &evaluate_in(self, operands));
        let bands = self.fixed_bands(spec);
        let score = |i: usize| -> Result<f64, MeritError> {
            let design = spec.insert(&self.design, &spec.descriptors[i], delta_nm);
            let mut trial = Context::new(&design)?;
            let spectra = trial.spectra.get_mut().unwrap();
            for (key, band) in &bands {
                if let Ok(Some(spectrum)) = band.evaluate(design.layers(spec.side)) {
                    spectra.insert(key.clone(), Arc::new(spectrum));
                }
            }
            Ok(calc_omf(operands, &evaluate_in(&trial, operands)))
        };
        let count = spec.descriptors.len();
        let merits = match workers.map(count, 1, score) {
            Some(results) => results.into_iter().collect::<Result<Vec<_>, _>>()?,
            None => (0..count).map(score).collect::<Result<Vec<_>, _>>()?,
        };
        Ok((base, merits))
    }

    /// Only prepare collimated grids actually read by the base design. New
    /// wavelengths, cone rays and oversized bands retain the ordinary evaluator.
    fn fixed_bands(&self, spec: &NeedleScanSpec) -> Vec<(SpectrumKey, PlateTrials)> {
        if analytic_scan_available(self) || self.cone_active() || spec.descriptors.len() < 2 {
            return Vec::new();
        }
        let mut budget = COATING_BATCH_SAMPLES;
        let width = self.front.len() + self.back.len() + spec.candidates.len() + 3;
        let mut bands = Vec::new();
        for key in self.spectra.lock().unwrap().keys() {
            let count = key.1.len();
            // Single-point searches can move to a new wavelength on every trial.
            if count < 2 || count > budget / width {
                continue;
            }
            let wavelengths: Vec<_> = key.1.iter().copied().map(f64::from_bits).collect();
            if let Ok(band) = PlateTrials::new(
                &self.design,
                spec.side,
                &spec.candidates,
                &wavelengths,
                f64::from_bits(key.0),
            ) {
                budget -= width * count;
                bands.push((key.clone(), band));
            }
        }
        bands
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tf_design::{Design, Layer};

    #[test]
    fn large_total_grids_keep_material_level_parallelism() {
        let mut design = Design::new("Plate");
        design.front_layers.push(Layer::new("builtin:MgF2", 90.0));
        design.set_ignore_other_side(false);
        let allowed = |points: usize| {
            let row = Operand::from_value(&json!({
                "type":"RGT", "id":"r", "enabled":true, "weight":1, "aoi":45,
                "lambdaStart":500, "lambdaEnd":600, "target":0, "rampPoints":points,
            }));
            Context::new(&design).unwrap().parallel_needle_sites(&[row])
        };
        assert!(allowed(101));
        assert!(!allowed(COATING_BATCH_SAMPLES / 6 + 1));
    }
}
