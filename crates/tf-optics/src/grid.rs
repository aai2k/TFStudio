use crate::OpticsError;
use std::collections::HashMap;
use tf_materials::Material;
use tmmcore::{GridValues, Layer, SpectralStack};

/// One MiB of complex indices per batch. Count both bounding media and
/// every layer, since the kernel expands shared indices into its own table.
pub const COATING_BATCH_SAMPLES: usize = 64 * 1024;

/// Evaluate one coating with its materials sampled on the given wavelength grid.
/// Layers are in incident order, including any zero-thickness films whose derivatives
/// the caller needs. An angular scan at one wavelength uses constant indices.
pub fn with_coating_grid<'a, R>(
    incident: &'a Material,
    substrate: &'a Material,
    layers: impl IntoIterator<Item = (&'a Material, f64)>,
    wavelengths_nm: &[f64],
    calculate: impl FnOnce(&SpectralStack<'_>) -> R,
) -> R {
    let samples = match wavelengths_nm {
        [first, rest @ ..] if rest.iter().all(|nm| nm == first) => &wavelengths_nm[..1],
        _ => wavelengths_nm,
    };
    let layers: Vec<_> = layers.into_iter().collect();
    let mut rows = HashMap::new();
    let materials = layers.iter().map(|&(material, _)| material);
    for material in [incident, substrate].into_iter().chain(materials) {
        // A shifted material can keep the original ID. Share only identical instances.
        rows.entry(std::ptr::from_ref(material))
            .or_insert_with(|| material.index_grid(samples));
    }
    let index = |m: &Material| match rows[&std::ptr::from_ref(m)].as_slice() {
        [value] => GridValues::Constant(*value),
        row => GridValues::Samples(row),
    };
    let layers: Vec<_> = layers
        .into_iter()
        .map(|(material, thickness_nm)| Layer {
            index: index(material),
            thickness_nm,
        })
        .collect();
    calculate(&SpectralStack {
        incident: index(incident),
        substrate: index(substrate),
        layers: &layers,
    })
}

/// The step used when the one asked for is not a positive number: a zero or negative
/// step would ask for an endless grid.
const FALLBACK_STEP_NM: f64 = 5.0;

/// Points are rounded to 1e-9 nm, which strips binary residue such as
/// `0 + 3 * 0.1 = 0.30000000000000004` without merging the points of any usable step.
/// The rounding is a multiplication by this and a division by it, not a division by
/// 1e-9, which is not its inverse in floating point.
const PER_ROUNDING_NM: f64 = 1e9;

/// The ascending wavelength grid of a spectrum: `start_nm + i * step_nm` for
/// `i = 0 ..= n`, with `n` counted once from the span, so rounding does not build up
/// along the grid.
///
/// - A step that is not a positive number, NaN included, is 5 nm.
/// - A span that is negative or not a number gives no points.
/// - The end wavelength is always the last point. A step that does not divide the
///   span stops short of it (300 to 2500 nm at 3 nm reaches 2499), so the end is
///   added after one shorter interval. A gap under a millionth of a step is float
///   residue, as from a step worked out as span / (n - 1), and the last point is moved
///   onto the end instead of leaving a sliver interval before it.
/// - The division that counts the steps can land a hair under a whole number
///   (2100 / 0.01 = 209999.99999999997); a relative allowance of 1e-9, far above that
///   rounding and far below one step, keeps an end wavelength that lies on the grid.
pub fn wavelength_grid(start_nm: f64, end_nm: f64, step_nm: f64) -> Result<Vec<f64>, OpticsError> {
    wavelength_grid_up_to(start_nm, end_nm, step_nm, usize::MAX / 16)
}

/// [`wavelength_grid`] for a caller that sends the points on to somewhere that cannot
/// hold millions of them: a grid of more than `max_points` points is
/// [`OpticsError::GridTooLarge`]. The points are counted before any is made, so a step
/// far too fine for memory is refused at once.
pub fn wavelength_grid_up_to(
    start_nm: f64,
    end_nm: f64,
    step_nm: f64,
    max_points: usize,
) -> Result<Vec<f64>, OpticsError> {
    let step = if step_nm > 0.0 {
        step_nm
    } else {
        FALLBACK_STEP_NM
    };
    let span = (end_nm - start_nm) / step;
    if span.is_nan() || span < 0.0 {
        return Ok(Vec::new());
    }
    let steps = (span + 1e-9 * span.max(1.0)).floor();
    if !steps.is_finite() || steps + 1.0 > max_points as f64 {
        return Err(OpticsError::GridTooLarge);
    }
    let count = steps as usize + 1;
    let mut grid: Vec<f64> = Vec::new();
    grid.try_reserve_exact(count + 1)
        .map_err(|_| OpticsError::GridTooLarge)?;
    // The wavelengths are positive, so `round` rounds halves up.
    let round = |nm: f64| (nm * PER_ROUNDING_NM).round() / PER_ROUNDING_NM;
    grid.extend((0..count).map(|i| round(start_nm + i as f64 * step)));
    let last = round(end_nm);
    if last - grid[count - 1] > 1e-6 * step {
        // The end, added after a shorter interval, may be one point more than counted.
        if count + 1 > max_points {
            return Err(OpticsError::GridTooLarge);
        }
        grid.push(last);
    } else if count > 1 {
        grid[count - 1] = last;
    }
    Ok(grid)
}

/// Wavelengths in nm, ascending, with their wavenumbers evenly spaced by `step_cm1`.
/// Includes the two ends of the wavelength range.
pub fn wavenumber_grid(
    start_nm: f64,
    end_nm: f64,
    step_cm1: f64,
    limit: usize,
) -> Result<Vec<f64>, OpticsError> {
    let first = 1e7 / start_nm;
    let offsets = wavelength_grid_up_to(0.0, first - 1e7 / end_nm, step_cm1, limit)?;
    let round = |nm: f64| (nm * PER_ROUNDING_NM).round() / PER_ROUNDING_NM;
    let mut lambdas: Vec<f64> = offsets.iter().map(|o| round(1e7 / (first - o))).collect();
    if let Some(head) = lambdas.first_mut() {
        *head = round(start_nm);
    }
    if let Some(tail) = lambdas.last_mut() {
        *tail = round(end_nm);
    }
    Ok(lambdas)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_coating_grid_keeps_layer_slots_and_separates_shifted_indices() {
        let design = tf_design::Design::new("shifted glass");
        let glass = design.material("builtin:BK7").unwrap();
        let shifted = glass.shifted(0.01, 0.02);
        let layers = [
            (glass.as_ref(), 40.0),
            (&shifted, 0.0),
            (glass.as_ref(), 90.0),
        ];
        let wavelengths = [650.0, 480.0, 580.0];
        with_coating_grid(&glass, &shifted, layers, &wavelengths, |stack| {
            assert_eq!(stack.layers.len(), layers.len());
            for (layer, (material, thickness)) in stack.layers.iter().zip(layers) {
                assert_eq!(layer.thickness_nm, thickness);
                assert_eq!(
                    layer.index,
                    GridValues::Samples(&material.index_grid(&wavelengths))
                );
            }
        });
        with_coating_grid(&glass, &shifted, layers, &[550.0; 3], |stack| {
            assert_eq!(
                stack.incident,
                GridValues::Constant(glass.nk(550.0).complex())
            );
            assert_eq!(stack.layers[1].index, stack.substrate);
            assert_ne!(stack.incident, stack.substrate);
        });
    }

    #[test]
    fn a_grid_includes_both_ends() {
        let g = wavelength_grid(400.0, 800.0, 100.0).unwrap();
        assert_eq!(g, [400.0, 500.0, 600.0, 700.0, 800.0]);
    }

    #[test]
    fn a_step_that_does_not_divide_the_span_ends_on_the_end() {
        let g = wavelength_grid(300.0, 2500.0, 3.0).unwrap();
        assert_eq!(g[g.len() - 2], 2499.0);
        assert_eq!(g[g.len() - 1], 2500.0);
    }

    #[test]
    fn binary_residue_is_stripped_from_the_points() {
        let g = wavelength_grid(0.0, 0.5, 0.1).unwrap();
        assert_eq!(g, [0.0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    }

    #[test]
    fn no_step_or_a_bad_one_is_five_nanometres() {
        for step in [0.0, -3.0, f64::NAN] {
            let g = wavelength_grid(400.0, 420.0, step).unwrap();
            assert_eq!(g, [400.0, 405.0, 410.0, 415.0, 420.0], "{step}");
        }
    }

    #[test]
    fn a_range_that_runs_backwards_or_is_not_a_number_has_no_points() {
        assert!(wavelength_grid(800.0, 400.0, 5.0).unwrap().is_empty());
        assert!(wavelength_grid(f64::NAN, 400.0, 5.0).unwrap().is_empty());
    }

    #[test]
    fn one_wavelength_is_a_grid_of_one() {
        assert_eq!(wavelength_grid(550.0, 550.0, 5.0).unwrap(), [550.0]);
    }

    #[test]
    fn a_grid_over_the_limit_is_refused_and_one_at_it_is_not() {
        // 400 to 410 nm at 1 nm is 11 points. A step of 3 nm gives 400, 403, 406, 409
        // and then the end, 410, after a shorter interval: 5 points.
        assert_eq!(
            wavelength_grid_up_to(400.0, 410.0, 1.0, 11).unwrap().len(),
            11
        );
        assert!(matches!(
            wavelength_grid_up_to(400.0, 410.0, 1.0, 10),
            Err(OpticsError::GridTooLarge)
        ));
        assert_eq!(
            wavelength_grid_up_to(400.0, 410.0, 3.0, 5).unwrap().len(),
            5
        );
        assert!(wavelength_grid_up_to(400.0, 410.0, 3.0, 4).is_err());
        // A step too fine for memory is refused before anything is allocated.
        assert!(wavelength_grid_up_to(1.0, 2500.0, 1e-9, 100_000).is_err());
    }

    #[test]
    fn an_endless_grid_is_refused() {
        assert!(matches!(
            wavelength_grid(400.0, f64::INFINITY, 5.0),
            Err(OpticsError::GridTooLarge)
        ));
        assert!(matches!(
            wavelength_grid(400.0, 800.0, 1e-300),
            Err(OpticsError::GridTooLarge)
        ));
    }
}
