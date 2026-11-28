//! Phase, group delay, GDD, TOD and group index of a slab of one bulk material at normal
//! incidence.
//!
//! The light crosses the slab once, so its phase is `-omega n d / c` with `n` the real part of
//! the index and `d` the thickness; GD, GDD and TOD are the derivatives of that phase in the
//! angular frequency, taken of `n(omega)` through the jet of the index in `omega`:
//!
//! - `GD  = (d/c) (n + omega n')`, which is the group index times `d / c`,
//! - `GDD = (d/c) (2 n' + omega n'')`,
//! - `TOD = (d/c) (3 n'' + omega n''')`,
//!
//! the primes being derivatives in `omega`. A slab so absorbing that its direct pulse is gone
//! (`2 pi k d / lambda` beyond 50) has no value.

use crate::delays::{chromatic_dispersion_coefficient, knot_grid};
use crate::dispersion::index_jet;
use std::collections::HashSet;
use tf_materials::{KnotSide, Material, ModelPart};
use tmmcore::{C_NM_PER_FS, omega_from_wavelength_nm};

/// The optical depth beyond which no direct pulse remains for a delay to describe: the
/// intensity transmitted is below `exp(-100)`.
const MAX_OPTICAL_DEPTH: f64 = 50.0;

/// Why a wavelength has no value.
#[derive(Clone, Debug, PartialEq)]
pub enum SlabRefusal {
    /// The material has no third-order derivatives of n there.
    NoDerivatives,
    /// The direct pulse is extinguished at this thickness.
    Extinguished,
}

/// The values at one wavelength of a slab.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SlabValues {
    pub phase_rad: f64,
    pub gd_fs: f64,
    pub gdd_fs2: f64,
    pub tod_fs3: f64,
    pub group_index: f64,
}

/// One wavelength of a slab, with the model the material was read with.
#[derive(Clone, Debug, PartialEq)]
pub struct SlabPoint {
    pub wavelength_nm: f64,
    pub values: Result<SlabValues, SlabRefusal>,
    /// The wavelength is outside the data the material states: its end value is held or a
    /// formula extrapolated. False for a wavelength with no value.
    pub outside_range: bool,
    /// The English line naming the models of n and k, `Unavailable` where there are none.
    pub model: String,
    pub model_parts: Option<(ModelPart, ModelPart)>,
    /// The model of n alone.
    pub phase_model: String,
    /// The lowest order of derivative of n a table makes discontinuous here.
    pub phase_continuous_order: i32,
    /// `log10` of the intensity that gets through the slab's own absorption, once.
    pub log10_internal_transmission: Option<f64>,
    /// The thickness at which the direct pulse is gone, mm; none for a material that does not
    /// absorb.
    pub maximum_thickness_mm: Option<f64>,
}

/// The values of `material` as a slab `thickness_mm` thick at `wavelength_nm`, with the one side
/// of a table knot `side` names where the wavelength is on one.
pub fn slab_point(
    material: &Material,
    wavelength_nm: f64,
    thickness_mm: f64,
    side: Option<KnotSide>,
) -> SlabPoint {
    let jet = index_jet(material, wavelength_nm, side);
    let model = material.model_at(wavelength_nm, side);
    let available = jet.is_some();
    let phase_continuous_order = if available {
        material.phase_continuous_order_at(wavelength_nm, side)
    } else {
        // A material that could not be differentiated is no smoother than a PCHIP n.
        i32::from(matches!(model.n, ModelPart::Table(tf_materials::Interpolation::Pchip)))
    };
    let base = |values, outside_range, depth: Option<f64>, maximum: Option<f64>| SlabPoint {
        wavelength_nm,
        values,
        outside_range,
        model: if available { model.name() } else { "Unavailable".to_string() },
        model_parts: available.then(|| (model.n.clone(), model.k.clone())),
        phase_model: if available { model.n.name() } else { "Unavailable".to_string() },
        phase_continuous_order,
        log10_internal_transmission: depth,
        maximum_thickness_mm: maximum,
    };
    let Some(jet) = jet else {
        return base(Err(SlabRefusal::NoDerivatives), false, None, None);
    };
    let outside_range = !jet.in_range;
    let d = jet.jet.derivatives();
    let (n, k) = (d[0].re, d[0].im.max(0.0));
    let omega = omega_from_wavelength_nm(wavelength_nm);
    let distance_nm = thickness_mm * 1e6;
    let distance_over_c = distance_nm / C_NM_PER_FS;
    let optical_depth = 2.0 * std::f64::consts::PI * k * distance_nm / wavelength_nm;
    let log10_transmission = -2.0 * optical_depth / std::f64::consts::LN_10;
    let maximum_thickness_mm = (k > 0.0)
        .then(|| MAX_OPTICAL_DEPTH * wavelength_nm / (2.0 * std::f64::consts::PI * k * 1e6));
    if optical_depth > MAX_OPTICAL_DEPTH {
        // A wavelength with no value is not marked as outside the data, as the window has it.
        return base(Err(SlabRefusal::Extinguished), false, Some(log10_transmission), maximum_thickness_mm);
    }
    let (first, second, third) = (d[1].re, d[2].re, d[3].re);
    base(
        Ok(SlabValues {
            phase_rad: -distance_over_c * omega * n,
            gd_fs: distance_over_c * (n + omega * first),
            gdd_fs2: distance_over_c * (2.0 * first + omega * second),
            tod_fs3: distance_over_c * (3.0 * second + omega * third),
            group_index: n + omega * first,
        }),
        outside_range,
        Some(log10_transmission),
        maximum_thickness_mm,
    )
}

/// The one-sided values at a table knot, `[left, right]` for each quantity.
#[derive(Clone, Debug, PartialEq)]
pub struct SlabKnot {
    pub index: usize,
    pub wavelength_nm: f64,
    pub gd_fs: [f64; 2],
    pub gdd_fs2: [f64; 2],
    pub tod_fs3: [f64; 2],
    pub cdc_fs_per_nm: [f64; 2],
}

/// A slab over a range of wavelengths.
#[derive(Clone, Debug, PartialEq)]
pub struct SlabSpectrum {
    pub wavelengths_nm: Vec<f64>,
    pub points: Vec<SlabPoint>,
    pub knot_samples: Vec<SlabKnot>,
    pub model: String,
    pub phase_model: String,
    /// The lowest order over the wavelengths; 0 where there is none.
    pub phase_continuous_order: i32,
}

/// 2000 steps over the range, never finer than 0.2 nm, the last sample on the range's end.
fn sample_wavelengths(start: f64, end: f64) -> Vec<f64> {
    let (low, high) = (start.min(end), start.max(end));
    let spacing = 0.2_f64.max((high - low) / 2000.0);
    let count = ((high - low) / spacing + 1e-12).floor().max(0.0) as usize + 1;
    let mut grid: Vec<f64> = (0..count).map(|i| low + i as f64 * spacing).collect();
    if high - grid[grid.len() - 1] > 1e-9 {
        grid.push(high);
    }
    grid
}

/// The slab of `material` from `start_nm` to `end_nm` on the window's grid with a sample on
/// each table knot in range.
pub fn slab_spectrum(material: &Material, start_nm: f64, end_nm: f64, thickness_mm: f64) -> SlabSpectrum {
    let (wavelengths_nm, knots) = knot_grid(
        sample_wavelengths(start_nm, end_nm),
        &material.knot_wavelengths_nm(),
        start_nm.min(end_nm),
        start_nm.max(end_nm),
    );
    let points: Vec<SlabPoint> = wavelengths_nm
        .iter()
        .map(|&w| slab_point(material, w, thickness_mm, None))
        .collect();
    let wanted: HashSet<u64> = knots.iter().map(|k| k.to_bits()).collect();
    let mut knot_samples = Vec::new();
    for (index, &wavelength_nm) in wavelengths_nm.iter().enumerate() {
        if !wanted.contains(&wavelength_nm.to_bits()) {
            continue;
        }
        let at = |side| slab_point(material, wavelength_nm, thickness_mm, Some(side)).values.ok();
        let (Some(left), Some(right)) = (at(KnotSide::Left), at(KnotSide::Right)) else {
            continue;
        };
        knot_samples.push(SlabKnot {
            index,
            wavelength_nm,
            gd_fs: [left.gd_fs, right.gd_fs],
            gdd_fs2: [left.gdd_fs2, right.gdd_fs2],
            tod_fs3: [left.tod_fs3, right.tod_fs3],
            cdc_fs_per_nm: [
                chromatic_dispersion_coefficient(left.gdd_fs2, wavelength_nm),
                chromatic_dispersion_coefficient(right.gdd_fs2, wavelength_nm),
            ],
        });
    }
    SlabSpectrum {
        model: points.first().map_or_else(|| "Unavailable".to_string(), |p| p.model.clone()),
        phase_model: points.first().map_or_else(|| "Unavailable".to_string(), |p| p.phase_model.clone()),
        phase_continuous_order: points.iter().map(|p| p.phase_continuous_order).min().unwrap_or(0),
        wavelengths_nm,
        points,
        knot_samples,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_grid_has_2000_steps_and_ends_on_the_range() {
        assert_eq!(sample_wavelengths(400.0, 800.0).len(), 2001);
        assert_eq!(sample_wavelengths(800.0, 400.0)[0], 400.0);
        let wide = sample_wavelengths(500.0, 10_500.0);
        assert_eq!(wide.len(), 2001);
        assert_eq!(wide[1] - wide[0], 5.0);
    }
}
