//! A measured Ψ and Δ pair reads the same front coating, angle and ordered
//! wavelength grid. Share the kernel results within one thickness trial.
//! Keep Δ in the kernel convention until each row reads its own sign.

use super::{Context, SpectrumKey};
use crate::error::RowError;
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use tf_optics::{COATING_BATCH_SAMPLES, with_coating_grid};
use tmmcore::{
    EllipsometryJacobianSpectrum, EllipsometryOptions, EllipsometrySpectrum, GridValues,
    SpectralStack, TmmError, ellipsometry_jacobian_spectrum, ellipsometry_spectrum,
};

type ResultSlot<T> = OnceLock<Result<Arc<T>, RowError>>;

#[derive(Default)]
struct Band {
    angles: ResultSlot<EllipsometrySpectrum>,
    slopes: ResultSlot<EllipsometryJacobianSpectrum>,
}

#[derive(Default)]
pub(super) struct Bands {
    bands: HashMap<SpectrumKey, Arc<Band>>,
    samples: usize,
}

impl Context {
    /// Bound temporary material and derivative tables for long measured curves.
    pub(crate) fn measured_chunks<'a>(
        &self,
        wavelengths: &'a [f64],
    ) -> std::slice::Chunks<'a, f64> {
        wavelengths.chunks((COATING_BATCH_SAMPLES / (self.front.len() + 2)).max(1))
    }

    fn measured_band(&self, wavelengths: &[f64], angle: f64) -> Arc<Band> {
        let key = (
            angle.to_bits(),
            wavelengths.iter().map(|x| x.to_bits()).collect(),
        );
        let mut cache = self.ellipsometry.lock().unwrap();
        if let Some(band) = cache.bands.get(&key) {
            return band.clone();
        }
        let samples = wavelengths.len() * (self.front.len() + 2);
        let band = Arc::new(Band::default());
        // A fit with few free films still gets both full Jacobians from the
        // kernel. Release excess batches as soon as the row has read them.
        if cache.samples + samples <= COATING_BATCH_SAMPLES {
            cache.samples += samples;
            cache.bands.insert(key, band.clone());
        }
        band
    }

    fn front_grid<T>(
        &self,
        wavelengths: &[f64],
        angle: f64,
        derivatives: bool,
        solve: impl FnOnce(
            &SpectralStack<'_>,
            &[f64],
            EllipsometryOptions<GridValues<'_, f64>>,
        ) -> Result<T, TmmError>,
    ) -> Result<Arc<T>, RowError> {
        let mut side = self.coating(false);
        if !derivatives {
            side.layers.retain(|&(_, d)| d > 0.0);
        }
        let options = EllipsometryOptions {
            angle_deg: GridValues::Constant(angle),
            ..Default::default()
        };
        with_coating_grid(
            side.incident,
            side.substrate,
            side.layers,
            wavelengths,
            |stack| solve(stack, wavelengths, options),
        )
        .map(Arc::new)
        .map_err(|error| RowError::Optics(error.to_string()))
    }

    pub(crate) fn measured_angles(
        &self,
        wavelengths: &[f64],
        angle: f64,
    ) -> Result<Arc<EllipsometrySpectrum>, RowError> {
        self.measured_band(wavelengths, angle)
            .angles
            .get_or_init(|| self.front_grid(wavelengths, angle, false, ellipsometry_spectrum))
            .clone()
    }

    pub(crate) fn measured_angle_slopes(
        &self,
        wavelengths: &[f64],
        angle: f64,
    ) -> Result<Arc<EllipsometryJacobianSpectrum>, RowError> {
        self.measured_band(wavelengths, angle)
            .slopes
            .get_or_init(|| {
                self.front_grid(wavelengths, angle, true, ellipsometry_jacobian_spectrum)
            })
            .clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::{Design, Layer};

    #[test]
    fn pairs_share_only_the_same_trial_angle_and_ordered_grid() {
        let mut d = Design::new("Coating");
        d.front_layers = vec![Layer::new("builtin:Ag", 20.0)];
        let ctx = Context::new(&d).unwrap();
        let grid = &[520.0, 620.0, 700.0];
        let first = ctx.measured_angles(grid, 63.0).unwrap();
        assert!(Arc::ptr_eq(
            &first,
            &ctx.measured_angles(grid, 63.0).unwrap()
        ));
        assert!(!Arc::ptr_eq(
            &first,
            &ctx.measured_angles(grid, 73.0).unwrap()
        ));
        let derivative = ctx.measured_angle_slopes(grid, 63.0).unwrap();
        assert!(Arc::ptr_eq(
            &derivative,
            &ctx.measured_angle_slopes(grid, 63.0).unwrap()
        ));
        let other = ctx
            .measured_angle_slopes(&[700.0, 520.0, 620.0], 63.0)
            .unwrap();
        assert_eq!(other.psi_deg[0], derivative.psi_deg[2]);
        let next = ctx.with_thicknesses(&[25.0]);
        assert_ne!(
            next.measured_angles(grid, 63.0).unwrap().psi_deg,
            first.psi_deg
        );
        assert_ne!(
            next.measured_angle_slopes(grid, 63.0).unwrap().d_psi_dd,
            derivative.d_psi_dd
        );
    }

    #[test]
    fn a_long_curve_releases_excess_derivative_tables() {
        let mut d = Design::new("Coating");
        d.front_layers = vec![Layer::new("builtin:SiO2", 60.0); 62];
        let ctx = Context::new(&d).unwrap();
        let mut wavelengths = vec![520.0; COATING_BATCH_SAMPLES / 64];
        wavelengths.push(621.0);
        let mut batches = ctx.measured_chunks(&wavelengths);
        let first = batches.next().unwrap();
        let last = batches.next().unwrap();
        assert_eq!(last, &[621.0]);
        let held = ctx.measured_band(first, 62.0);
        assert!(Arc::ptr_eq(&held, &ctx.measured_band(first, 62.0)));
        assert_eq!(
            Arc::strong_count(&ctx.measured_angle_slopes(last, 62.0).unwrap()),
            1
        );
    }
}
