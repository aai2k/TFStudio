use super::{Context, ScoredSide};
use std::collections::HashMap;
use tf_materials::Material;
use tf_optics::{OpticsError, Spectrum, spectrum};
use tmmcore::{GridLayer, GridStack};

impl ScoredSide<'_> {
    /// Sample each material once per band. Reusing the resolved materials avoids rebuilding
    /// the interpolators of tabulated films for each row.
    pub(super) fn grid(self, wavelengths_nm: &[f64]) -> GridStack {
        let mut rows = HashMap::new();
        let mut index = |m: &Material| {
            rows.entry(m as *const Material)
                .or_insert_with(|| m.index_grid(wavelengths_nm))
                .clone()
        };
        let mut layers: Vec<_> = self
            .layers
            .into_iter()
            .filter(|&(_, thickness_nm)| thickness_nm > 0.0)
            .map(|(material, thickness_nm)| GridLayer {
                index: index(material),
                thickness_nm,
            })
            .collect();
        if self.back {
            layers.reverse();
        }
        GridStack {
            incident: index(self.incident),
            substrate: index(self.substrate),
            layers,
        }
    }
}

impl Context {
    pub(super) fn band_spectrum(
        &self,
        wavelengths_nm: &[f64],
        aoi_deg: f64,
    ) -> Result<Spectrum, OpticsError> {
        if self.is_full_system() {
            return spectrum(&self.design, wavelengths_nm, aoi_deg, self.mode);
        }
        if let Some(result) = self.trial_spectrum(wavelengths_nm, aoi_deg)? {
            return Ok(result);
        }
        let grid = self.scored_side().grid(wavelengths_nm);
        Ok(tmmcore::spectrum(wavelengths_nm, &[aoi_deg], &grid)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{NeedleScanSpec, Workers};
    use serde_json::json;
    use std::sync::Arc;
    use tf_design::{Design, Layer, Side, SurfaceMode};

    fn design(mode: SurfaceMode) -> Design {
        let mut d = Design::new("Band");
        d.set_surface_mode(mode);
        d.exit_medium = Some("builtin:SiO2".into());
        let film = json!({
            "id": "TiO2", "formulaNum": -1, "interp": "pchip",
            "tabData": [[400, 2.77344, 0], [550, 2.5166, 0], [700, 2.44678, 0]]
        });
        d.materials
            .get_or_insert_default()
            .insert("test:TiO2".into(), film);
        d.front_layers = vec![
            Layer::new("test:TiO2", 53.0),
            Layer::new("builtin:SiO2", 0.0),
            Layer::new("builtin:Ag", 16.0),
            Layer::new("test:TiO2", 84.0),
        ];
        d.back_layers = vec![
            Layer::new("builtin:MgF2", 92.0),
            Layer::new("builtin:Cr", 7.0),
        ];
        d
    }

    #[test]
    fn resolved_bands_match_the_design_spectrum_across_worker_boundaries() {
        let wavelengths: Vec<_> = (0..135).map(|i| 411.0 + f64::from(i) * 2.0).collect();
        let workers = Workers::for_run(Some(2));
        for mode in [
            SurfaceMode::FrontOnly,
            SurfaceMode::BackOnly,
            SurfaceMode::BothIndependent,
        ] {
            let d = design(mode);
            let ctx = Context::with_workers(&d, workers.clone()).unwrap();
            for angle in [0.0, 37.0] {
                let expected = spectrum(&d, &wavelengths, angle, ctx.mode).unwrap();
                assert_eq!(*ctx.spectrum(&wavelengths, angle).unwrap(), expected);
            }
        }
    }

    fn check_derivatives(ctx: &Context) {
        let at = ctx.indices_at(537.0);
        for angle in [0.0, 1e-12, 37.0] {
            let s = ctx.polarized_point(537.0, angle, false).unwrap();
            let p = ctx.polarized_point(537.0, angle, true).unwrap();
            assert_eq!(Arc::ptr_eq(&s, &p), angle == 0.0);
            let separate = ctx.compute_point(537.0, angle, true, &at).unwrap();
            assert_eq!(
                p.values.map(f64::to_bits),
                separate.values.map(f64::to_bits)
            );
            for (cached, direct) in p.derivatives.iter().zip(&separate.derivatives) {
                let bits = |row: &[f64]| row.iter().map(|x| x.to_bits()).collect::<Vec<_>>();
                assert_eq!(bits(cached), bits(direct));
            }
        }
    }

    #[test]
    fn only_normal_incidence_shares_the_layer_and_needle_derivatives() {
        for (mode, side) in [
            (SurfaceMode::FrontOnly, Side::Front),
            (SurfaceMode::BackOnly, Side::Back),
            (SurfaceMode::BothIndependent, Side::Front),
            (SurfaceMode::Symmetric, Side::Front),
        ] {
            let ctx = Context::new(&design(mode)).unwrap();
            let spec = NeedleScanSpec::for_design(
                ctx.design(),
                side,
                &["builtin:SiO2".into(), "test:TiO2".into()],
                &[0.25, 0.5, 0.75],
                1.0,
            );
            check_derivatives(&ctx);
            check_derivatives(&ctx.with_needles(spec).unwrap());
        }
    }
}
