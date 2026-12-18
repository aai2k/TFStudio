//! Share optical inputs across thickness trials. A new design or layer sequence starts
//! a new Context and cannot see the previous stack's bands.

use super::{Context, SpectrumKey};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use tf_optics::{OpticsError, Spectrum};
use tmmcore::{
    GridStack, GridValues, Layer, PreparedRtaSpectrum, RtaOptions, Stack, prepare_rta_spectrum,
};

// About 1 MiB of sample data per material sequence. Deep keeps up to 16 sequences
// per worker. Oversized grids still run through the ordinary spectrum call.
const MAX_SAMPLES: usize = 64 * 1024;

#[derive(Default)]
struct Cache {
    bands: HashMap<SpectrumKey, Arc<PreparedRtaSpectrum>>,
    samples: usize,
}

#[derive(Default)]
pub(super) struct TrialBands {
    shared: OnceLock<Arc<Mutex<Cache>>>,
    thicknesses: OnceLock<Option<Vec<f64>>>,
}

impl TrialBands {
    /// Only with_thicknesses creates a shared cache. One-off reads keep using their
    /// existing per-evaluation results, and each trial owns its thickness vector.
    pub(super) fn share(&self) -> Self {
        Self {
            shared: OnceLock::from(self.shared.get_or_init(Arc::default).clone()),
            thicknesses: OnceLock::new(),
        }
    }
}

impl Context {
    fn trial_thicknesses(&self) -> Option<Vec<f64>> {
        let back = self.surface_mode == "back_only";
        let layers = if back { &self.back } else { &self.front };
        // The ordinary grid omits inactive layers before sampling their materials.
        // Never reuse a grid with a different set of active films.
        if !layers.iter().all(|l| l.thickness_nm > 0.0) {
            return None;
        }
        let mut values: Vec<_> = layers.iter().map(|l| l.thickness_nm).collect();
        if back {
            values.reverse();
        }
        Some(values)
    }

    pub(super) fn trial_spectrum(
        &self,
        wavelengths_nm: &[f64],
        angle_deg: f64,
    ) -> Result<Option<Spectrum>, OpticsError> {
        let Some(shared) = self.trial_bands.shared.get() else {
            return Ok(None);
        };
        // Peak and crossing searches probe new single wavelengths at each step.
        if wavelengths_nm.len() < 2 {
            return Ok(None);
        }
        let Some(thick) = self
            .trial_bands
            .thicknesses
            .get_or_init(|| self.trial_thicknesses())
        else {
            return Ok(None);
        };
        let Some(band) = prepared_band(shared, wavelengths_nm, angle_deg, thick.len(), || {
            self.scored_side().grid(wavelengths_nm)
        })?
        else {
            return Ok(None);
        };
        let result = band.evaluate(thick)?;
        Ok(Some(Spectrum {
            s: result.s,
            p: result.p,
        }))
    }
}

fn prepared_band(
    shared: &Mutex<Cache>,
    wavelengths_nm: &[f64],
    angle_deg: f64,
    layer_count: usize,
    grid: impl FnOnce() -> GridStack,
) -> Result<Option<Arc<PreparedRtaSpectrum>>, OpticsError> {
    // Layer indices, both media and the wavelengths with their bitwise key.
    let samples = (layer_count + 3).saturating_mul(wavelengths_nm.len());
    if samples > MAX_SAMPLES {
        return Ok(None);
    }
    let key = (
        angle_deg.to_bits(),
        wavelengths_nm.iter().map(|v| v.to_bits()).collect(),
    );
    {
        let cache = shared.lock().unwrap();
        if let Some(band) = cache.bands.get(&key) {
            return Ok(Some(band.clone()));
        }
        if cache.samples + samples > MAX_SAMPLES {
            return Ok(None);
        }
    }
    // Sample and solve outside the lock. Other workers can be scoring the same
    // stack with different thicknesses or preparing separate wavelength chunks.
    let band = Arc::new(prepare(&grid(), wavelengths_nm, angle_deg)?);
    let mut cache = shared.lock().unwrap();
    if cache.samples + samples <= MAX_SAMPLES && !cache.bands.contains_key(&key) {
        cache.bands.insert(key, band.clone());
        cache.samples += samples;
    }
    Ok(Some(band))
}

fn prepare(
    grid: &GridStack,
    wavelengths_nm: &[f64],
    angle_deg: f64,
) -> Result<PreparedRtaSpectrum, OpticsError> {
    let layers: Vec<_> = grid
        .layers
        .iter()
        .map(|layer| Layer {
            index: GridValues::Samples(&layer.index),
            thickness_nm: layer.thickness_nm,
        })
        .collect();
    let stack = Stack {
        incident: GridValues::Samples(&grid.incident),
        substrate: GridValues::Samples(&grid.substrate),
        layers: &layers,
    };
    let options = RtaOptions {
        angle_deg: GridValues::Constant(angle_deg),
        ..Default::default()
    };
    Ok(prepare_rta_spectrum(&stack, wavelengths_nm, options)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::{Design, Layer};

    fn base() -> Context {
        let mut design = Design::new("Trials");
        design.front_layers = vec![Layer::new("builtin:SiO2", 80.0)];
        Context::new(&design).unwrap()
    }

    #[test]
    fn only_trials_share_fixed_inputs_and_each_trial_solves_again() {
        let root = base();
        let wavelengths = [450.0, 550.0, 650.0];
        let initial = root.spectrum(&wavelengths, 45.0).unwrap();
        assert!(root.trial_bands.shared.get().is_none());
        let first = root.with_thicknesses(&[110.0]);
        let changed = first.spectrum(&wavelengths, 45.0).unwrap();
        assert_ne!(initial.s, changed.s);
        let shared = root.trial_bands.shared.get().unwrap();
        let saved = || {
            shared
                .lock()
                .unwrap()
                .bands
                .values()
                .next()
                .unwrap()
                .clone()
        };
        let band = saved();
        let next = first.with_thicknesses(&[80.0]);
        assert!(Arc::ptr_eq(shared, next.trial_bands.shared.get().unwrap()));
        assert_eq!(next.spectrum(&wavelengths, 45.0).unwrap(), initial);
        assert!(Arc::ptr_eq(&band, &saved()));
        assert_eq!(shared.lock().unwrap().bands.len(), 1);
        next.spectrum(&wavelengths, 0.0).unwrap();
        next.spectrum(&[450.0, 555.0, 650.0], 45.0).unwrap();
        assert_eq!(shared.lock().unwrap().bands.len(), 3);
    }

    #[test]
    fn changing_probes_and_failed_inputs_do_not_fill_the_cache() {
        let trial = base().with_thicknesses(&[75.0]);
        for wavelength in [512.0, 512.5, 512.25] {
            trial.spectrum(&[wavelength], 5.0).unwrap();
        }
        assert!(trial.spectrum(&[440.0, 555.0], f64::NAN).is_err());
        trial
            .with_thicknesses(&[0.0])
            .spectrum(&[440.0, 555.0], 5.0)
            .unwrap();
        let shared = trial.trial_bands.shared.get().unwrap();
        assert!(shared.lock().unwrap().bands.is_empty());
        let wavelengths = [440.0, 555.0];
        let expected = base()
            .with_thicknesses(&[75.0])
            .spectrum(&wavelengths, 5.0)
            .unwrap();
        shared.lock().unwrap().samples = MAX_SAMPLES;
        assert_eq!(trial.spectrum(&wavelengths, 5.0).unwrap(), expected);
        assert!(shared.lock().unwrap().bands.is_empty());
    }
}
