//! The bulk slab of one material against what the JavaScript app's Material Dispersion window
//! computes, `tools/reference/material_dispersion.mjs`: every built-in material and the
//! materials of three fixture designs (a dispersion fit, a linear table, formulas of the
//! refractiveindex.info database), at two thicknesses. The grid, which has a sample on each
//! table knot, the one-sided values there, the models and the orders are held exactly; the
//! values to the tolerances below.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use tf_design::Design;
use tf_optics::{SlabRefusal, slab_spectrum};

#[derive(Deserialize)]
struct File {
    start_nm: f64,
    end_nm: f64,
    materials: Vec<Recorded>,
}

#[derive(Deserialize)]
struct Recorded {
    source: String,
    id: String,
    wavelengths_nm: Vec<f64>,
    spectra: Vec<RecordedSpectrum>,
}

#[derive(Deserialize)]
struct RecordedSpectrum {
    thickness_mm: f64,
    indices: Vec<usize>,
    values: Vec<RecordedValue>,
    knots: Vec<RecordedKnot>,
    invalid: usize,
    model: String,
    phase_model: String,
    phase_continuous_order: i32,
}

#[derive(Deserialize)]
struct RecordedValue {
    valid: bool,
    reason_code: Option<String>,
    outside_range: bool,
    phase_rad: Option<f64>,
    gd_fs: Option<f64>,
    gdd_fs2: Option<f64>,
    tod_fs3: Option<f64>,
    group_index: Option<f64>,
    model: String,
    phase_model: String,
    phase_continuous_order: i32,
    log10_internal_transmission: Option<f64>,
    maximum_thickness_mm: Option<f64>,
}

#[derive(Deserialize)]
struct RecordedKnot {
    index: usize,
    wavelength_nm: f64,
    gd_fs: Vec<Option<f64>>,
    gdd_fs2: Vec<Option<f64>>,
    tod_fs3: Vec<Option<f64>>,
    cdc_fs_per_nm: Vec<Option<f64>>,
}

/// `|got - want|` as a fraction of `absolute + relative |want|`; two missing values agree.
fn fraction(got: Option<f64>, want: Option<f64>, absolute: f64, relative: f64) -> f64 {
    match (got, want) {
        (None, None) => 0.0,
        (Some(g), Some(w)) if g == w => 0.0,
        (Some(g), Some(w)) => (g - w).abs() / (absolute + relative * w.abs()),
        _ => f64::INFINITY,
    }
}

// The jets of the material are composed with the wavelength as a function of frequency, as the
// JavaScript's are; what differs is the platform's libm, and near the end of a table the third
// derivative of a PCHIP piece is the difference of large terms. The worst seen is far below.
const RELATIVE: f64 = 1e-9;
const FLOOR: f64 = 1e-9;

#[test]
fn slabs_match_the_material_dispersion_window() {
    let file: File = data("material_dispersion.json");
    let mut phase = Worst::new("phase", 1.0);
    let mut delays = Worst::new("GD, GDD, TOD, group index", 1.0);
    let mut limits = Worst::new("transmission and thickness limit", 1.0);
    let (mut materials, mut compared, mut knots_compared, mut refused) = (0, 0, 0, 0);
    for recorded in &file.materials {
        let design = if recorded.source == "builtin" {
            Design::new("slab")
        } else {
            Design::read(&design_file(&format!("{}.tfs", recorded.source))).unwrap()
        };
        let material = design
            .material(&recorded.id)
            .unwrap_or_else(|e| panic!("{}: {e}", recorded.id));
        materials += 1;
        for want in &recorded.spectra {
            let label = format!("{} {} mm", recorded.id, want.thickness_mm);
            let got = slab_spectrum(&material, file.start_nm, file.end_nm, want.thickness_mm);
            assert_eq!(got.wavelengths_nm, recorded.wavelengths_nm, "{label}: the grid");
            assert_eq!(got.model, want.model, "{label}: model");
            assert_eq!(got.phase_model, want.phase_model, "{label}: phase model");
            assert_eq!(got.phase_continuous_order, want.phase_continuous_order, "{label}: order");
            assert_eq!(
                got.points.iter().filter(|p| p.values.is_err()).count(),
                want.invalid,
                "{label}: points with no value"
            );
            for (position, &i) in want.indices.iter().enumerate() {
                let (point, value) = (&got.points[i], &want.values[position]);
                let at = |what: &str| format!("{label} {} nm {what}", point.wavelength_nm);
                assert_eq!(point.values.is_ok(), value.valid, "{}", at("a value exists"));
                assert_eq!(point.outside_range, value.outside_range, "{}", at("outside the data"));
                assert_eq!(point.model, value.model, "{}", at("model"));
                assert_eq!(point.phase_model, value.phase_model, "{}", at("phase model"));
                assert_eq!(
                    point.phase_continuous_order, value.phase_continuous_order,
                    "{}", at("phase order")
                );
                let reason = match &point.values {
                    Err(SlabRefusal::NoDerivatives) => Some("noDerivatives"),
                    Err(SlabRefusal::Extinguished) => Some("extinguished"),
                    Ok(_) => None,
                };
                assert_eq!(reason, value.reason_code.as_deref(), "{}", at("why no value"));
                limits.check(
                    fraction(point.log10_internal_transmission, value.log10_internal_transmission, 1e-12, 1e-11),
                    || at("log10 transmission"),
                );
                limits.check(
                    fraction(point.maximum_thickness_mm, value.maximum_thickness_mm, 0.0, 1e-11),
                    || at("thickness limit"),
                );
                let Ok(v) = point.values else {
                    refused += 1;
                    continue;
                };
                compared += 1;
                phase.check(
                    fraction(Some(v.phase_rad), value.phase_rad, 1e-9, 1e-12),
                    || at("phase"),
                );
                delays.check(fraction(Some(v.gd_fs), value.gd_fs, FLOOR, RELATIVE), || at("GD"));
                delays.check(fraction(Some(v.gdd_fs2), value.gdd_fs2, FLOOR, RELATIVE), || at("GDD"));
                delays.check(fraction(Some(v.tod_fs3), value.tod_fs3, FLOOR, RELATIVE), || at("TOD"));
                delays.check(
                    fraction(Some(v.group_index), value.group_index, 1e-12, 1e-11),
                    || at("group index"),
                );
            }
            assert_eq!(got.knot_samples.len(), want.knots.len(), "{label}: knots sampled");
            for (g, w) in got.knot_samples.iter().zip(&want.knots) {
                assert_eq!(g.index, w.index, "{label}: knot index");
                assert_eq!(g.wavelength_nm, w.wavelength_nm, "{label}: knot wavelength");
                for side in 0..2 {
                    let at = |what: &str| format!("{label} knot {} nm side {side} {what}", w.wavelength_nm);
                    delays.check(fraction(Some(g.gd_fs[side]), w.gd_fs[side], FLOOR, RELATIVE), || at("GD"));
                    delays.check(fraction(Some(g.gdd_fs2[side]), w.gdd_fs2[side], FLOOR, RELATIVE), || at("GDD"));
                    delays.check(fraction(Some(g.tod_fs3[side]), w.tod_fs3[side], FLOOR, RELATIVE), || at("TOD"));
                    delays.check(
                        fraction(Some(g.cdc_fs_per_nm[side]), w.cdc_fs_per_nm[side], FLOOR, RELATIVE),
                        || at("CDC"),
                    );
                }
                knots_compared += 1;
            }
        }
    }
    println!("{materials} materials, {compared} values, {knots_compared} knots, {refused} with no value");
    for w in [&phase, &delays, &limits] {
        w.report();
    }
    assert!(compared > 1000 && knots_compared > 100 && refused > 0);
}
